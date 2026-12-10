import {copyFile,mkdir,readFile,writeFile} from 'node:fs/promises';
await mkdir('dist/server',{recursive:true});
await copyFile('worker.mjs','dist/server/index.js');
await writeFile('dist/server/page.mjs','export const page = '+JSON.stringify(await readFile('index.html','utf8'))+';\n');
