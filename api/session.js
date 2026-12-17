// Vercel Node function. Only the short-lived Drive access token reaches JS.
const { randomBytes, createCipheriv, createDecipheriv } = require("node:crypto");

const origin = process.env.GD_ORIGIN?.trim();
const client = process.env.GD_CLIENT_ID?.trim();
const domain = process.env.GD_DOMAIN?.trim() || "";
const scope = "https://www.googleapis.com/auth/drive";
const requiredScopes = [scope, scope + ".appdata"];
const name = "__Host-gd-session";
const lifetime = 7 * 86400;
const now = () => Math.floor(Date.now() / 1000);
const aad = Buffer.from([origin, client, domain, scope, name, "v1"].join("|"));

function seal(data, key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(aad);
  const body = Buffer.concat([cipher.update(JSON.stringify(data)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

function unseal(req, key) {
  try {
    const pair = (req.headers.cookie || "").split(/;\s*/).find(v => v.startsWith(name + "="));
    if (!pair || pair.length > 4000) return;
    const buf = Buffer.from(pair.slice(name.length + 1), "base64url");
    const cipher = createDecipheriv("aes-256-gcm", key, buf.subarray(0, 12));
    cipher.setAAD(aad);
    cipher.setAuthTag(buf.subarray(12, 28));
    const data = JSON.parse(Buffer.concat([cipher.update(buf.subarray(28)), cipher.final()]).toString());
    if (data.sub && data.refresh && data.exp > now()) return data;
  } catch {
    // Expired keys and invalid ciphertext are treated as signed out.
  }
}
function cookie(res, value = "", age = 0) {
  res.setHeader("Set-Cookie", name + "=" + value +
    "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=" + age);
}

module.exports = async function session(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Vary", "Cookie, Origin");
  const fail = (status, error) => res.status(status).json({ error });
  if (req.method !== "POST") return fail(405, "method");
  if (!origin || !client || !origin.startsWith("https://") || req.headers.origin !== origin || req.headers["x-gd-wiki"] !== "session" ||
      !/^application\/json(?:;|$)/i.test(req.headers["content-type"] || ""))
    return fail(403, "origin");

  try {
    const { action, code, expectedSub } = req.body || {};
    if (action === "logout") {
      cookie(res);
      return res.status(200).json({ ok: true });
    }
    const login = action === "login";
    const revoke = action === "revoke";
    if (!login && !revoke && action !== "restore") return fail(400, "action");
    if (revoke && (typeof expectedSub !== "string" || !expectedSub))
      return fail(400, "account");
    if (login && (typeof code !== "string" || !code || code.length > 4096))
      return fail(400, "code");
    const secret = process.env.GD_GOOGLE_SECRET?.trim();
    const hex = process.env.GD_SESSION_KEY?.trim();
    if (!/^[a-f0-9]{64}$/i.test(hex) || (!revoke && !secret)) return fail(503, "config");
    const key = Buffer.from(hex, "hex");
    const previous = unseal(req, key);
    if (!login && previous && expectedSub && previous.sub !== expectedSub)
      return fail(409, "account");
    // Only explicit sign-out revokes the grant. Old clients and access loss
    // use "logout" above, which must never disconnect other devices.
    if (revoke) {
      cookie(res);
      if (!previous) return res.status(200).json({ revoked: false });
      try {
        const result = await fetch("https://oauth2.googleapis.com/revoke", {
          method: "POST",
          body: new URLSearchParams({ token: previous.refresh }),
          redirect: "error",
          signal: AbortSignal.timeout(9000),
        });
        return res.status(200).json({ revoked: result.status === 200 });
      } catch {
        return res.status(200).json({ revoked: false });
      }
    }
    // Older cookies may lack appdata consent. Keep them revocable but never reuse them.
    if (!login && previous?.version !== 3) return fail(401, "signedOut");

    const grant = login
      ? { grant_type: "authorization_code", code, redirect_uri: origin }
      : { grant_type: "refresh_token", refresh_token: previous.refresh };
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      body: new URLSearchParams({ ...grant, client_id: client, client_secret: secret }),
      signal: AbortSignal.timeout(9000),
    });
    const data = await response.json();
    if (!response.ok) {
      if (data.error === "invalid_grant") {
        if (!login) cookie(res);
        return fail(401, login ? "code" : "expired");
      }
      return fail(502, "google");
    }
    if (!data.access_token || !(Number(data.expires_in) > 60))
      return fail(502, "google");
    if ((login || data.scope) && !requiredScopes.every(s=>String(data.scope).split(" ").includes(s)))
      return fail(403, "scope");

    const profile = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: "Bearer " + data.access_token },
      signal: AbortSignal.timeout(7000),
    });
    if (!profile.ok) return fail(profile.status === 401 ? 401 : 502, "profile");
    const { sub, email, email_verified, hd } = await profile.json();
    if (!sub || !email || email_verified !== true || (domain && hd !== domain))
      return fail(403, "domain");
    if ((expectedSub && expectedSub !== sub) || (!login && previous.sub !== sub))
      return fail(409, "account");

    const refresh = data.refresh_token || (previous?.version === 3 && previous.sub === sub && previous.refresh);
    let exp = login ? now() + lifetime : previous.exp;
    if (data.refresh_token_expires_in)
      exp = Math.min(exp, now() + Number(data.refresh_token_expires_in));
    if (!Number.isFinite(exp) || exp <= now() + 30) return fail(401, "expired");
    // Refresh and token rotation never extend the seven-day deadline.
    if (refresh && (login || data.refresh_token)) {
      const value = seal({ version: 3, sub, exp, refresh }, key);
      if (value.length > 3850) return fail(502, "cookie");
      cookie(res, value, exp - now());
    } else if (!refresh) cookie(res);
    return res.status(200).json({
      user: { sub, email, hd, email_verified },
      access_token: data.access_token,
      expires_in: Math.min(Number(data.expires_in), exp - now()),
      persistent: !!refresh,
      sessionUntil: exp,
    });
  } catch {
    return fail(502, "unavailable");
  }
};
