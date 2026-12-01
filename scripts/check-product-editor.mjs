// Product editor routing, photo/export safety, identity and draft checks.
// Product photographs, Canvas, and IndexedDB are local in-memory fixtures.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const editorSource = await readFile(new URL('product-editor.js', root), 'utf8');
const appSource = await readFile(new URL('app.js', root), 'utf8');
const catalogSource = await readFile(new URL('products.js', root), 'utf8');
const defaultProducts = { window: {} }; vm.runInNewContext(catalogSource, defaultProducts);
const clone = (object) => JSON.parse(JSON.stringify(object));

function actualAppFunction(name) {
  const match = new RegExp(`(?:async )?function ${name}\\(`).exec(appSource); assert.ok(match, `Missing actual app helper ${name}`);
  const line = appSource.slice(match.index, appSource.indexOf('\n', match.index));
  if (line.trimEnd().endsWith('}')) return line;
  return appSource.slice(match.index, appSource.indexOf('\n  }', match.index) + 4);
}

function node() {
  const classes = new Set(); const children = [];
  return { hidden: false, disabled: false, textContent: '', innerHTML: '', attributes: {}, dataset: {}, children,
    classList: { add: (...values) => values.forEach((value) => classes.add(value)), contains: (value) => classes.has(value) },
    setAttribute(key, value) { this.attributes[key] = String(value); },
    append(...values) { children.push(...values); }, replaceChildren(...values) { children.splice(0, children.length, ...values); },
    querySelector() { return this.swatch ||= node(); },
  };
}

function fixture(pathname = '/san-pham/z91328c/', options = {}) {
  const elements = new Map(); const canvases = []; const imageEvents = []; const pendingImages = []; const timers = new Map(); let timerId = 0;
  const products = clone(options.products || defaultProducts.window.ZORRO_PRODUCTS); const storage = options.storage || new Map();
  if (!options.products) for (const product of products) product.images = { front: '', back: '' };
  const images = options.images || {};
  const document = { title: '', body: node(),
    querySelector(selector) { if (!elements.has(selector)) elements.set(selector, node()); return elements.get(selector); },
    querySelectorAll(selector) {
      if (selector === '.face-option') return ['front', 'back'].map((face) => { const element = this.querySelector('face-' + face); element.dataset.face = face; return element; });
      if (selector === '.topbar-center strong, .product-summary strong') return [this.querySelector('header-name'), this.querySelector('summary-name')];
      return [];
    },
    createElement(tag) {
      if (tag !== 'canvas') return node();
      const canvas = { width: 0, height: 0, calls: [], toDataURL: () => 'data:image/png;base64,bW9jay1leHBvcnQ=', toBlob: (callback) => callback(new Blob(['mock-png'], { type: 'image/png' })) };
      const context = new Proxy({
        drawImage(image, ...args) { this.lastImage = image; canvas.calls.push({ op: 'drawImage', src: image.src, args }); },
        getImageData() {
          if (this.lastImage?.tainted) throw new Error('SecurityError');
          const data = new Uint8ClampedArray(canvas.width * canvas.height * 4); data.fill(255);
          for (let y = Math.floor(canvas.height * .1); y < canvas.height * .9; y++) for (let x = Math.floor(canvas.width * .2); x < canvas.width * .8; x++) { const at = (y * canvas.width + x) * 4; data[at] = 100; data[at + 1] = 110; data[at + 2] = 120; }
          return { data };
        },
      }, { get(target, key) { if (!(key in target)) target[key] = (...args) => canvas.calls.push({ op: key, args }); return target[key]; } });
      canvas.getContext = () => context; canvases.push(canvas); return canvas;
    },
  };
  class Image {
    set src(value) {
      this._src = value; const image = images[value] || { error: true };
      imageEvents.push({ src: value, crossOrigin: this.crossOrigin });
      const settle = () => { this.complete = true; this.naturalWidth = image.error ? 0 : image.width || 180; this.naturalHeight = image.error ? 0 : image.height || 300; this.tainted = image.tainted; if (image.error) this.onerror?.(); else this.onload?.(); };
      if (image.deferred) pendingImages.push(settle); else queueMicrotask(settle);
    }
    get src() { return this._src; }
  }
  const window = { location: { pathname, origin: 'https://local.test' }, ZORRO_PRODUCTS: products };
  const context = vm.createContext({ window, document, Image, URL, Blob, Uint8ClampedArray, console, setTimeout: (callback, delay) => { const id = ++timerId; timers.set(id, { callback, delay }); return id; }, clearTimeout: (id) => timers.delete(id) });
  vm.runInContext(editorSource, context);
  const product = window.ProductEditor;
  const names = ['readDraft', 'saveDraft', 'saveDraftNow', 'clone', 'ensureImages', 'exportFace', 'renderFaceDataUrl', 'productBase', 'buildSubmissionPayload'];
  const db = { transaction() {
    const transaction = { objectStore() { return {
      get(key) { const request = {}; queueMicrotask(() => { request.result = storage.has(key) ? clone(storage.get(key)) : undefined; request.onsuccess?.(); }); return request; },
      put(value, key) { storage.set(key, clone(value)); const request = {}; queueMicrotask(() => { request.onsuccess?.(); transaction.oncomplete?.(); }); return request; },
    }; } }; return transaction;
  } };
  context.__db = db; context.__draws = [];
  const preamble = appSource.slice(appSource.indexOf('  const W ='), appSource.indexOf('  const canvas ='));
  vm.runInContext(`${preamble}\nconst dbPromise = Promise.resolve(__db); let persistTimer;\n${names.map(actualAppFunction).join('\n')}\nfunction drawItems(context,face,selected) {__draws.push({face,selected});}\nglobalThis.app = {state,SAFE,${names.join(',')}};`, context);
  return { product, products, app: context.app, storage, document, canvases, imageEvents, pendingImages, timers, context,
    initialize() { product.initialize(() => {}); },
    async flushDebounce() { for (const [id, timer] of [...timers]) if (timer.delay === 350) { timers.delete(id); await timer.callback(); } },
  };
}

