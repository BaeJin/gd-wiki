// In the upstream checkout (fa9444a), also install mdast-util-from-markdown@2.0.2.
// Rebuild with: node build.mjs /path/to/obsidian-importer
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';

const upstream = path.resolve(process.argv[2]);
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(upstream, 'package.json'));
const esbuild = require('esbuild');
const version = JSON.parse(await fs.readFile(path.join(upstream, 'package.json'), 'utf8')).version;
if (version !== '3.2.0') throw Error('Expected obsidian-importer 3.2.0');

const entry = `
import './web/obsidian/runtime';
import { installDomExtensions } from './web/obsidian/dom-extensions';
import Turndown from 'turndown';
import { installNodeShims } from './web/node-shims';
installDomExtensions(window, { turndown: Turndown }); installNodeShims();
export { MemoryVault } from './web/obsidian/vault';
export { browserApp } from './web/obsidian/metadata';
export { NotionImporter } from './src/formats/notion';
export { WebPickedFile } from './src/filesystem';
export { ImportContext } from './src/import-context';
export { DEFAULT_DATA } from './src/plugin-data';
export { fromMarkdown } from 'mdast-util-from-markdown';
`;
function replace(source, old, next) {
  if (!source.includes(old)) throw Error('Importer source changed: '+old);
  return source.replace(old,next);
}
const result=await esbuild.build({
  absWorkingDir:upstream,
  metafile:true,write:false,
  stdin:{contents:entry,resolveDir:upstream,loader:'ts'},bundle:true,minify:true,
  format:'iife',globalName:'ObsidianImporter',platform:'browser',target:'es2020',
  alias:{obsidian:path.join(upstream,'web/obsidian/index.ts')},external:['node:*'],
  banner:{js:'/*! obsidianmd/obsidian-importer 3.2.0 (fa9444a), MIT. Local layout adaptations: build.mjs. */'},
  outfile:path.join(here,'engine.js'),
  plugins:[{name:'archive-layout',setup(build){
    // This standalone Notion converter has no custom template UI.
    build.onLoad({filter:/[\\/]note-template-engine\.ts$/},()=>({
      contents:'export class TemplateRenderError extends Error {} export const engine={render(template,{variables}){if(template==="{{title}}")return {output:variables.title,errors:[],warnings:[]};throw Error("Custom templates are unavailable in the Notion converter.")}};'
    }));
    build.onLoad({filter:/[\\/]web[\\/]obsidian[\\/]index\.ts$/},async args=>{
      let s=await fs.readFile(args.path,'utf8');
      // Upstream CLI does not instantiate these UI-only components.
      for(const key of ['ButtonComponent','MarkdownView','MarkdownRenderChild','MarkdownRenderer','WorkspaceLeaf','SettingGroup'])
        if(!s.includes('export class '+key+' '))s+='\nexport class '+key+' {}';
      return {contents:s,loader:'ts'};
    });
    build.onLoad({filter:/[\\/]formats[\\/]notion\.ts$/},async args=>({
      // Resolve the archive layout once, before naming duplicates and rendering links.
      contents:replace(replace(replace(await fs.readFile(args.path,'utf8'),"if (file.extension === 'html') {","if (file.extension === 'html' && getNotionId(file.name)) {"),
        "ctx.status(i18n.importer.notion.statusResolving());",
        "ctx.status(i18n.importer.notion.statusResolving());\nawait this.configureArchive?.(info);"),
        "const flatFolderPaths =", "await this.checkOutput?.(info);\nconst flatFolderPaths ="),loader:'ts'
    }));
    build.onLoad({filter:/[\\/]notion[\\/]parse-info\.ts$/},async args=>{
      const s=(await fs.readFile(args.path,'utf8')).replaceAll("file.extension === 'html'","(file.extension === 'html' && getNotionId(file.name))");
      return {contents:replace(s,"info.idsToFileInfo[id] = {",`info.idsToFileInfo[id] = {
        assetRefs: Array.from(dom.querySelectorAll('a[href],img[src],video[src],audio[src],source[src]'),
          node=>node.getAttribute('href') || node.getAttribute('src')),`),loader:'ts'};
    });
    build.onLoad({filter:/[\\/]notion[\\/]convert-to-md\.ts$/},async args=>{
      const parseDom = 'const dom = parseHTML(text);';
      let s = replace(await fs.readFile(args.path, 'utf8'), parseDom,
        parseDom + "\n\tdom.querySelectorAll('th .property-icon').forEach(icon => icon.remove());");
      // Pass the exact source path to the same resolver used for placement.
      s=replace(s,'return convertHtmlToMarkdown(info,', 'info.sourcePath=file.filepath; return convertHtmlToMarkdown(info,');
      s=replace(s,"const attachmentPath = Object.keys(info.pathsToAttachmentInfo)\n\t\t\t.find(filename => filename.includes(decodedURI));",
        "const attachmentPath = info.resolveAsset(info.sourcePath, a.getAttribute('href'));");
      const a=s.indexOf('${attachmentInfo.fullLinkPathNeeded'), b=s.indexOf('}]]',a);
      if(a<0||b<0)throw Error('Attachment link renderer not found');
      return {contents:s.slice(0,a)+'${info.assetLink(info.sourcePath,attachmentInfo)'+s.slice(b),loader:'ts'};
    });
  }}]
});
// Collect only code emitted into the browser bundle. Refuse unreviewed terms.
const notices=new Map();
const output=Object.values(result.metafile.outputs)[0];
for(const [input,stats] of Object.entries(output.inputs)){
  if(!stats.bytesInOutput || !input.replaceAll('\\','/').includes('node_modules/'))continue;
  let dir=path.dirname(path.resolve(upstream,input));
  while(path.dirname(dir)!==dir){
    const manifest=await fs.readFile(path.join(dir,'package.json'),'utf8').catch(()=>null);
    if(manifest && JSON.parse(manifest).version)break;
    dir=path.dirname(dir);
  }
  const pkg=JSON.parse(await fs.readFile(path.join(dir,'package.json'),'utf8'));
  const id=pkg.name+'@'+pkg.version;
  if(notices.has(id))continue;
  const files=(await fs.readdir(dir)).filter(f=>/^(licen[cs]e|notice|copying)(\..*)?$/i.test(f)).sort();
  if(!files.length || !['MIT','BSD-3-Clause','ISC'].includes(pkg.license))
    throw Error('Check license for '+id);
  const texts=await Promise.all(files.map(f=>fs.readFile(path.join(dir,f),'utf8')));
  notices.set(id,id+' ('+pkg.license+')\n'+texts.join('\n').replace(/\r\n/g,'\n').trim());
}
const license=(await fs.readFile(path.join(upstream,'LICENSE'),'utf8')).replace(/\r\n/g,'\n');
const deps=Array.from(notices.keys()).sort().map(k=>notices.get(k)).join('\n\n---\n\n')+'\n';
const banner='Obsidian Importer 3.2.0 (fa9444a)\n'+license+'\n'+deps;
if(banner.includes('*/') || !notices.size)throw Error('Review generated license block');
await fs.writeFile(path.join(here,'LICENSE-importer'),license);
await fs.writeFile(path.join(here,'THIRD_PARTY_LICENSES.txt'),deps);
await fs.writeFile(path.join(here,'engine.js'),result.outputFiles[0].text+'\n/*!\n'+banner+'*/\n');
console.log('Bundled notices:',notices.size);
