# GD Wiki

**Even if GD Wiki disappears, every document and attachment stays in Google Drive.**

GD Wiki turns your Google shared drives into a team wiki. **Google Drive is the single source of truth.** Edits go straight to the original Markdown files, so you can open them in another editor at any time. No separate database or export is needed.

- **Keep your folders and permissions.** Sign in with Google and use the folder structure and sharing rules your team already has.
- **Connect documents across shared drives.** Link to the original file by its Drive ID. Each reader needs access to the destination.
- **Follow the connections.** Backlinks show which notes refer to the current page. The knowledge graph lets you explore related documents.
- **Choose where to run it.** Connect to Drive from localhost or self-host on Vercel. Desktop also opens local Markdown folders offline.

[한국어 안내](README.ko.md) · [Security and permissions](SECURITY.md) · The interface is in Korean.

**[Download GD Wiki Desktop](https://github.com/BaeJin/gd-wiki/releases/latest/download/GD-Wiki.html)** · [Release notes](https://github.com/BaeJin/gd-wiki/releases/latest)

Open the downloaded HTML in Chrome or Edge and select **예시 둘러보기** to try the sample. No installation or Google account required.

[![GD Wiki showing linked Markdown notes in a sample exhibition workspace](docs/cover-en.png)](docs/preview.png)

## Screenshots

Explore the interface with a fictional exhibition team. Select a screenshot to enlarge it.

| Edit a Markdown document | Explore links between notes |
| --- | --- |
| [![Edit a Markdown document](docs/editor.png)](docs/editor.png) | [![Explore links between notes](docs/graph.png)](docs/graph.png) |

## Choose a mode

| Mode | Storage | Start |
| --- | --- | --- |
| Desktop | A folder you select, including synced folders | Open **GD Wiki.html** in desktop Chrome or Edge |
| Local | Google shared drives | Run a loopback server with your OAuth client ID |
| Cloud | Google shared drives | Deploy the repository to Vercel with your OAuth credentials |

### Desktop

Open the standalone HTML or generate it with Node.js 22+ using `node desktop.cjs`. Open `dist/GD Wiki.html` in Chrome or Edge. No package installation, server or Google sign-in is needed. **예시 둘러보기** opens the sample. **Markdown 폴더 열기** selects a folder. Use **편집** to edit and **원본 저장** to save an existing file. Choose a dedicated folder with at least one UTF-8 .md file.

The standalone app blocks embedded remote content. Relative links work locally. Drive file IDs require Local or Cloud for in-wiki navigation. The browser asks for write access on save. Changes to synced files can propagate to other users. Desktop checks the current local contents before writing, but does not coordinate remote edits. Reselect the folder to pick up added or removed files.

### Local

1. Enable the Google Drive API in your own Google Cloud project. Configure consent and test users. Create a **Web application** OAuth client. Add `http://localhost` and `http://localhost:8790` as authorized JavaScript origins.
2. Copy `.env.example` to `.env` and set **GD_CLIENT_ID**. Optionally set **GD_NAME** and **GD_DOMAIN**. Leave Cloud-only values empty.
3. Run `npm start` with Node.js 22+ and open [localhost](http://localhost:8790). Without a client ID the local server shows the folder picker. Stop with Ctrl+C.
4. Sign in and choose **＋ 추가하기** to select a shared drive. The initial list is empty. Personal My Drive is not listed. Sign in again when the browser token expires.

### Cloud

Import the repository root into Vercel using the Other preset. Keep the build command and output folder from vercel.json. Set these environment variables before the first production build.

| Variable | Value |
| --- | --- |
| GD_ORIGIN | Exact production HTTPS origin without a path or trailing slash. Register this as an authorized JavaScript origin on the web client. |
| GD_CLIENT_ID | Web client ID |
| GD_GOOGLE_SECRET | Matching client secret, server only |
| GD_SESSION_KEY | Independent 32-byte key as 64 hex characters, server only |
| GD_DOMAIN | Optional Workspace domain, e.g. example.org. Omit to accept any eligible Google account. |
| GD_NAME | Optional display name. Replace public/logo.svg to change the icon. |

Generate a key privately with `node -p "require('node:crypto').randomBytes(32).toString('hex')"`. Keep credentials out of Git and the public folder. Rebuild after changes. The build writes only browser settings into public/config.js. The session function checks the configured origin. Preview URLs cannot reuse the production origin.

Read [Google's OAuth setup](https://developers.google.com/identity/oauth2/web/guides/get-google-api-clientid) and [Drive scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth) before offering a hosted service. Publishing source does not supply a shared OAuth client.

## Optional tools

- On Windows with Drive for desktop, run `node linker/linker.cjs --drive "SHARED_DRIVE_PATH" --check` for a read-only link check. Review suggested changes first. Never pass credentials in arguments.
- The wiki runs without a central index. For an optional Windows index, create `.index/config.json` at the shared drive root with `{"refreshMinutes":0}`. Run `node publisher/build.cjs --drive "SHARED_DRIVE_PATH"` to inspect. Only add `--publish` when ready to write shared metadata. Review visibility first.

## Development

Run `node --test tests/*.test.js` on Windows. For browser tests, run `python -m pip install playwright` and `python -m playwright install chromium` in a Python virtual environment. Build Desktop first, then run individual scripts such as `python tests/desktop_smoke.py`. Tests use synthetic accounts and files. The editor bundle can be rebuilt from editor-build with `npm ci` and `npm run build`.

[MIT](LICENSE) for GD Wiki code. See [third-party notices](THIRD_PARTY.md). Independent project, unaffiliated with Google.