function photoFixture(overrides = {}) {
  const products = clone(defaultProducts.window.ZORRO_PRODUCTS);
  const model = products.find((product) => product.id === 'z91328c');
  model.images = { front: 'https://local.test/fixtures/front.png', back: 'https://local.test/fixtures/back.png', ...overrides };
  return { products, images: { 'https://local.test/fixtures/front.png': { width: 180, height: 300 }, 'https://local.test/fixtures/back.png': { width: 180, height: 300 } } };
}

let passed = 0;
async function check(name, callback) { await callback(); passed += 1; process.stdout.write(`PASS ${name}\n`); }

await check('root and Classic routes preserve the legacy draft key and procedural product identity', async () => {
  for (const route of ['/', '/san-pham/classic/', '/san-pham/classic']) {
    const test = fixture(route); assert.equal(test.product.isProduct, false); assert.equal(test.product.id, 'classic'); assert.equal(test.product.name, 'Classic'); assert.equal(test.product.draftKey, 'current'); assert.equal(test.product.ready(), true); await test.product.ensureReady();
  }
});

await check('every product route resolves its own name, code, filename and isolated draft key', () => {
  for (const model of defaultProducts.window.ZORRO_PRODUCTS) {
    const test = fixture(`/san-pham/${model.id}/`);
    assert.equal(test.product.isProduct, true); assert.equal(test.product.invalid, false);
    assert.equal(test.product.name, model.name); assert.equal(test.product.code, model.code); assert.equal(test.product.filename, model.id); assert.equal(test.product.draftKey, `product:${model.id}`);
  }
});

await check('unknown model IDs remain explicit unavailable products instead of showing Classic', async () => {
  const test = fixture('/san-pham/does-not-exist/'); test.initialize();
  assert.equal(test.product.invalid, true); assert.equal(test.product.isProduct, true); assert.notEqual(test.product.name, 'Classic'); assert.equal(test.product.ready(), false);
  assert.ok(test.document.querySelector('#productPhotoStatus').textContent.includes('không có trong bộ sưu tập'));
  await assert.rejects(test.product.ensureReady(), /PRODUCT_PHOTOS_UNAVAILABLE/);
});

await check('missing product photos show explicit placeholders and block both PNG export paths', async () => {
  const test = fixture(); test.initialize();
  assert.equal(test.product.ready(), false); assert.equal(test.document.querySelector('.product-finish-picker').hidden, true);
  for (const selector of ['#downloadFaces', '#openPreview', '#openSubmit']) assert.equal(test.document.querySelector(selector).disabled, true);
  await assert.rejects(test.app.exportFace('front'), /PRODUCT_PHOTOS_UNAVAILABLE/); assert.throws(() => test.app.renderFaceDataUrl('back'), /PRODUCT_PHOTOS_UNAVAILABLE/);
  const canvas = test.document.createElement('canvas'); test.app.productBase(canvas.getContext('2d'), 'front', true);
  assert.equal(canvas.calls.some((call) => call.op === 'drawImage'), false);
  assert.ok(canvas.calls.some((call) => call.op === 'fillText' && call.args[0] === 'Zorro Z91328C'));
});

