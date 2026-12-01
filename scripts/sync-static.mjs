import { copyFile, cp, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const dist = new URL('dist/', root);
await mkdir(new URL('san-pham/classic/', dist), { recursive:true });
for (const filename of ['index.html', 'app.js', 'styles.css', 'config.js', 'submission.js', 'product-editor.js', 'submit-complete.html', 'ket-noi-google.html', 'catalog.css', 'catalog.js']) {
  await copyFile(new URL(filename, root), new URL(filename, dist));
}
await copyFile(new URL('san-pham/index.html', root), new URL('san-pham/index.html', dist));
await copyFile(new URL('index.html', root), new URL('san-pham/classic/index.html', dist));
await copyFile(new URL('integrations/google-apps-script/Code.gs', root), new URL('google-apps-script-code.txt', dist));

const catalogScope = { window: {} };
vm.runInNewContext(await readFile(new URL('products.js', root), 'utf8'), catalogScope, { filename: 'products.js' });
const sourceProducts = catalogScope.window.ZORRO_PRODUCTS;
if (!Array.isArray(sourceProducts)) throw new Error('products.js must declare window.ZORRO_PRODUCTS.');
const ids = new Set();
const products = await Promise.all(sourceProducts.map(async (product) => {
  if (!product || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(product.id) || product.id === 'classic'
    || ids.has(product.id) || typeof product.name !== 'string' || !product.name.trim()) {
    throw new Error('Product IDs must be unique URL-safe names with a product title.');
  }
  ids.add(product.id);
  const result = { ...product, images: { front: '', back: '', ...product.images } };
  let localFiles = [];
  try { localFiles = await readdir(new URL(`public/products/${product.id}/`, root)); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  for (const face of ['front', 'back']) {
    if (typeof result.images[face] === 'string' && result.images[face].trim()) continue;
    const filename = localFiles.find((name) => new RegExp(`^${face}\\.(png|jpe?g|webp)$`, 'i').test(name));
    if (filename) result.images[face] = `/products/${product.id}/${encodeURIComponent(filename)}`;
  }
  return result;
}));
await writeFile(new URL('products.js', dist), '// Generated from products.js and uploaded product photos.\nwindow.ZORRO_PRODUCTS = ' + JSON.stringify(products, null, 2) + ';\n');

const editorHtml = await readFile(new URL('index.html', root), 'utf8');
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
}
for (const product of products) {
  const routeDirectory = new URL(`san-pham/${product.id}/`, dist);
  await mkdir(routeDirectory, { recursive: true });
  const title = `Khắc riêng ${product.name} — Tự thiết kế sản phẩm`;
  const description = `Tự thiết kế khắc ${product.name}. Thêm chữ và hình ảnh của bạn trên mặt trước và mặt sau sản phẩm.`;
  const page = editorHtml.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(title)}</title>`)
    .replace(/<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i, `<meta name="description" content="${escapeHtml(description)}" />`);
  await writeFile(new URL('index.html', routeDirectory), page);
}
try {
  if ((await stat(new URL('public/', root))).isDirectory()) {
    for (const entry of await readdir(new URL('public/', root))) {
      await cp(new URL(entry, new URL('public/', root)), new URL(entry, dist), { recursive: true });
    }
  }
} catch (error) { if (error.code !== 'ENOENT') throw error; }
try {
  if ((await stat(new URL('assets/', root))).isDirectory()) await cp(new URL('assets/', root), new URL('assets/', dist), { recursive:true });
} catch (error) { if (error.code !== 'ENOENT') throw error; }
console.log(`Prepared /san-pham/ collection, Classic editor, and ${products.length} Zorro editor routes with shared static assets.`);
