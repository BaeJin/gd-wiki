# Third-party software

The application bundles markdown-it, js-yaml and the Milkdown Crepe editor. Their notices are distributed in [public/vendor](public/vendor). The Desktop build embeds those notices in the HTML.

## Notion conversion

The optional [GD Wiki Importer](importer/README.md) adapts [Obsidian Importer 3.2.0](https://github.com/obsidianmd/obsidian-importer/tree/fa9444a188459f227b07ec121ad03d26bd6b301a), Copyright (c) 2023 Obsidian, under the [MIT license](importer/LICENSE-importer). The [bundled dependency notices](importer/THIRD_PARTY_LICENSES.txt) and upstream terms are included in engine.js and GD-Wiki-Importer.html. Preserve these notices with copies. The converter is distributed separately from the wiki runtime.