await check('a front photograph alone never stands in for the missing back photograph', async () => {
  const test = fixture('/san-pham/z91328c/', photoFixture({ back: '' })); test.initialize();
  await assert.rejects(test.product.ensureReady(), /PRODUCT_PHOTOS_UNAVAILABLE/);
  assert.equal(test.product.ready(), false); assert.equal(test.imageEvents.length, 1);
  await assert.rejects(test.app.exportFace('front'), /PRODUCT_PHOTOS_UNAVAILABLE/);
  const canvas = test.document.createElement('canvas'); test.product.drawBase(canvas.getContext('2d'), 'back', false);
  assert.equal(canvas.calls.some((call) => call.op === 'drawImage'), false);
});

await check('photo readiness waits for both loads and requests anonymous CORS before assigning image URLs', async () => {
  const options = photoFixture(); for (const image of Object.values(options.images)) image.deferred = true;
  const test = fixture('/san-pham/z91328c/', options); test.initialize(); let resolved = false;
  const ready = test.product.ensureReady().then(() => { resolved = true; });
  await Promise.resolve(); assert.equal(resolved, false);
  test.pendingImages.shift()(); await Promise.resolve(); assert.equal(resolved, false);
  test.pendingImages.shift()(); await ready;
  assert.equal(test.product.ready(), true); assert.equal(test.document.querySelector('#openSubmit').disabled, false);
  assert.ok(test.imageEvents.every((event) => event.crossOrigin === 'anonymous'));
});

await check('failed or Canvas-tainted product photos keep export and submission unavailable', async () => {
  for (const mode of ['error', 'tainted']) {
    const options = photoFixture(); options.images['https://local.test/fixtures/back.png'][mode] = true;
    const test = fixture('/san-pham/z91328c/', options); test.initialize();
    await assert.rejects(test.product.ensureReady(), /PRODUCT_PHOTOS_UNAVAILABLE/);
    assert.equal(test.document.querySelector('#openSubmit').disabled, true);
    assert.throws(() => test.app.renderFaceDataUrl('front'), /PRODUCT_PHOTOS_UNAVAILABLE/);
  }
});

await check('available front/back photos export their own sources without guides or selection handles', async () => {
  const test = fixture('/san-pham/z91328c/', photoFixture()); test.initialize(); await test.product.ensureReady();
  const front = await test.app.exportFace('front'); const back = await test.app.exportFace('back');
  assert.equal(front.blob.type, 'image/png'); assert.equal(back.blob.type, 'image/png');
  const exports = test.canvases.filter((canvas) => canvas.width === 900 && canvas.height === 1350);
  assert.equal(exports.length, 2);
  for (const [index, canvas] of exports.entries()) {
    const photo = canvas.calls.find((call) => call.op === 'drawImage');
    assert.equal(photo.src, `https://local.test/fixtures/${index ? 'back' : 'front'}.png`);
    assert.equal(canvas.calls.some((call) => call.op === 'strokeRect' || (call.op === 'setLineDash' && call.args[0]?.some((value) => value > 0))), false);
    assert.ok(Math.abs(photo.args[2] / photo.args[3] - photo.args[6] / photo.args[7]) < 1e-8, 'Photo stretched during fitting');
  }
  assert.ok(test.context.__draws.every((entry) => entry.selected === null));
});

await check('per-face engraving bounds are honored without leaking a back export into active front bounds', async () => {
  const options = photoFixture(); const model = options.products.find((product) => product.id === 'z91328c');
  model.editor.bounds = { front: { x: 100, y: 150, width: 400, height: 600 }, back: { x: 120, y: 200, width: 420, height: 650 } };
  const test = fixture('/san-pham/z91328c/', options); test.initialize(); await test.product.ensureReady();
  assert.deepEqual(clone(test.product.bounds('front')), { x: 100, y: 150, w: 400, h: 600 });
  assert.deepEqual(clone(test.product.bounds('back')), { x: 120, y: 200, w: 420, h: 650 });
  await test.app.exportFace('back'); assert.deepEqual(clone(test.app.SAFE), clone(test.product.bounds('front')));
});

