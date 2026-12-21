import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';

const source = name => new URL(name, import.meta.url);
const output = name => source('_pages/' + name);
function previewPage(html) {
    return html
        .replaceAll('href="/album.html"', 'href="/"')
        .replace(/(href|src)="\/([^"]*)"/g, '$1="./$2"')
        .replace('<body>', '<body data-static-preview>')
        .replace(/^ *<a[^\n]*href="\.\/(?:memory-bank|login)\.html"[^\n]*\r?\n/gm, '');
}

const album = previewPage(await readFile(source('album.html'), 'utf8'))
    .replace('id="save" disabled', 'id="save" disabled hidden')
    .replace('Give your favourite photos a place to live.',
        'Try the album maker as a guest. Edits stay in this tab until you leave or reload.');
const upgrades = previewPage(await readFile(source('upgrade.html'), 'utf8'))
    .replace('Private Memory Bank with an account', 'Private Memory Bank in the full app');

await mkdir(output(''), { recursive: true });
await writeFile(output('index.html'), album);
await writeFile(output('upgrade.html'), upgrades);
for (const asset of ['album.css', 'album.js', 'site.js']) {
    await copyFile(source(asset), output(asset));
}
