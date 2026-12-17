# GD Wiki Notion Importer

[Download the standalone converter](https://github.com/BaeJin/gd-wiki/releases/latest/download/GD-Wiki-Importer.html) or open **Notion 가져오기.html** alongside the scripts in this directory. Use desktop Chrome or Edge. The converter runs separately from GD Wiki and does not request Google credentials.

1. Export a Notion page as HTML with subpages and files. Use the original ZIP.
2. Choose the ZIP and a new empty destination folder. Check the conversion report for failures, skipped files and unresolved links. If interrupted, use a fresh folder for the next run.
3. Inspect the Markdown, links and attachments in Desktop. Upload the folder to the appropriate shared drive only after checking who can access it. Notion permissions and live database behavior do not transfer.

## Attribution

Adapted from [Obsidian Importer 3.2.0](https://github.com/obsidianmd/obsidian-importer/tree/fa9444a188459f227b07ec121ad03d26bd6b301a), Copyright (c) 2023 Obsidian, under the [MIT license](LICENSE-importer). GD Wiki adapts the browser interface, folder layout, duplicate handling, attachment placement and links. Only the standard page title is used. Custom note templates are omitted. This independent project is not affiliated with Obsidian, Notion or Google.

Keep [upstream terms](LICENSE-importer) and [dependency notices](THIRD_PARTY_LICENSES.txt) with redistributions. Both are also embedded in engine.js and the standalone HTML.

## Build

Run `node importer/standalone.cjs` from the GD Wiki root to create `dist/GD-Wiki-Importer.html` using the checked-in engine. No dependencies are required for that step.

To update the engine, check out the upstream revision linked above separately. In that checkout install its dependencies including dev dependencies and `mdast-util-from-markdown@2.0.2`. From GD Wiki run `node importer/build.mjs /path/to/obsidian-importer`. The build collects license files for emitted npm modules. Review changes to the generated notices and embedded dependencies before release. Then rebuild the HTML and run `python tests/importer_smoke.py`.