await check('normalized original-photo engraving areas map through cropping and fitting across photo sizes', async () => {
  const area = { x: .25, y: .2, width: .45, height: .5, radius: .02 };
  for (const [width, height] of [[180, 300], [360, 600], [500, 300], [1600, 2700]]) {
    const options = photoFixture(); const model = options.products.find((product) => product.id === 'z91328c');
    model.editor = { imageFit: 'contain', engravingArea: area };
    for (const image of Object.values(options.images)) Object.assign(image, { width, height });
    const test = fixture('/san-pham/z91328c/', options); test.initialize(); await test.product.ensureReady();
    const canvas = test.document.createElement('canvas'); test.product.drawBase(canvas.getContext('2d'), 'front', true);
    const photo = canvas.calls.find((call) => call.op === 'drawImage');
    const [cropX, cropY, cropW, cropH, fitX, fitY, fitW, fitH] = photo.args;
    const safe = test.product.bounds('front');
    const expected = { x: fitX + (area.x * width - cropX) * fitW / cropW, y: fitY + (area.y * height - cropY) * fitH / cropH,
      w: area.width * width * fitW / cropW, h: area.height * height * fitH / cropH, radius: area.radius * Math.min(width, height) * fitW / cropW };
    for (const key of Object.keys(expected)) assert.ok(Math.abs(safe[key] - expected[key]) < 1e-6, `Wrong normalized ${key} for ${width}x${height}: ${safe[key]} vs ${expected[key]}`);
    assert.ok(safe.x >= fitX && safe.y >= fitY && safe.x + safe.w <= fitX + fitW + 1e-6 && safe.y + safe.h <= fitY + fitH + 1e-6);
    const roundedGuide = canvas.calls.find((call) => call.op === 'roundRect'); assert.ok(roundedGuide, 'Expected a rounded engraving guide');
    assert.deepEqual(Array.from(roundedGuide.args), [safe.x, safe.y, safe.w, safe.h, safe.radius]);
  }
});

await check('front and back engraving areas retain their separate corner radii and positions', async () => {
  const options = photoFixture(); const model = options.products.find((product) => product.id === 'z91328c');
  model.editor = { imageFit: 'contain', engravingArea: {
    front: { x: .25, y: .2, width: .45, height: .5, radius: .02 },
    back: { x: .22, y: .15, width: .5, height: .65, radius: .035 },
  } };
  const test = fixture('/san-pham/z91328c/', options); test.initialize(); await test.product.ensureReady();
  const front = test.product.bounds('front'); const back = test.product.bounds('back');
  assert.notEqual(front.x, back.x); assert.notEqual(front.y, back.y); assert.notEqual(front.radius, back.radius);
  for (const [face, area] of [['front', front], ['back', back]]) {
    const canvas = test.document.createElement('canvas'); test.product.drawBase(canvas.getContext('2d'), face, true);
    const guide = canvas.calls.find((call) => call.op === 'roundRect'); assert.ok(guide); assert.equal(guide.args[4], area.radius);
  }
  await test.app.exportFace('back'); assert.deepEqual(clone(test.app.SAFE), clone(test.product.bounds('front')));
});

await check('legacy absolute engraving bounds take precedence over normalized photo areas', async () => {
  const options = photoFixture(); const model = options.products.find((product) => product.id === 'z91328c');
  model.editor = { bounds: { front: { x: 100, y: 150, width: 400, height: 600 }, back: { x: 120, y: 200, width: 420, height: 650 } }, engravingArea: { x: .25, y: .2, width: .45, height: .5, radius: .02 } };
  const test = fixture('/san-pham/z91328c/', options); test.initialize(); await test.product.ensureReady();
  assert.deepEqual(clone(test.product.bounds('front')), { x: 100, y: 150, w: 400, h: 600 });
  assert.deepEqual(clone(test.product.bounds('back')), { x: 120, y: 200, w: 420, h: 650 });
});

await check('invalid normalized photo areas cannot draw guides outside the actual fitted photo', async () => {
  for (const area of [{ x: -.1, y: .2, width: .4, height: .5 }, { x: .8, y: .2, width: .4, height: .5 }, { x: .25, y: .2, width: 0, height: .5 }, { x: .25, y: .2, width: .45, height: 2 }]) {
    const options = photoFixture(); options.products.find((product) => product.id === 'z91328c').editor = { engravingArea: area };
    const test = fixture('/san-pham/z91328c/', options); test.initialize(); await test.product.ensureReady();
    const canvas = test.document.createElement('canvas'); test.product.drawBase(canvas.getContext('2d'), 'front', true);
    const [,,,,x,y,w,h] = canvas.calls.find((call) => call.op === 'drawImage').args; const safe = test.product.bounds('front');
    assert.ok([safe.x, safe.y, safe.w, safe.h].every(Number.isFinite));
    assert.ok(safe.x >= x && safe.y >= y && safe.x + safe.w <= x + w + 1e-6 && safe.y + safe.h <= y + h + 1e-6);
  }
});

