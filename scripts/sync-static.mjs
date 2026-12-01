import { copyFile, cp, mkdir, stat } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const dist = new URL('dist/', root);
await mkdir(new URL('san-pham/classic/', dist), { recursive:true });
for (const filename of ['index.html', 'app.js', 'styles.css', 'config.js', 'submission.js', 'submit-complete.html', 'ket-noi-google.html', 'catalog.css', 'catalog.js', 'products.js']) {
  await copyFile(new URL(filename, root), new URL(filename, dist));
}
await copyFile(new URL('san-pham/index.html', root), new URL('san-pham/index.html', dist));
await copyFile(new URL('index.html', root), new URL('san-pham/classic/index.html', dist));
await copyFile(new URL('integrations/google-apps-script/Code.gs', root), new URL('google-apps-script-code.txt', dist));
try {
  if ((await stat(new URL('assets/', root))).isDirectory()) await cp(new URL('assets/', root), new URL('assets/', dist), { recursive:true });
} catch (error) { if (error.code !== 'ENOENT') throw error; }
console.log('Prepared /san-pham/ collection and /san-pham/classic/ editor with shared static assets.');
