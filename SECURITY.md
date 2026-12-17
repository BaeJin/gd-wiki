# Security and data handling

Report vulnerabilities privately to the repository maintainer. Use synthetic examples. Never attach real file lists, tokens, OAuth codes, browser storage or cookies.

- Desktop uses browser file handles. Grant access only to the folder you intend to edit. A synced folder can propagate edits. An external hyperlink can leave the app.
- Local and Cloud request openid, email, drive and drive.appdata. Full Drive access can modify or delete accessible files beyond the selected drives. Selection is a preference stored in appDataFolder. Use a dedicated OAuth project and review [Google's scope requirements](https://developers.google.com/workspace/drive/api/guides/api-specific-auth) before external distribution.
- Local uses an in-memory access token. Domain checks in the browser are UI checks. Enforce organizational restrictions through your Google administrator and OAuth settings.
- Cloud uses an encrypted HttpOnly cookie for server sessions lasting at most seven days. Explicit confirmed sign-out requests Google revocation. Protect the session key and client secret. Restrict the application to a trusted HTTPS origin. Never publish .env or a real session cookie.
- Drive permissions govern access. The browser may cache recently viewed documents. Sign out on shared computers. Shared index files can expose titles, paths and link relationships to anyone able to read the index. Skip indexing when visibility differs.
- Keep OAuth secrets out of static files. The desktop build intentionally ignores OAuth settings. Use separate credentials for test and production.