await check('rounded normalized engraving guides remain absent from both actual PNG export paths', async () => {
  const options = photoFixture(); options.products.find((product) => product.id === 'z91328c').editor = { engravingArea: { x: .25, y: .2, width: .45, height: .5, radius: .025 } };
  const test = fixture('/san-pham/z91328c/', options); test.initialize(); await test.product.ensureReady();
  await test.app.exportFace('front'); test.app.renderFaceDataUrl('back');
  for (const canvas of test.canvases.filter((canvas) => canvas.width === 900 && canvas.height === 1350)) {
    assert.equal(canvas.calls.some((call) => ['roundRect', 'strokeRect', 'stroke'].includes(call.op)), false);
    assert.equal(canvas.calls.some((call) => call.op === 'setLineDash' && call.args[0]?.some((value) => value > 0)), false);
  }
});

await check('submission payload contains the chosen model ID, display name, SKU and two designs', () => {
  const test = fixture(); const fields = new Map([['name', ' Customer '], ['contact', 'Customer@Example.COM'], ['phone', '0912 345 678'], ['note', 'Note']]);
  const payload = test.app.buildSubmissionPayload(fields, { dataUrl: 'front-png' }, { dataUrl: 'back-png' });
  assert.equal(payload.product, 'Zorro Z91328C'); assert.equal(payload.productId, 'z91328c'); assert.equal(payload.productCode, 'Z91328C');
  assert.equal(payload.name, 'Customer'); assert.equal(payload.email, 'customer@example.com'); assert.equal(payload.phone, '0912 345 678');
  assert.deepEqual(clone(payload.designs), { front: 'front-png', back: 'back-png' });
});

await check('draft storage keeps Zorro models separate while root and Classic share existing saved work', async () => {
  const storage = new Map([['current', { faces: { front: [{ id: 'legacy-text', type: 'text', text: 'Classic' }], back: [] }, finish: 'silver' }]]);
  const one = fixture('/san-pham/z91328c/', { storage }); const two = fixture('/san-pham/z6007a/', { storage });
  assert.equal(await one.app.readDraft(), null); assert.equal(await two.app.readDraft(), null);
  one.app.state.faces.front.push({ id: 'one', type: 'text', text: 'First model' }); await one.app.saveDraftNow();
  assert.equal(await two.app.readDraft(), null);
  two.app.state.faces.back.push({ id: 'two', type: 'text', text: 'Second model' }); two.app.saveDraft(); await two.flushDebounce();
  assert.equal((await one.app.readDraft()).faces.front[0].text, 'First model'); assert.equal((await two.app.readDraft()).faces.back[0].text, 'Second model');
  assert.equal(storage.get('product:z91328c').productId, 'z91328c'); assert.equal(storage.get('product:z6007a').productId, 'z6007a');
  for (const route of ['/', '/san-pham/classic/']) assert.equal((await fixture(route, { storage }).app.readDraft()).faces.front[0].id, 'legacy-text');
});

await check('submission completion returns to the selected known model and rejects arbitrary return paths', async () => {
  const page = await readFile(new URL('submit-complete.html', root), 'utf8');
  const script = [...page.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map((match) => match[1]).find((value) => value.includes('returnToDesign'));
  assert.ok(script, 'Missing actual product-aware completion script');
  for (const [id, expected] of [['z91328c', 'z91328c'], ['z6007a', 'z6007a'], ['classic', 'classic'], ['//outside.example', 'classic']]) {
    const elements = new Map(); const context = { window: { ZORRO_PRODUCTS: clone(defaultProducts.window.ZORRO_PRODUCTS), location: { search: '?product=' + encodeURIComponent(id) } }, URLSearchParams,
      document: { querySelector(selector) { if (!elements.has(selector)) elements.set(selector, node()); return elements.get(selector); } } };
    vm.runInNewContext(script, context);
    assert.equal(elements.get('#returnToDesign').href, `/san-pham/${expected}/`);
    assert.ok(elements.get('#submittedProduct').textContent.includes(expected === 'classic' ? 'Classic' : context.window.ZORRO_PRODUCTS.find((product) => product.id === expected).name));
  }
});

process.stdout.write(`Checked ${passed} product editor contracts with local in-memory photos and storage; no network or emails.\n`);
