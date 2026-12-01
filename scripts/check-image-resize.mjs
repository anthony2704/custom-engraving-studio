// Canvas interaction checks using actual app functions and a local mock canvas.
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

function drawingContext() {
  const calls = [];
  const context = new Proxy({ calls, measureText: (text) => ({ width: String(text).length * 10 }) }, {
    get(target, key) {
      if (!(key in target)) target[key] = (...args) => { calls.push({ method: key, args }); };
      return target[key];
    },
  });
  return context;
}

function mockCanvas(rect) {
  const captures = new Set(); const handlers = new Map();
  return {
    style: {}, rect,
    getBoundingClientRect() { return this.rect; },
    setPointerCapture(id) { captures.add(id); },
    hasPointerCapture(id) { return captures.has(id); },
    releasePointerCapture(id) { captures.delete(id); },
    addEventListener(type, handler) { handlers.set(type, handler); },
    captures, handlers,
  };
}

function pointerAt(canvas, point, detail = {}) {
  const rect = canvas.getBoundingClientRect();
  return { clientX: rect.left + point.x * rect.width / 900, clientY: rect.top + point.y * rect.height / 1350, pointerId: 1, button: 0, buttons: 1, isPrimary: true, preventDefault() {}, ...detail };
}

let passed = 0;
function check(name, callback) { callback(); passed += 1; process.stdout.write(`PASS ${name}\n`); }
function near(actual, expected, label = 'coordinate') { assert.ok(Math.abs(actual - expected) < 1e-7, `${label}: ${actual} != ${expected}`); }

// Actual function bindings and interaction checks follow the implementation.
function editor(rect = { left: 63, top: 27, width: 360, height: 540 }) {
  const canvas = mockCanvas(rect); const ctx = drawingContext(); const images = new Map();
  const effects = { draws: 0, panels: 0, saves: 0 };
  const names = ['clone', 'pushHistory', 'normalizeFinish', 'restoreSnapshot', 'undo', 'redo', 'activeItems', 'selectedItem', 'fontStack', 'textMetrics', 'normalizeRotation', 'rotationRadians', 'rotatePoint', 'itemBounds', 'canvasUnitsPerPixel', 'selectionFrame', 'frameCorners', 'selectionGeometry', 'drawSelection', 'drawTextLine', 'drawItems', 'pointerPoint', 'imageScaleLimits', 'setImageWidth', 'hitResizeHandle', 'hitRotationHandle', 'rotationGeometry', 'imageResizeGeometry', 'applyPointerGeometry', 'hitTest', 'handleCanvasPointerDown', 'handleCanvasPointerMove', 'stopPointerAction', 'setFace'];
  const preamble = source.slice(source.indexOf('  const W ='), source.indexOf('  const canvas ='));
  const sandbox = { canvas, ctx, images, effects, console, Math, Date };
  const stubs = `function getImage(src) { return images.get(src) || { complete: false }; } function draw() { effects.draws++; } function renderPanel() { effects.panels++; } function saveDraft() { effects.saves++; } function updateHistoryButtons() {} function renderAll() {} `;
  vm.runInNewContext(`${preamble}\n${names.map(actualFunction).join('\n')}\n${stubs}\nglobalThis.api = {state, SAFE, ${names.join(',')}};`, sandbox);
  const api = { ...sandbox.api, canvas, ctx, effects, images };
  api.event = (point, details) => pointerAt(canvas, point, details);
  api.down = (point, details) => api.handleCanvasPointerDown(api.event(point, details));
  api.move = (point, details) => api.handleCanvasPointerMove(api.event(point, details));
  api.up = (details = {}) => api.stopPointerAction({ pointerId: 1, ...details });
  api.image = (id = 'image-1', naturalWidth = 300, naturalHeight = 300, data = {}) => {
    const item = { id, type: 'image', src: id, x: 50, y: 50, width: 34, height: 26, ...data };
    images.set(item.src, { complete: true, naturalWidth, naturalHeight });
    api.state.faces[api.state.face].push(item); api.state.selectedId = id;
    return item;
  };
  api.box = (item) => api.itemBounds(ctx, item);
  api.corner = (item, key) => api.frameCorners(api.selectionFrame(ctx, item)).find((corner) => corner.key === key);
  return api;
}

