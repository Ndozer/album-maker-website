import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';

const source = name => new URL(name, import.meta.url);
const output = name => source('_pages/' + name);
const album = await readFile(source('album.html'), 'utf8');
const preview = album
    .replace(/(href|src)="\/([^"]*)"/g, '$1="./$2"')
    .replace('<body>', '<body data-static-preview>')
    .replace(/    <nav[\s\S]*?<\/nav>\r?\n/, '')
    .replace(/    <a class="button quiet" id="account-link"[^\n]*\r?\n/, '')
    .replace('id="save" disabled', 'id="save" disabled hidden')
    .replace(/            <a[^\n]*id="save-signin"[^\n]*\r?\n/, '')
    .replace('Give your favourite photos a place to live.',
        'Try the album maker as a guest. Edits stay in this tab until you leave or reload.');

await mkdir(output(''), { recursive: true });
await writeFile(output('index.html'), preview);
for (const asset of ['album.css', 'album.js', 'site.js']) {
    await copyFile(source(asset), output(asset));
}
