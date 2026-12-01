// Catalog contract and interaction checks; images/network are never requested.
import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';

const root = new URL('../', import.meta.url);
const expectedNames = ['Zorro Z91820', 'Zorro Z91771B', 'Zorro Z6007A', 'Zorro Z91328C', 'Zorro Z91006B', 'Zorro Z91329B', 'ZR Đồng Cối', 'Zorro Z9978B', 'Zorro Z8265B', 'Bạc Trơn Zorro', 'ZC5-Slim', 'Zorro Z-LS011B', 'Zorro Z8267B', 'Zorro Z6007B', 'Zorro Z91770B', 'Zorro Z8391', 'ZR Armor Dày 2.2mm', 'Zorro Z9610A-0', 'Zorro Z8268B', 'Vàng Trơn Zorro', 'Đồng Đỏ Copper', 'Zorro Z92070'];
const productsSource = await readFile(new URL('products.js', root), 'utf8');
const catalogSource = await readFile(new URL('catalog.js', root), 'utf8');

class Element {
  constructor(attributes = {}) { this.attributes = { ...attributes }; this.value = attributes.value || ''; this.textContent = ''; this.hidden = Object.hasOwn(attributes, 'hidden'); this.disabled = Object.hasOwn(attributes, 'disabled'); this.open = false; this.children = []; this.listeners = new Map(); this.dataset = {}; this.style = {}; this.focused = false; this.isConnected = true;
    for (const [key, value] of Object.entries(attributes)) if (key.startsWith('data-')) this.dataset[key.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = value;
    const classes = new Set((attributes.class || '').split(/\s+/)); this.classList = { add: (...keys) => keys.forEach((key) => classes.add(key)), remove: (...keys) => keys.forEach((key) => classes.delete(key)), toggle: (key, enabled) => { if (enabled) classes.add(key); else classes.delete(key); }, contains: (key) => classes.has(key) };
  }
  set innerHTML(value) { this._html = String(value); this.children = []; for (const tag of this._html.matchAll(/<([a-z][a-z0-9]*)\b([^>]*)>/gi)) { const attrs = {}; for (const attr of tag[2].matchAll(/([\w-]+)(?:="([^"]*)")?/g)) attrs[attr[1]] = attr[2] || ''; const child = new Element(attrs); child.tagName = tag[1].toUpperCase(); child.textContent = this._html.slice(tag.index + tag[0].length).split('<')[0]; this.children.push(child); } }
  get innerHTML() { return this._html || ''; }
  matches(selector) { if (selector.startsWith('#')) return this.attributes.id === selector.slice(1); if (selector.startsWith('.')) return this.classList.contains(selector.slice(1)); const compound = selector.match(/^([a-z]+)?(\[.+\])$/i); if (compound && compound[1] && this.tagName?.toLowerCase() !== compound[1].toLowerCase()) return false; const attr = (compound?.[2] || selector).match(/^\[([\w-]+)(?:=["']?([^"'\]]*)["']?)?\]$/); if (attr) return Object.hasOwn(this.attributes, attr[1]) && (attr[2] === undefined || this.attributes[attr[1]] === attr[2]); return this.tagName?.toLowerCase() === selector.toLowerCase(); }
  querySelector(selector) { return this.children.find((child) => child.matches(selector)) || null; }
  querySelectorAll(selector) { return this.children.filter((child) => child.matches(selector)); }
  addEventListener(type, handler) { const list = this.listeners.get(type) || []; list.push(handler); this.listeners.set(type, list); }
  fire(type, data = {}) { for (const handler of this.listeners.get(type) || []) handler({ target: this, currentTarget: this, preventDefault() {}, ...data }); }
  click() { if (!this.disabled) this.fire('click'); }
  focus() { this.focused = true; }
  setAttribute(key, value) { this.attributes[key] = String(value); }
  getAttribute(key) { return this.attributes[key] ?? null; }
  removeAttribute(key) { delete this.attributes[key]; }
  showModal() { this.open = true; }
  close() { this.open = false; this.fire('close'); }
  replaceWith(element) { this.replacement = element; }
  get firstElementChild() { return this.children[0] || null; }
  getBoundingClientRect() { return { left: 0, top: 0, right: 100, bottom: 100 }; }
}

function catalog() {
  const elements = new Map(); const document = {
    querySelector(selector) { const id = selector.replace(/^#/, ''); if (!elements.has(id)) elements.set(id, new Element({ id })); return elements.get(id); },
    getElementById(id) { return this.querySelector('#' + id); },
    querySelectorAll(selector) { return [...elements.values()].flatMap((element) => element.querySelectorAll(selector)); },
    createElement: () => new Element(),
  };
  const window = { location: { origin: 'https://khac-rieng-classic.pages.dev', href: 'https://khac-rieng-classic.pages.dev/san-pham/' } };
  const context = vm.createContext({ window, document, URL, console });
  vm.runInContext(productsSource, context);
  // Missing-photo behavior uses a fixture, so adding real shop photos cannot
  // invalidate the catalog contract checks or trigger any image requests.
  for (const product of window.ZORRO_PRODUCTS) {
    assert.equal(typeof product.images.front, 'string'); assert.equal(typeof product.images.back, 'string');
    product.images = { front: '', back: '' };
  }
  const instrumented = catalogSource.replace(/\}\)\(\);?\s*$/, 'window.__catalog = { normalizeSearch, safeImageUrl, productFaceMarkup, productCardMarkup, renderProducts, openProductPreview, closeProductPreview, bindImageFallbacks };\n})();');
  assert.notEqual(instrumented, catalogSource, 'Cannot instrument actual catalog IIFE');
  vm.runInContext(instrumented, context);
  return { ...window.__catalog, products: window.ZORRO_PRODUCTS, elements, document, control: (id) => document.getElementById(id) };
}

let passed = 0;
async function check(name, callback) { await callback(); passed += 1; process.stdout.write(`PASS ${name}\n`); }

// Checks follow the completed catalog implementation.
await check('catalog contains the exact requested models with unique IDs and explicit two-face photo fields', () => {
  const fixture = catalog(); assert.equal(fixture.products.length, expectedNames.length);
  assert.deepEqual(Array.from(fixture.products, (product) => product.name).sort(), [...expectedNames].sort());
  assert.equal(new Set(fixture.products.map((product) => product.id)).size, expectedNames.length);
  for (const product of fixture.products) {
    assert.match(product.id, /^[a-z0-9-]+$/); assert.ok(product.name.trim()); assert.notEqual(product.name.trim().toLowerCase(), 'input');
    assert.equal(typeof product.images.front, 'string'); assert.equal(typeof product.images.back, 'string');
  }
});

await check('initial catalog renders all models with front and back views and honest photo status', () => {
  const fixture = catalog(); const grid = fixture.control('productGrid');
  assert.equal(grid.querySelectorAll('[data-product-id]').length, expectedNames.length);
  assert.equal(grid.querySelectorAll('.product-card-face').length, expectedNames.length * 2);
  for (const name of expectedNames) assert.ok(grid.innerHTML.includes(name), `Missing ${name}`);
  assert.equal(fixture.control('productCount').textContent, `${expectedNames.length} sản phẩm`); assert.equal(fixture.control('productEmpty').hidden, true);
  const allMissing = fixture.products.every((product) => !product.images.front && !product.images.back);
  if (allMissing) {
    assert.equal(grid.querySelectorAll('img').length, 0);
    assert.equal(grid.querySelectorAll('[data-view-product]').filter((button) => button.disabled).length, expectedNames.length);
    assert.equal(grid.querySelectorAll('.product-photo-placeholder').length, expectedNames.length * 2);
    assert.equal(fixture.control('photoStatus').hidden, false);
  }
});

await check('every catalog model has a distinct editor link even before its photographs arrive', () => {
  const fixture = catalog(); const links = fixture.control('productGrid').querySelectorAll('.product-card-customize');
  assert.equal(links.length, expectedNames.length);
  for (const product of fixture.products) {
    const href = `/san-pham/${product.id}/`;
    const link = links.find((element) => element.getAttribute('href') === href);
    assert.ok(link, `Missing editor route for ${product.name}`);
    assert.equal(link.disabled, false);
    assert.ok(link.getAttribute('aria-label').includes(product.name));
    assert.equal(product.editor.imageFit, 'contain');
  }
});

await check('search uses exact model codes, case folding, and Vietnamese diacritics consistently', () => {
  const fixture = catalog(); const input = fixture.control('productSearch');
  for (const [query, expected] of [['z91771b', 'Zorro Z91771B'], ['Z-LS011B', 'Zorro Z-LS011B'], ['dong coi', 'ZR Đồng Cối'], ['BAC TRON', 'Bạc Trơn Zorro'], ['armor day 2.2mm', 'ZR Armor Dày 2.2mm'], ['z92070', 'Zorro Z92070']]) {
    input.value = query; input.fire('input'); const grid = fixture.control('productGrid');
    assert.equal(grid.querySelectorAll('[data-product-id]').length, 1, `Wrong result count for ${query}`);
    assert.ok(grid.innerHTML.includes(expected), `Wrong model for ${query}`);
    assert.equal(fixture.control('productCount').textContent, `1 / ${expectedNames.length} sản phẩm`);
  }
});

await check('no-results state can clear the search and restore all product cards', () => {
  const fixture = catalog(); const input = fixture.control('productSearch');
  input.value = 'definitely-not-a-zorro-model'; input.fire('input');
  assert.equal(fixture.control('productGrid').querySelectorAll('[data-product-id]').length, 0);
  assert.equal(fixture.control('productEmpty').hidden, false);
  fixture.control('clearProductSearch').click();
  assert.equal(input.value, ''); assert.equal(input.focused, true);
  assert.equal(fixture.control('productGrid').querySelectorAll('[data-product-id]').length, expectedNames.length); assert.equal(fixture.control('productEmpty').hidden, true);
});

await check('missing back photos never borrow the front image or another model photo', () => {
  const fixture = catalog(); const first = fixture.products[0]; const second = fixture.products[1];
  first.images.front = 'https://images.example.test/model-one/front.png'; first.images.back = ''; second.images.front = ''; second.images.back = '';
  const front = fixture.productFaceMarkup(first, 'front'); const back = fixture.productFaceMarkup(first, 'back');
  assert.ok(front.includes(first.images.front)); assert.ok(front.includes('Mặt trước'));
  assert.equal(back.includes('<img'), false); assert.ok(back.includes('Ảnh đang cập nhật')); assert.ok(back.includes('Mặt sau'));
  const secondMarkup = fixture.productCardMarkup(second);
  assert.equal(secondMarkup.includes(first.images.front), false); assert.equal(secondMarkup.includes('<img'), false);
  first.images.back = 'https://images.example.test/model-one/back.png';
  const card = fixture.productCardMarkup(first);
  assert.ok(card.includes(first.images.front)); assert.ok(card.includes(first.images.back)); assert.equal(card.includes('disabled'), false);
});

await check('unsafe image URLs produce placeholders instead of executable or credential-bearing sources', () => {
  const fixture = catalog();
  for (const url of ['javascript:alert(1)', 'data:text/html,hello', 'file:///private/photo.png', 'https://user:password@example.com/photo.png', 'http://untrusted.example/photo.png']) {
    assert.equal(fixture.safeImageUrl(url), '');
    const markup = fixture.productFaceMarkup({ name: 'Model', images: { front: url, back: '' } }, 'front');
    assert.equal(markup.includes('<img'), false);
  }
  assert.equal(fixture.safeImageUrl('/assets/model/front.png'), 'https://khac-rieng-classic.pages.dev/assets/model/front.png');
});

await check('large preview shows only the selected model and returns focus when closed', () => {
  const fixture = catalog(); const first = fixture.products[0]; const second = fixture.products[1];
  first.images.front = 'https://images.example.test/first-front.png'; first.images.back = 'https://images.example.test/first-back.png';
  second.images.front = 'https://images.example.test/second-front.png'; second.images.back = '';
  fixture.renderProducts(); const trigger = fixture.control('productGrid').querySelectorAll('[data-view-product]')[0]; fixture.document.activeElement = trigger;
  trigger.click(); assert.equal(fixture.control('productDialog').open, true);
  assert.equal(fixture.control('productDialogTitle').textContent, first.name);
  const preview = fixture.control('productDialogFaces').innerHTML;
  assert.ok(preview.includes(first.images.front)); assert.ok(preview.includes(first.images.back)); assert.equal(preview.includes(second.images.front), false);
  fixture.control('closeProductDialog').click(); assert.equal(fixture.control('productDialog').open, false); assert.equal(trigger.focused, true);
  fixture.openProductPreview(second.id); const secondPreview = fixture.control('productDialogFaces').innerHTML;
  assert.ok(secondPreview.includes(second.images.front)); assert.ok(secondPreview.includes('Ảnh đang cập nhật')); assert.equal(secondPreview.includes(first.images.front), false);
});

await check('photo load errors replace only that photo with the correct missing-face status', () => {
  const fixture = catalog(); const first = fixture.products[0];
  first.images.front = 'https://images.example.test/front.png'; first.images.back = 'https://images.example.test/back.png'; fixture.renderProducts();
  const images = fixture.control('productGrid').querySelectorAll('img[data-photo-face]'); assert.equal(images.length, 2);
  const back = images.find((image) => image.dataset.photoFace === 'back'); back.fire('error');
  assert.ok(back.replacement); assert.equal(back.replacement.getAttribute('aria-label'), 'Ảnh mặt sau đang cập nhật');
  assert.equal(images.find((image) => image.dataset.photoFace === 'front').replacement, undefined);
  assert.equal(fixture.control('photoStatus').hidden, false);
});

await check('unknown or photoless preview requests leave the dialog closed', () => {
  const fixture = catalog(); for (const product of fixture.products) product.images = { front: '', back: '' };
  fixture.openProductPreview('unknown'); assert.equal(fixture.control('productDialog').open, false);
  fixture.openProductPreview(fixture.products[0].id); assert.equal(fixture.control('productDialog').open, false);
});

await check('deployed catalog and nested Classic editor routes resolve all local static assets and links', async () => {
  const dist = fileURLToPath(new URL('dist/', root));
  const fixture = catalog();
  for (const route of ['index.html', 'san-pham/index.html', 'san-pham/classic/index.html', ...Array.from(fixture.products, (product) => `san-pham/${product.id}/index.html`)]) {
    const page = await readFile(path.join(dist, route), 'utf8');
    const base = new URL(route.replace(/index\.html$/, ''), 'https://local.test/');
    for (const match of page.matchAll(/\b(?:href|src)="([^"]+)"/g)) {
      if (match[1].startsWith('#')) continue;
      const url = new URL(match[1], base); if (url.origin !== base.origin) continue;
      let target = path.resolve(dist, '.' + decodeURIComponent(url.pathname));
      assert.ok(target.toLowerCase().startsWith(path.resolve(dist).toLowerCase()), 'Local asset path escaped dist');
      let info = await stat(target); if (info.isDirectory()) { target = path.join(target, 'index.html'); info = await stat(target); }
      assert.equal(info.isFile(), true, `${route} has unresolved asset/link ${match[1]}`);
    }
  }
  const nested = await readFile(path.join(dist, 'san-pham/classic/index.html'), 'utf8');
  for (const filename of ['styles.css', 'config.js', 'submission.js', 'app.js']) assert.ok(nested.includes(`="/${filename}"`), `Classic nested editor needs root-absolute ${filename}`);
  assert.ok(nested.includes('id="productCanvas"')); assert.ok(nested.includes('id="textInput"') || nested.includes('id="editorBody"'));
  assert.ok(nested.includes('href="/san-pham/"'));
});

await check('generated product routes include their own titles and the shared product data before app code', async () => {
  const fixture = catalog();
  for (const product of fixture.products) {
    const route = new URL(`dist/san-pham/${product.id}/index.html`, root);
    const page = await readFile(route, 'utf8');
    const title = page.match(/<title>([^<]+)<\/title>/)?.[1];
    assert.ok(title?.includes(product.name), `Wrong page title for ${product.id}`);
    assert.ok(page.includes('id="productCanvas"'), `Missing customizer for ${product.id}`);
    assert.ok(page.indexOf('src="/products.js"') >= 0 && page.indexOf('src="/products.js"') < page.indexOf('src="/app.js"'), `Product data must precede customizer for ${product.id}`);
  }
});

await check('public photo import discovers only each model own face files and preserves explicit URLs', async () => {
  const temporaryParent = path.resolve(tmpdir());
  const temporaryRoot = await mkdtemp(path.join(temporaryParent, 'custom-engraving-catalog-test-'));
  try {
    for (const directory of ['scripts', 'san-pham', 'integrations/google-apps-script', 'public/products/fixture-one', 'public/products/fixture-two']) await mkdir(path.join(temporaryRoot, directory), { recursive: true });
    for (const filename of ['index.html', 'app.js', 'styles.css', 'config.js', 'submission.js', 'product-editor.js', 'submit-complete.html', 'ket-noi-google.html', 'catalog.css', 'catalog.js', 'san-pham/index.html', 'integrations/google-apps-script/Code.gs', 'scripts/sync-static.mjs']) await copyFile(new URL(filename, root), path.join(temporaryRoot, filename));
    const fixtures = [
      { id: 'fixture-one', name: 'Fixture One', code: 'ONE', images: { front: '', back: '' } },
      { id: 'fixture-two', name: 'Fixture Two', code: 'TWO', images: { front: 'https://shop.example.test/approved.webp', back: '' } },
    ];
    await writeFile(path.join(temporaryRoot, 'products.js'), `window.ZORRO_PRODUCTS=${JSON.stringify(fixtures)};`);
    const importedFront = Buffer.from('test-only-front-file'); const importedBack = Buffer.from('test-only-back-file');
    await writeFile(path.join(temporaryRoot, 'public/products/fixture-one/FRONT.PNG'), importedFront);
    await writeFile(path.join(temporaryRoot, 'public/products/fixture-one/front-logo.png'), 'ignored not a face filename');
    await writeFile(path.join(temporaryRoot, 'public/products/fixture-two/front.jpg'), 'must not replace explicit URL');
    await writeFile(path.join(temporaryRoot, 'public/products/fixture-two/back.JPEG'), importedBack);
    execFileSync(process.execPath, [path.join(temporaryRoot, 'scripts/sync-static.mjs')], { cwd: temporaryRoot, stdio: 'pipe' });
    const scope = { window: {} }; vm.runInNewContext(await readFile(path.join(temporaryRoot, 'dist/products.js'), 'utf8'), scope);
    const [first, second] = scope.window.ZORRO_PRODUCTS;
    assert.equal(first.images.front, '/products/fixture-one/FRONT.PNG'); assert.equal(first.images.back, '');
    assert.equal(second.images.front, fixtures[1].images.front); assert.equal(second.images.back, '/products/fixture-two/back.JPEG');
    assert.deepEqual(await readFile(path.join(temporaryRoot, 'dist/products/fixture-one/FRONT.PNG')), importedFront);
    assert.deepEqual(await readFile(path.join(temporaryRoot, 'dist/products/fixture-two/back.JPEG')), importedBack);
    await assert.rejects(stat(path.join(temporaryRoot, 'dist/public')));
    for (const product of fixtures) assert.ok((await stat(path.join(temporaryRoot, `dist/san-pham/${product.id}/index.html`))).isFile());
  } finally {
    const resolved = path.resolve(temporaryRoot);
    assert.equal(path.dirname(resolved), temporaryParent); assert.ok(path.basename(resolved).startsWith('custom-engraving-catalog-test-'));
    await rm(resolved, { recursive: true, force: true });
  }
});

process.stdout.write(`Checked ${passed} product catalog contracts and interactions without network requests.\n`);