const anchor = (box, corner) => ({ x: corner.sx < 0 ? box.x + box.width : box.x, y: corner.sy < 0 ? box.y + box.height : box.y });
const plain = (object) => JSON.parse(JSON.stringify(object));

for (const [shape, naturalWidth, naturalHeight] of [['square', 300, 300], ['wide', 1200, 200], ['tall', 200, 1200]]) {
  for (const key of ['nw', 'ne', 'sw', 'se']) {
    check(`${shape} image ${key} enlarges and shrinks with aspect ratio and opposite corner fixed`, () => {
      for (const scale of [1.4, 0.6]) {
        const api = editor(); const item = api.image('image-1', naturalWidth, naturalHeight);
        const box = api.box(item); const corner = api.corner(item, key); const fixed = anchor(box, corner);
        api.down(corner); assert.equal(api.state.dragging.mode, 'resize');
        const next = { x: corner.x + corner.sx * box.width * (scale - 1), y: corner.y + corner.sy * box.height * (scale - 1) };
        api.move(next); api.up();
        const result = api.box(item); const resultFixed = anchor(result, corner);
        near(result.width, box.width * scale, 'width'); near(result.height, box.height * scale, 'height');
        near(result.width / result.height, naturalWidth / naturalHeight, 'aspect ratio');
        near(resultFixed.x, fixed.x, 'opposite corner x'); near(resultFixed.y, fixed.y, 'opposite corner y');
      }
    });
  }
}

check('image bounds and handles follow actual fitted artwork instead of empty letterboxing', () => {
  const api = editor(); const item = api.image('wide-image', 1200, 100);
  const box = api.box(item); near(box.width / box.height, 12);
  assert.ok(box.height < api.SAFE.h * item.height / 100);
  const frame = api.selectionFrame(api.ctx, item); const units = api.canvasUnitsPerPixel();
  near((box.x - frame.x) / units.x, 3, 'screen padding x'); near((box.y - frame.y) / units.y, 3, 'screen padding y');
  assert.equal(api.hitTest({ x: box.centerX, y: box.centerY + 100 }), null);
});

check('corner pointerdown and zero movement do not jump artwork or create an undo entry', () => {
  const api = editor(); const item = api.image('wide-image', 1200, 200); const original = JSON.stringify(item);
  const corner = api.corner(item, 'se'); api.down(corner); api.move(corner); api.up();
  assert.equal(JSON.stringify(item), original); assert.equal(api.state.undo.length, 0); assert.equal(api.effects.saves, 0);
});

check('oversized and crossed-corner drags clamp size without flipping or moving the opposite corner', () => {
  for (const key of ['nw', 'ne', 'sw', 'se']) {
    for (const scale of [100, -100]) {
      const api = editor(); const item = api.image(); const box = api.box(item); const corner = api.corner(item, key); const fixed = anchor(box, corner);
      api.down(corner); api.move({ x: corner.x + corner.sx * box.width * (scale - 1), y: corner.y + corner.sy * box.height * (scale - 1) }); api.up();
      const result = api.box(item); const resultFixed = anchor(result, corner);
      assert.ok(result.width > 0 && result.height > 0);
      assert.ok(result.width <= api.SAFE.w + 1e-7 && result.height <= api.SAFE.h + 1e-7);
      if (scale < 0) near(Math.max(result.width, result.height), 24, 'minimum longest side');
      else near(Math.max(result.width / api.SAFE.w, result.height / api.SAFE.h), 1, 'maximum permitted dimension');
      near(resultFixed.x, fixed.x); near(resultFixed.y, fixed.y);
    }
  }
});

