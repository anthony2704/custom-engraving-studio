// Exercise actual editor rotation, pointer, export and draft helpers locally.
// Images, Canvas and IndexedDB are in-memory fixtures; no network or email.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../app.js', import.meta.url), 'utf8');
function actualFunction(name) {
  const match = new RegExp(`(?:async )?function ${name}\\(`).exec(source);
  assert.ok(match, `Missing actual function ${name}`);
  const firstLine = source.slice(match.index, source.indexOf('\n', match.index));
  if (firstLine.trimEnd().endsWith('}')) return firstLine;
  const end = source.indexOf('\n  }', match.index);
  assert.ok(end > match.index, `Cannot extract actual function ${name}`);
  return source.slice(match.index, end + 4);
}

const plain = (object) => JSON.parse(JSON.stringify(object));
function near(actual, expected, label = 'value', epsilon = 1e-6) {
  assert.ok(Math.abs(actual - expected) <= epsilon, `${label}: ${actual} != ${expected}`);
}
function nearPoint(actual, expected, label) {
  near(actual.x, expected.x, `${label} x`); near(actual.y, expected.y, `${label} y`);
}
function multiply(a, b) {
  return [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
}
function recordingContext() {
  let matrix = [1, 0, 0, 1, 0, 0]; const stack = []; const calls = [];
  const point = (x, y) => ({ x: matrix[0] * x + matrix[2] * y + matrix[4], y: matrix[1] * x + matrix[3] * y + matrix[5] });
  const context = new Proxy({
    calls, measureText: (text) => ({ width: String(text).length * 20 }),
    save() { stack.push([...matrix]); calls.push({ method: 'save' }); },
    restore() { assert.ok(stack.length, 'Canvas restore must have a matching save'); matrix = stack.pop(); calls.push({ method: 'restore' }); },
    translate(x, y) { matrix = multiply(matrix, [1, 0, 0, 1, x, y]); },
    rotate(radians) { const c = Math.cos(radians), s = Math.sin(radians); matrix = multiply(matrix, [c, s, -s, c, 0, 0]); },
    scale(x, y) { matrix = multiply(matrix, [x, 0, 0, y, 0, 0]); },
    transform(...values) { matrix = multiply(matrix, values); },
    drawImage(image, ...args) {
      const [x, y, width, height] = args;
      calls.push({ method: 'drawImage', image, args, quad: [point(x, y), point(x + width, y), point(x + width, y + height), point(x, y + height)] });
    },
    fillText(text, x, y, ...args) { calls.push({ method: 'fillText', text, args, point: point(x, y), matrix: [...matrix] }); },
    strokeText(text, x, y, ...args) { calls.push({ method: 'strokeText', text, args, point: point(x, y), matrix: [...matrix] }); },
    assertBalanced() { assert.equal(stack.length, 0, 'Canvas save/restore balance'); nearPoint(point(0, 0), { x: 0, y: 0 }, 'restored Canvas origin'); },
  }, { get(target, key) { if (!(key in target)) target[key] = (...args) => calls.push({ method: key, args }); return target[key]; } });
  return context;
}

function editor(rect = { left: 47, top: 29, width: 360, height: 540 }) {
  const captures = new Set(); const ctx = recordingContext(); const images = new Map(); const outputs = []; const storage = new Map();
  const effects = { draws: 0, panels: 0, saves: 0 };
  const canvas = { style: {}, getBoundingClientRect: () => rect,
    setPointerCapture: (id) => captures.add(id), hasPointerCapture: (id) => captures.has(id), releasePointerCapture: (id) => captures.delete(id), captures };
  const document = { querySelector: () => null, createElement(tag) {
    assert.equal(tag, 'canvas'); const context = recordingContext();
    const output = { width: 0, height: 0, context, getContext: () => context, toDataURL: () => 'data:image/png;base64,cm90YXRlZA==', toBlob: (callback) => callback(new Blob(['rotated-png'], { type: 'image/png' })) };
    outputs.push(output); return output;
  } };
  const db = { transaction() {
    const transaction = { objectStore: () => ({
      get(key) { const request = {}; queueMicrotask(() => { request.result = storage.has(key) ? plain(storage.get(key)) : undefined; request.onsuccess?.(); }); return request; },
      put(value, key) { storage.set(key, plain(value)); queueMicrotask(() => transaction.oncomplete?.()); return {}; },
    }) }; return transaction;
  } };
  const names = ['clone', 'pushHistory', 'normalizeFinish', 'restoreSnapshot', 'undo', 'redo', 'activeItems', 'selectedItem', 'fontStack', 'textMetrics', 'itemBounds',
    'normalizeRotation', 'rotationRadians', 'rotatePoint', 'canvasUnitsPerPixel', 'selectionFrame', 'frameCorners', 'selectionGeometry', 'drawSelection', 'drawTextLine', 'drawItems',
    'pointerPoint', 'imageScaleLimits', 'setImageWidth', 'hitResizeHandle', 'hitRotationHandle', 'rotationGeometry', 'imageResizeGeometry', 'applyPointerGeometry', 'hitTest',
    'handleCanvasPointerDown', 'handleCanvasPointerMove', 'stopPointerAction', 'setFace', 'setItemRotation', 'ensureImages', 'exportFace', 'renderFaceDataUrl', 'readDraft', 'saveDraftNow'];
  const preamble = source.slice(source.indexOf('  const W ='), source.indexOf('  const canvas ='));
  const sandbox = { canvas, ctx, images, document, effects, console, Math, Date, Blob, queueMicrotask, clearTimeout, db };
  const stubs = `const dbPromise = Promise.resolve(db); let persistTimer;
    function getImage(src) { return images.get(src) || {complete:false}; }
    function draw() { effects.draws++; } function renderPanel() { effects.panels++; }
    function saveDraft() { effects.saves++; } function updateHistoryButtons() {} function renderAll() {}
    function syncRotationControls() {} function productBase(context,face,guides) { context.calls.push({method:'productBase',face,guides}); }`;
  vm.runInNewContext(`${preamble}\n${names.map(actualFunction).join('\n')}\n${stubs}\nglobalThis.api = {state,SAFE,${names.join(',')}};`, sandbox);
  const api = { ...sandbox.api, canvas, ctx, images, effects, outputs, storage };
  api.event = (point, details = {}) => ({ clientX: rect.left + point.x * rect.width / 900, clientY: rect.top + point.y * rect.height / 1350, pointerId: 1, pointerType: 'mouse', button: 0, buttons: 1, preventDefault() {}, ...details });
  api.down = (point, details) => api.handleCanvasPointerDown(api.event(point, details));
  api.move = (point, details) => api.handleCanvasPointerMove(api.event(point, details));
  api.up = (details = {}) => api.stopPointerAction({ pointerId: 1, ...details });
  api.image = (id = 'image', width = 600, height = 200, options = {}) => {
    const item = { id, type: 'image', src: id, x: 50, y: 50, width: 35, height: 25, ...options };
    images.set(id, { complete: true, naturalWidth: width, naturalHeight: height });
    api.state.faces[api.state.face].push(item); api.state.selectedId = id; return item;
  };
  api.text = (id = 'text', options = {}) => {
    const item = { id, type: 'text', text: 'Rotate me', x: 50, y: 50, size: 65, font: 'Roboto', align: 'center', ...options };
    api.state.faces[api.state.face].push(item); api.state.selectedId = id; return item;
  };
  api.box = (item) => api.itemBounds(ctx, item);
  api.geometry = (item) => api.selectionGeometry(ctx, item);
  return api;
}

const rotated = (point, center, degrees) => {
  const radians = degrees * Math.PI / 180, x = point.x - center.x, y = point.y - center.y;
  return { x: center.x + x * Math.cos(radians) - y * Math.sin(radians), y: center.y + x * Math.sin(radians) + y * Math.cos(radians) };
};
const centerOf = (box) => ({ x: box.centerX, y: box.centerY });
const oppositeCorner = (box, corner, degrees) => rotated({ x: box.centerX - corner.sx * box.width / 2, y: box.centerY - corner.sy * box.height / 2 }, centerOf(box), degrees);
let passed = 0;
async function check(name, callback) { await callback(); passed += 1; process.stdout.write(`PASS ${name}\n`); }

await check('rotation normalization supports every angle and old items without a rotation', () => {
  const api = editor();
  for (const [input, expected] of [[undefined, 0], [NaN, 0], [Infinity, 0], [-15, 345], [360, 0], [725, 5], [47.1254, 47.125], [359.9999, 0]]) near(api.normalizeRotation(input), expected);
  const item = api.image(); near(api.rotationRadians(item), 0);
  const oldGeometry = api.geometry(item); near(oldGeometry.angle, 0);
  nearPoint(oldGeometry.corners[0], { x: oldGeometry.frame.x, y: oldGeometry.frame.y }, 'legacy unrotated corner');
});

await check('image and text rendering rotate around their own centers and restore Canvas state', () => {
  const api = editor(); const image = api.image('art', 600, 200, { angle: 90 }); const text = api.text('words', { angle: 37, y: 70 });
  api.drawItems(api.ctx, 'front', null);
  const imageCall = api.ctx.calls.find((call) => call.method === 'drawImage'); const box = api.box(image);
  nearPoint(imageCall.quad[0], rotated({ x: box.x, y: box.y }, centerOf(box), 90), 'rotated image top-left');
  nearPoint(imageCall.quad[1], rotated({ x: box.x + box.width, y: box.y }, centerOf(box), 90), 'rotated image top-right');
  const textCall = api.ctx.calls.find((call) => call.method === 'fillText');
  near(Math.atan2(textCall.matrix[1], textCall.matrix[0]) * 180 / Math.PI, 37, 'text baseline angle');
  nearPoint(textCall.point, centerOf(api.box(text)), 'text center'); api.ctx.assertBalanced();
});

await check('rotated selection geometry and inverse hit testing follow the visible item', () => {
  const api = editor(); const item = api.image('wide', 1000, 100, { angle: 90 }); const box = api.box(item), geometry = api.geometry(item);
  for (const corner of geometry.corners) {
    const local = { x: corner.sx < 0 ? geometry.frame.x : geometry.frame.x + geometry.frame.width, y: corner.sy < 0 ? geometry.frame.y : geometry.frame.y + geometry.frame.height };
    nearPoint(corner, rotated(local, centerOf(box), 90), 'visible rotated corner');
    assert.equal(api.hitResizeHandle(corner)?.key, corner.key);
  }
  assert.equal(api.hitTest(rotated({ x: box.x + 10, y: box.centerY }, centerOf(box), 90))?.id, item.id);
  assert.equal(api.hitTest({ x: box.x + 10, y: box.centerY }), null, 'invisible old bounding area must not select image');
  const text = api.text('rotated-text', { angle: 60, y: 80 }); const textBox = api.box(text);
  assert.equal(api.hitTest(rotated({ x: textBox.x + 2, y: textBox.centerY }, centerOf(textBox), 60))?.id, text.id);
  assert.equal(api.hitResizeHandle(api.geometry(text).corners[0]), null, 'text keeps its current corner behavior');
});

await check('left and right aligned text rotates about the visible box and moves without an anchor jump', () => {
  for (const align of ['left', 'right']) {
    const api = editor(); const item = api.text('aligned', { align, angle: 63 }); const box = api.box(item), center = centerOf(box);
    const expectedCenterX = box.anchorX + (align === 'left' ? box.width / 2 : -box.width / 2);
    near(box.centerX, expectedCenterX, 'aligned visible center'); api.drawItems(api.ctx, 'front', null);
    const textCall = api.ctx.calls.find((call) => call.method === 'fillText');
    nearPoint(textCall.point, rotated({ x: box.anchorX, y: box.centerY }, center, 63), 'rotated historical alignment anchor');
    assert.equal(api.hitTest(center)?.id, item.id); api.down(center); assert.equal(api.state.dragging?.mode, 'move');
    api.move(center); near(item.x, 50, 'same point does not move aligned text'); assert.equal(api.state.undo.length, 0);
    api.move({ x: center.x + 30, y: center.y + 45 }); api.up(); const next = api.box(item);
    near(next.centerX, center.x + 30, 'aligned center moved x'); near(next.centerY, center.y + 45, 'aligned center moved y'); near(item.angle, 63);
  }
});

for (const degrees of [30, 90, 135, 270]) {
  await check(`all four corners resize a ${degrees} degrees image without moving the opposite world corner`, () => {
    for (const [naturalWidth, naturalHeight] of [[600, 200], [200, 600]]) for (const key of ['nw', 'ne', 'sw', 'se']) for (const scale of [.65, 1.3]) {
      const api = editor(); const item = api.image('art', naturalWidth, naturalHeight, { angle: degrees });
      const box = api.box(item), corner = api.geometry(item).corners.find((value) => value.key === key), fixed = oppositeCorner(box, corner, degrees);
      const delta = rotated({ x: corner.sx * box.width * (scale - 1), y: corner.sy * box.height * (scale - 1) }, { x: 0, y: 0 }, degrees);
      api.down(corner); assert.equal(api.state.dragging?.mode, 'resize'); api.move({ x: corner.x + delta.x, y: corner.y + delta.y }); api.up();
      const result = api.box(item); near(result.width, box.width * scale, 'resized width'); near(result.height, box.height * scale, 'resized height');
      near(result.width / result.height, naturalWidth / naturalHeight, 'retained aspect'); nearPoint(oppositeCorner(result, corner, degrees), fixed, 'fixed opposite corner'); near(item.angle, degrees);
    }
  });
}

for (const type of ['image', 'text']) {
  await check(`mouse and touch can rotate ${type} through 0 degrees with one history entry and capture cleanup`, () => {
    for (const pointerType of ['mouse', 'touch']) {
      const api = editor(); const item = api[type]('art', ...(type === 'image' ? [600, 200, { angle: 350 }] : [{ angle: 350 }]));
      const before = plain(item), geometry = api.geometry(item), center = centerOf(api.box(item));
      api.down(geometry.rotation, { pointerType }); assert.equal(api.state.dragging?.mode, 'rotate'); assert.equal(api.canvas.captures.has(1), true);
      api.move(rotated(geometry.rotation, center, 8), { pointerType }); near(item.angle, 358);
      api.move(rotated(geometry.rotation, center, 20), { pointerType }); near(item.angle, 10);
      api.move(rotated(geometry.rotation, center, 35), { pointerType }); near(item.angle, 25);
      api.up(); assert.equal(api.state.undo.length, 1); assert.equal(api.effects.saves, 1); assert.equal(api.canvas.captures.size, 0); assert.equal(api.state.dragging, null);
      for (const key of Object.keys(before).filter((key) => key !== 'angle')) assert.deepEqual(item[key], before[key], `rotation preserved ${key}`);
      api.undo(); assert.deepEqual(plain(api.state.faces.front[0]), before); api.redo(); near(api.state.faces.front[0].angle, 25);
    }
  });
}

await check('rotation supports Shift 15 degrees snapping and a click does not change an old draft', () => {
  const api = editor(); const item = api.image(), geometry = api.geometry(item), center = centerOf(api.box(item));
  api.down(geometry.rotation); api.move(geometry.rotation); api.up();
  assert.equal(Object.hasOwn(item, 'angle'), false); assert.equal(api.state.undo.length, 0); assert.equal(api.effects.saves, 0);
  api.down(geometry.rotation); api.move(rotated(geometry.rotation, center, 38), { shiftKey: true }); api.up(); near(item.angle, 45);
  const next = api.geometry(item); api.down(next.rotation); api.move(rotated(next.rotation, center, -20)); api.up(); near(item.angle, 25);
});

await check('pointer angles cross the atan2 seam in either direction and allow a full revolution', () => {
  for (const direction of [-1, 1]) {
    const api = editor(); const item = api.image('art', 600, 200, { angle: 17 }); const geometry = api.geometry(item), center = centerOf(api.box(item));
    api.down(geometry.rotation);
    for (const step of [90, 170, 190, 270, 350, 400]) {
      api.move(rotated(geometry.rotation, center, direction * step)); near(item.angle, api.normalizeRotation(17 + direction * step), 'continuous pointer angle');
    }
    api.up(); assert.equal(api.state.undo.length, 1);
  }
});

await check('rotation handle hit areas use CSS pixels at desktop and mobile scales', () => {
  for (const width of [210, 375, 900]) {
    const api = editor({ left: 22, top: 36, width, height: width * 1.5 }); const item = api.image('art', 600, 200, { angle: 41 });
    const geometry = api.geometry(item), units = api.canvasUnitsPerPixel();
    assert.ok(api.hitRotationHandle(geometry.rotation, 'mouse'));
    assert.equal(api.hitRotationHandle({ x: geometry.rotation.x + 25 * units.x, y: geometry.rotation.y }, 'mouse'), null);
    assert.ok(api.hitRotationHandle({ x: geometry.rotation.x + 16 * units.x, y: geometry.rotation.y }, 'touch'));
  }
});

await check('other pointers, cancellation and face switches cannot leak a rotation gesture', () => {
  for (const ending of ['pointercancel', 'lostpointercapture', 'face']) {
    const api = editor(); const item = api.image('front-art', 600, 200, { angle: 18 }); const geometry = api.geometry(item), center = centerOf(api.box(item));
    api.state.faces.back.push({ id: 'back-text', type: 'text', text: 'Other side', angle: 73, x: 50, y: 50 }); const originalBack = plain(api.state.faces.back);
    api.down(geometry.rotation); api.move(rotated(geometry.rotation, center, 30), { pointerId: 2 }); api.up({ pointerId: 2 });
    near(item.angle, 18); assert.equal(api.state.dragging?.pointerId, 1); api.move(rotated(geometry.rotation, center, 30)); near(item.angle, 48);
    if (ending === 'face') api.setFace('back'); else api.stopPointerAction({ type: ending, pointerId: 1 });
    assert.equal(api.state.dragging, null); assert.equal(api.canvas.captures.size, 0); api.move(rotated(geometry.rotation, center, 70)); near(item.angle, 48);
    assert.deepEqual(plain(api.state.faces.back), originalBack);
  }
});

await check('rotation controls normalize edits, skip no-op history and keep other layers unchanged', () => {
  const api = editor(); const image = api.image('image'), text = api.text('text', { angle: 40 }); const untouched = plain(image);
  api.setItemRotation(text, 400); assert.equal(api.state.undo.length, 0);
  api.setItemRotation(text, -35); near(text.angle, 325); assert.equal(api.state.undo.length, 1); assert.equal(api.effects.saves, 1);
  assert.deepEqual(plain(image), untouched); api.undo(); near(api.state.faces.front[1].angle, 40);
});

await check('PNG preview and both-face exports retain rotation without selection handles', async () => {
  const api = editor(); api.image('front-image', 600, 200, { angle: 32 }); api.state.face = 'back'; api.text('back-text', { angle: 281 }); api.state.face = 'front';
  await api.exportFace('front'); await api.exportFace('back'); api.renderFaceDataUrl('front');
  assert.equal(api.outputs.length, 3);
  for (const output of api.outputs) {
    assert.equal(output.width, 900); assert.equal(output.height, 1350); const calls = output.context.calls;
    assert.equal(calls.find((call) => call.method === 'productBase').guides, false);
    assert.equal(calls.some((call) => ['arc', 'strokeRect'].includes(call.method)), false, 'No export selection or rotation handles'); output.context.assertBalanced();
  }
  for (const output of [api.outputs[0], api.outputs[2]]) {
    const quad = output.context.calls.find((call) => call.method === 'drawImage').quad;
    near(Math.atan2(quad[1].y - quad[0].y, quad[1].x - quad[0].x) * 180 / Math.PI, 32, 'exported image angle');
  }
  const textCall = api.outputs[1].context.calls.find((call) => call.method === 'fillText');
  near(api.normalizeRotation(Math.atan2(textCall.matrix[1], textCall.matrix[0]) * 180 / Math.PI), 281, 'exported back text angle');
});

await check('actual IndexedDB helpers retain per-face rotation and legacy missing angles', async () => {
  const api = editor(); const first = api.image('front-image', 600, 200, { angle: 123.5 }); api.state.face = 'back'; const second = api.text('back-text', { angle: 278 }); const legacy = api.text('old-text');
  await api.saveDraftNow(); const draft = await api.readDraft();
  assert.equal(draft.faces.front[0].angle, first.angle); assert.equal(draft.faces.back[0].angle, second.angle);
  assert.equal(Object.hasOwn(draft.faces.back[1], 'angle'), false); near(api.rotationRadians(draft.faces.back[1]), 0);
  api.restoreSnapshot(JSON.stringify(draft)); near(api.state.faces.front[0].angle, 123.5); near(api.state.faces.back[0].angle, 278);
  assert.equal(legacy.text, 'Rotate me');
});

process.stdout.write(`Checked ${passed} rotation contracts using actual editor helpers; no network or emails.\n`);
