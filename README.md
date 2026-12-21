# GD Wiki

**GD Wiki is an open-source web app for reading and editing Markdown files in Google shared drives as a team wiki.** Sign in with Google, select a shared drive and start linking documents in the folders your team already uses.

Google Drive is the single source of truth. Saving in the wiki updates the original file. Drive manages sharing and version history. There is no separate database to run or content to copy into a wiki.

**Even if GD Wiki disappears, every document and attachment stays in Google Drive.** Open the files in Drive or keep working in any Markdown editor.

[Connect Google Drive](#local) · [Deploy for a team](#cloud) · [Download Desktop](https://github.com/BaeJin/gd-wiki/releases/latest/download/GD-Wiki.html) · [한국어 안내](README.ko.md)

The interface is currently in Korean.

[![GD Wiki showing linked Markdown notes in a sample exhibition workspace](docs/cover-en.png)](docs/preview.png)

## How teams use it

Suppose your project notes reference a design guide in another shared drive. Link directly to the guide and leave both files where they are.

- **Update the guide once.** The link opens the same file by its Drive ID, even after a rename.
- **Keep existing permissions.** Readers confirm before switching drives. A link never grants access to its destination.
- **Trace related work.** Backlinks show which notes cite the guide. The graph shows how documents connect. An [optional shared index](#optional-tools) extends relationship analysis across the drive.

| Edit a Markdown document | Explore links between notes |
| --- | --- |
| [![Edit a Markdown document](docs/editor.png)](docs/editor.png) | [![Explore links between notes](docs/graph.png)](docs/graph.png) |

### Create folders and share links

When connected to a shared drive in Local or Cloud mode, open **⋯** next to a folder and choose **하위 폴더 만들기** to create an empty subfolder. It appears in the navigation tree immediately. Use its menu to create the first document.

- **GD Wiki 링크 복사** copies a link that expands the folder in the wiki. For a document, use the share icon in its header.
- **Google Drive 링크 복사** copies the original folder or file URL. For a document, use the copy icon or the **⋯** menu.

Wiki links use the current installation’s address. Local links point to localhost, so use a shared Cloud deployment or copy the Drive link when sending a link to teammates. Neither action changes Drive permissions.

## Choose a mode

| Goal | Start here | Requirements |
| --- | --- | --- |
| Connect to shared drives from your computer | [Local](#local) | Node.js and a Google OAuth client |
| Give your team one wiki URL | [Cloud](#cloud) | Vercel and a Google OAuth client |
| Try the sample or open a folder offline | [Desktop](#desktop) | Desktop Chrome or Edge |
| Convert a Notion export to Markdown | [Notion Importer](#migrate-from-notion) | A Notion HTML ZIP |

Local and Cloud connect directly to the Google Drive API. You run the app independently, without installing a Google Workspace Marketplace extension. Both modes list **shared drives** only. Personal My Drive is not listed.

## Setup

### Local

1. Enable the Google Drive API in your own Google Cloud project. Configure consent and test users. Create a **Web application** OAuth client. Add `http://localhost` and `http://localhost:8790` as authorized JavaScript origins.
2. Copy `.env.example` to `.env` and set **GD_CLIENT_ID**. Optionally set **GD_NAME** and **GD_DOMAIN**. Leave Cloud-only values empty.
3. Run `npm start` with Node.js 22+ and open [localhost](http://localhost:8790). Without a client ID the local server shows the folder picker. Stop with Ctrl+C.
4. Sign in and choose **＋ 추가하기** to select a shared drive. The initial list is empty. Sign in again when the browser token expires.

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

### Desktop

Open the [standalone HTML](https://github.com/BaeJin/gd-wiki/releases/latest/download/GD-Wiki.html) or generate it with Node.js 22+ using `node desktop.cjs`. Open `dist/GD Wiki.html` in Chrome or Edge. No package installation, server or Google sign-in is needed. **예시 둘러보기** opens the sample. **Markdown 폴더 열기** selects a folder. Use **편집** to edit and **원본 저장** to save an existing file. Choose a dedicated folder with at least one UTF-8 .md file.

The standalone app blocks embedded remote content. Relative links work locally. Drive file IDs require Local or Cloud for in-wiki navigation. The browser asks for write access on save. Changes to synced files can propagate to other users. Desktop checks the current local contents before writing, but does not coordinate remote edits. Reselect the folder to pick up added or removed files.

## Migrate from Notion

[Download GD Wiki Importer](https://github.com/BaeJin/gd-wiki/releases/latest/download/GD-Wiki-Importer.html) · [Attribution and licenses](importer/README.md#attribution)

1. Export your Notion pages as HTML with subpages and attachments.
2. Open the downloaded Importer HTML in Chrome or Edge. Select the ZIP and a new empty output folder.
3. Check the conversion report, links and attachments. **Notion permissions do not transfer.** Review the destination's sharing settings before uploading the folder to Drive.

The converter runs separately in your browser without Google sign-in. It adapts the MIT-licensed [Obsidian Importer](https://github.com/obsidianmd/obsidian-importer) for GD Wiki.

## Optional tools

Local and Cloud request full Drive access and app data access. Selecting a drive sets a display preference. Read [Security and permissions](SECURITY.md) before deploying.

- On Windows with Drive for desktop, run `node linker/linker.cjs --drive "SHARED_DRIVE_PATH" --check` for a read-only link check. Review suggested changes first. Never pass credentials in arguments.
- The wiki runs without a central index. For an optional Windows index, create `.index/config.json` at the shared drive root with `{"refreshMinutes":0}`. Run `node publisher/build.cjs --drive "SHARED_DRIVE_PATH"` to inspect. Only add `--publish` when ready to write shared metadata. Review visibility first.

## Development

Run `node --test tests/*.test.js` on Windows. For browser tests, run `python -m pip install playwright` and `python -m playwright install chromium` in a Python virtual environment. Build Desktop and the [Importer](importer/README.md#build) first, then run individual scripts such as `python tests/desktop_smoke.py`. Tests use synthetic accounts and files. The editor bundle can be rebuilt from editor-build with `npm ci` and `npm run build`.

[MIT](LICENSE) for GD Wiki code. See [third-party notices](THIRD_PARTY.md). Independent project, unaffiliated with Google.