check('pointer conversion and mouse/touch handle hit areas track CSS scale and zoom', () => {
  for (const width of [200, 385, 450, 900]) {
    const api = editor({ left: 41, top: 19, width, height: width * 1.5 }); const item = api.image();
    const corner = api.corner(item, 'nw'); const units = api.canvasUnitsPerPixel();
    const point = { x: 415, y: 621 }; const converted = api.pointerPoint(api.event(point)); near(converted.x, point.x); near(converted.y, point.y);
    const nearMouse = { x: corner.x - 11 * units.x, y: corner.y };
    const outsideMouse = { x: corner.x - 13 * units.x, y: corner.y };
    assert.equal(api.hitResizeHandle(nearMouse, 'mouse').key, 'nw');
    assert.equal(api.hitResizeHandle(outsideMouse, 'mouse'), null);
    assert.equal(api.hitResizeHandle(outsideMouse, 'touch').key, 'nw');
    assert.equal(api.hitResizeHandle({ x: corner.x - 21 * units.x, y: corner.y }, 'touch'), null);
    api.down(nearMouse); api.move({ x: nearMouse.x - 30 * units.x, y: nearMouse.y - 30 * units.y });
    assert.equal(api.state.dragging.mode, 'resize'); assert.ok(api.box(item).width > 255.68); api.up();
    api.ctx.calls.length = 0; api.drawSelection(api.ctx, item);
    const arcs = api.ctx.calls.filter((call) => call.method === 'arc');
    for (const call of arcs.slice(0, 4)) near(call.args[2] / units.x, 5, 'visible corner handle radius CSS px');
    assert.equal(arcs.length, 5, 'Four resize handles and one rotation handle');
  }
});

check('text corner interaction moves text instead of resizing it', () => {
  const api = editor(); const text = { id: 'text-1', type: 'text', text: 'Text', x: 50, y: 50, size: 70, font: 'Roboto', width: 78, height: 12 };
  api.state.faces.front.push(text); api.state.selectedId = text.id;
  const frame = api.selectionFrame(api.ctx, text); const point = { x: frame.x, y: frame.y };
  assert.equal(api.hitResizeHandle(point), null); api.down(point);
  assert.equal(api.state.dragging.mode, 'move'); api.move({ x: point.x + 30, y: point.y + 40 }); api.up();
  assert.equal(text.size, 70); assert.equal(text.width, 78); assert.equal(text.height, 12); assert.ok(text.x > 50 && text.y > 50);
});

check('dragging an image body preserves dimensions and moves only the chosen image', () => {
  const api = editor(); const first = api.image('first', 300, 300, { x: 25, y: 30 }); const firstSnapshot = JSON.stringify(first);
  const second = api.image('second', 300, 300, { x: 70, y: 70 }); const box = api.box(second);
  api.down({ x: box.centerX, y: box.centerY }); assert.equal(api.state.dragging.mode, 'move');
  api.move({ x: box.centerX + 50, y: box.centerY + 65 }); api.up();
  assert.ok(second.x > 70 && second.y > 70); assert.equal(second.width, 34); assert.equal(second.height, 26);
  assert.equal(JSON.stringify(first), firstSnapshot);
});

check('selected image handles win over overlapping artwork, while body hit selects the top image', () => {
  const api = editor(); const selected = api.image('selected'); const corner = api.corner(selected, 'se');
  const other = api.image('other', 300, 300, { x: (corner.x - api.SAFE.x) / api.SAFE.w * 100, y: (corner.y - api.SAFE.y) / api.SAFE.h * 100 });
  api.state.selectedId = selected.id; api.down(corner);
  assert.equal(api.state.dragging.mode, 'resize'); assert.equal(api.state.dragging.id, selected.id); api.up();
  api.state.selectedId = null; const body = api.box(other); api.down({ x: body.centerX, y: body.centerY });
  assert.equal(api.state.selectedId, other.id); assert.equal(api.state.dragging.mode, 'move'); api.up();
});

check('other pointers cannot change or terminate the active resize gesture', () => {
  const api = editor(); const item = api.image(); const corner = api.corner(item, 'se'); const original = JSON.stringify(item);
  api.down(corner); assert.equal(api.canvas.captures.has(1), true);
  api.down({ x: 1, y: 1 }, { pointerId: 2 }); api.move({ x: corner.x + 100, y: corner.y + 100 }, { pointerId: 2 }); api.up({ pointerId: 2 });
  assert.equal(JSON.stringify(item), original); assert.equal(api.state.dragging.pointerId, 1); assert.equal(api.canvas.captures.has(1), true);
  api.move({ x: corner.x + 100, y: corner.y + 100 }); api.up();
  assert.equal(api.state.dragging, null); assert.equal(api.canvas.captures.size, 0); assert.equal(api.effects.saves, 1);
});

check('cancel or lost capture ends an action safely and later pointer moves do not resize', () => {
  for (const eventType of ['pointercancel', 'lostpointercapture']) {
    const api = editor(); const item = api.image(); const corner = api.corner(item, 'se'); api.down(corner);
    api.move({ x: corner.x + 80, y: corner.y + 80 });
    if (eventType === 'lostpointercapture') api.canvas.captures.delete(1);
    api.stopPointerAction({ type: eventType, pointerId: 1 });
    const stopped = JSON.stringify(item); api.move({ x: corner.x + 200, y: corner.y + 200 });
    assert.equal(api.state.dragging, null); assert.equal(api.canvas.captures.size, 0); assert.equal(JSON.stringify(item), stopped);
  }
});

check('one resize gesture adds one undo entry, supports redo, and a click adds none', () => {
  const api = editor(); const item = api.image(); const before = plain(item); const corner = api.corner(item, 'se');
  api.down(corner); api.move({ x: corner.x + 30, y: corner.y + 30 }); api.move({ x: corner.x + 70, y: corner.y + 70 }); api.move({ x: corner.x + 120, y: corner.y + 120 }); api.up();
  const after = plain(item); assert.equal(api.state.undo.length, 1); assert.equal(api.effects.saves, 1);
  api.undo(); assert.deepEqual(plain(api.state.faces.front[0]), before);
  api.redo(); assert.deepEqual(plain(api.state.faces.front[0]), after);
  const historyCount = api.state.undo.length; const newCorner = api.corner(api.state.faces.front[0], 'nw'); api.down(newCorner); api.up();
  assert.equal(api.state.undo.length, historyCount);
});

check('face switch clears capture and keeps the other face untouched', () => {
  const api = editor(); const item = api.image(); const corner = api.corner(item, 'se'); api.down(corner);
  api.setFace('back'); assert.equal(api.state.dragging, null); assert.equal(api.canvas.captures.size, 0);
  api.move({ x: corner.x + 80, y: corner.y + 80 }); assert.equal(api.state.faces.back.length, 0); assert.equal(item.width, 34);
});

check('image slider scales both dimensions proportionally after corner resize', () => {
  const api = editor(); const item = api.image('wide', 900, 300); const corner = api.corner(item, 'se');
  api.down(corner); api.move({ x: corner.x + 40, y: corner.y + 40 }); api.up();
  const before = api.box(item); api.setImageWidth(item, before.width / api.SAFE.w * 100 * 1.2);
  const after = api.box(item); near(after.width, before.width * 1.2); near(after.height, before.height * 1.2); near(after.width / after.height, 3);
});

check('export drawing omits handles, while interactive selection draws four corners and a rotation handle', () => {
  const api = editor(); const item = api.image();
  api.drawItems(api.ctx, 'front', null);
  assert.equal(api.ctx.calls.filter((call) => call.method === 'drawImage').length, 1);
  assert.equal(api.ctx.calls.filter((call) => ['strokeRect', 'arc'].includes(call.method)).length, 0);
  api.ctx.calls.length = 0; api.drawItems(api.ctx, 'front', item.id);
  assert.equal(api.ctx.calls.filter((call) => call.method === 'strokeRect').length, 1);
  assert.equal(api.ctx.calls.filter((call) => call.method === 'arc').length, 5);
});

process.stdout.write(`Checked ${passed} image resize interactions using actual editor functions.\n`);
