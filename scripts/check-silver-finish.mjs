// Verify renderer dispatch, isolation and export safety using actual Canvas code.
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

function canvasRecorder() {
  const calls = []; const stack = []; let path = [];
  let paint = { fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, shadowBlur: 0, shadowColor: 'transparent', globalAlpha: 1, lineDash: [] };
  const snapshot = () => structuredClone(paint);
  const context = new Proxy({
    calls,
    get depth() { return stack.length; },
    save() { stack.push(snapshot()); calls.push({ op: 'save' }); },
    restore() { assert.ok(stack.length, 'Canvas restore without matching save'); paint = stack.pop(); calls.push({ op: 'restore' }); },
    beginPath() { path = []; },
    closePath() { path.push({ op: 'closePath' }); },
    roundRect(...args) { path.push({ op: 'roundRect', args }); },
    moveTo(...args) { path.push({ op: 'moveTo', args }); },
    lineTo(...args) { path.push({ op: 'lineTo', args }); },
    arcTo(...args) { path.push({ op: 'arcTo', args }); },
    arc(...args) { path.push({ op: 'arc', args }); },
    ellipse(...args) { path.push({ op: 'ellipse', args }); },
    rect(...args) { path.push({ op: 'rect', args }); },
    clearRect(...args) { calls.push({ op: 'clearRect', args }); },
    fillRect(...args) { calls.push({ op: 'fillRect', args, paint: snapshot() }); },
    strokeRect(...args) { calls.push({ op: 'strokeRect', args, paint: snapshot() }); },
    fill() { calls.push({ op: 'fill', path: structuredClone(path), paint: snapshot() }); },
    stroke() { calls.push({ op: 'stroke', path: structuredClone(path), paint: snapshot() }); },
    clip() { calls.push({ op: 'clip', path: structuredClone(path) }); },
    setLineDash(values) { paint.lineDash = [...values]; calls.push({ op: 'setLineDash', values: [...values] }); },
    getLineDash() { return [...paint.lineDash]; },
    createLinearGradient(...args) { return gradient('linear', args); },
    createRadialGradient(...args) { return gradient('radial', args); },
  }, {
    get(target, key) { return key in target ? target[key] : paint[key]; },
    set(_target, key, value) { paint[key] = value; return true; },
  });
  function gradient(type, args) {
    const result = { type, args, stops: [] };
    Object.defineProperty(result, 'addColorStop', { value: (offset, color) => {
      assert.ok(Number.isFinite(offset) && offset >= 0 && offset <= 1, 'Invalid Canvas gradient stop');
      assert.equal(typeof color, 'string'); result.stops.push({ offset, color });
    } });
    return result;
  }
  return context;
}

let passed = 0;
async function check(name, callback) { await callback(); passed += 1; process.stdout.write(`PASS ${name}\n`); }

// Actual product renderer checks cover silver, copper, and the original gold.
function renderer() {
  const state = { finish: 'silver', faces: { front: [], back: [] } }; const outputs = []; const itemCalls = [];
  const preamble = source.slice(source.indexOf('  const W ='), source.indexOf('  const PALETTE ='));
  const names = ['roundedRect', 'productBase', 'drawSilverProduct', 'exportFace', 'renderFaceDataUrl'];
  if (source.includes('function drawSilverSurface(')) names.push('drawSilverSurface');
  names.push('drawCopperProduct');
  const document = { createElement(tag) {
    assert.equal(tag, 'canvas'); const context = canvasRecorder(); outputs.push(context);
    return { getContext: () => context, toBlob: (callback) => callback(new Blob(['mock-png'], { type: 'image/png' })), toDataURL: () => 'data:image/png;base64,bW9jaw==' };
  } };
  const sandbox = { state, document, outputs, itemCalls, Blob, console };
  const stubs = `async function ensureImages() {} function drawItems(context, face, selected) { itemCalls.push({face, selected}); }`;
  vm.runInNewContext(`${preamble}\n${names.map(actualFunction).join('\n')}\n${stubs}\nconst originalSilver = drawSilverProduct; let silverCalls = 0; drawSilverProduct = (...args) => { silverCalls++; return originalSilver(...args); }; const originalCopper = drawCopperProduct; let copperCalls = 0; drawCopperProduct = (...args) => { copperCalls++; return originalCopper(...args); }; globalThis.renderer = {state, ${names.join(',')}, get silverCalls() { return silverCalls; }, get copperCalls() { return copperCalls; }, get SAFE() { return SAFE; }};`, sandbox);
  const api = sandbox.renderer;
  return { api, outputs, itemCalls, draw(finish, face = 'front', guides = false) {
    state.finish = finish; const context = canvasRecorder(); api.productBase(context, face, guides); return context;
  } };
}

const dashedStrokes = (context) => context.calls.filter((call) => call.op === 'stroke' && call.paint.lineDash.some((value) => value > 0));
function rgb(color) {
  const hex = color.match(/^#([0-9a-f]{6})$/i);
  if (hex) return [0, 2, 4].map((index) => parseInt(hex[1].slice(index, index + 2), 16));
  const rgba = color.match(/^rgba?\(\s*([\d.]+),\s*([\d.]+),\s*([\d.]+)/i);
  assert.ok(rgba, `Unrecognized recorded paint ${color}`); return rgba.slice(1).map(Number);
}
function hingePaint(context) {
  const smallSideFill = context.calls.find((call) => call.op === 'fill' && call.path.some((segment) => segment.op === 'roundRect' && segment.args[2] < 100 && segment.args[3] < 100 && (segment.args[0] < 42 || segment.args[0] > 816)));
  assert.ok(smallSideFill, 'Expected a painted side hinge');
  assert.ok(smallSideFill.paint.fillStyle.stops?.length > 1, 'Hinge requires metallic shading');
  return smallSideFill;
}

for (const face of ['front', 'back']) {
  for (const withGuides of [false, true]) {
    await check(`silver ${face} paints through the dedicated renderer with balanced context (guides ${withGuides})`, () => {
      const fixture = renderer(); const context = fixture.draw('silver', face, withGuides);
      assert.equal(fixture.api.silverCalls, 1);
      assert.equal(context.depth, 0); assert.equal(context.shadowBlur, 0); assert.equal(context.globalAlpha, 1);
      assert.deepEqual(context.getLineDash(), []);
      assert.equal(context.calls.filter((call) => call.op === 'clearRect').length, 1);
      assert.ok(context.calls.some((call) => call.op === 'fillRect'));
      assert.equal(dashedStrokes(context).length, withGuides ? 1 : 0);
    });
  }
}

await check('silver chrome hinge uses a neutral palette distinct from the existing warm gold hinge', () => {
  const fixture = renderer(); const silver = hingePaint(fixture.draw('silver')); const gold = hingePaint(fixture.draw('classic'));
  const silverChroma = silver.paint.fillStyle.stops.map(({ color }) => { const channels = rgb(color); return Math.max(...channels) - Math.min(...channels); });
  const goldChroma = gold.paint.fillStyle.stops.map(({ color }) => { const channels = rgb(color); return Math.max(...channels) - Math.min(...channels); });
  assert.ok(Math.max(...silverChroma) < 35, 'Chrome hinge acquired a saturated color cast');
  assert.ok(Math.max(...goldChroma) > 60, 'Gold hinge lost its warm metal tone');
  assert.notDeepEqual(silver.paint.fillStyle.stops, gold.paint.fillStyle.stops);
});

await check('front and back silver views place the hinge on opposite product edges', () => {
  const fixture = renderer();
  const front = hingePaint(fixture.draw('silver', 'front')).path.find((segment) => segment.op === 'roundRect').args;
  const back = hingePaint(fixture.draw('silver', 'back')).path.find((segment) => segment.op === 'roundRect').args;
  assert.ok(front[0] < 42); assert.ok(back[0] > 816);
  assert.equal(front[1], back[1]); assert.equal(front[2], back[2]); assert.equal(front[3], back[3]);
});

await check('fine brushed lines are deterministic between repeated renders and both faces', () => {
  const fixture = renderer(); const first = fixture.draw('silver'); const second = fixture.draw('silver');
  assert.deepEqual(first.calls, second.calls);
  const grain = (context) => context.calls.filter((call) => call.op === 'stroke' && call.paint.lineWidth < 1 && call.path.some((segment) => segment.op === 'lineTo'));
  assert.ok(grain(first).length > 100, 'Silver has no fine brushed surface strokes');
  assert.deepEqual(grain(first), grain(fixture.draw('silver', 'back')));
});

await check('gold, copper and unknown fallback retain their own renderer and balanced state', () => {
  const fixture = renderer();
  for (const finish of ['classic', 'copper', 'unknown']) {
    for (const face of ['front', 'back']) {
      for (const guides of [false, true]) {
        const beforeCopper = fixture.api.copperCalls;
        const context = fixture.draw(finish, face, guides);
        assert.equal(fixture.api.silverCalls, 0); assert.equal(context.depth, 0); assert.deepEqual(context.getLineDash(), []);
        assert.equal(fixture.api.copperCalls - beforeCopper, finish === 'copper' ? 1 : 0);
        assert.equal(context.calls.filter((call) => call.op === 'clearRect').length, 1);
        assert.ok(context.calls.some((call) => call.op === 'fill'));
        assert.equal(dashedStrokes(context).length, guides ? 1 : 0);
      }
    }
  }
});

await check('silver guide stroke matches the shared engraving region without changing product paints', () => {
  const fixture = renderer(); const plain = fixture.draw('silver', 'front', false); const guided = fixture.draw('silver', 'front', true);
  const guide = dashedStrokes(guided)[0]; const rect = guide.path.find((segment) => segment.op === 'roundRect').args;
  assert.deepEqual(rect.slice(0, 4), [fixture.api.SAFE.x, fixture.api.SAFE.y, fixture.api.SAFE.w, fixture.api.SAFE.h]);
  const paintOps = (context) => context.calls.filter((call) => ['fill', 'fillRect', 'stroke', 'strokeRect'].includes(call.op) && !call.paint.lineDash.some((value) => value > 0));
  assert.deepEqual(paintOps(plain), paintOps(guided));
});

await check('both actual PNG export paths omit engraving guides and selection handles', async () => {
  const fixture = renderer(); fixture.api.state.finish = 'silver';
  const front = await fixture.api.exportFace('front'); const back = fixture.api.renderFaceDataUrl('back');
  assert.equal(front.blob.type, 'image/png'); assert.ok(back.startsWith('data:image/png;'));
  assert.equal(fixture.outputs.length, 2); assert.equal(fixture.itemCalls.length, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(fixture.itemCalls)), [{ face: 'front', selected: null }, { face: 'back', selected: null }]);
  for (const context of fixture.outputs) { assert.equal(dashedStrokes(context).length, 0); assert.equal(context.depth, 0); }
});

for (const face of ['front', 'back']) {
  for (const withGuides of [false, true]) {
    await check(`copper ${face} uses its own renderer with balanced context (guides ${withGuides})`, () => {
      const fixture = renderer(); const context = fixture.draw('copper', face, withGuides);
      assert.equal(fixture.api.copperCalls, 1); assert.equal(fixture.api.silverCalls, 0);
      assert.equal(context.depth, 0); assert.equal(context.shadowBlur, 0); assert.equal(context.globalAlpha, 1);
      assert.deepEqual(context.getLineDash(), []);
      assert.equal(context.calls.filter((call) => call.op === 'clearRect').length, 1);
      assert.ok(context.calls.some((call) => call.op === 'fillRect'));
      assert.equal(dashedStrokes(context).length, withGuides ? 1 : 0);
    });
  }
}

await check('copper has warm reddish metal paints distinct from gold and silver without changing their output', () => {
  const fixture = renderer(); const copper = fixture.draw('copper'); const silver = fixture.draw('silver'); const gold = fixture.draw('classic');
  const colors = (context) => context.calls.flatMap((call) => [call.paint?.fillStyle, call.paint?.strokeStyle].filter((paint) => paint && typeof paint === 'object').flatMap((gradient) => gradient.stops || []).map(({ color }) => rgb(color)));
  const copperColors = colors(copper);
  assert.ok(copperColors.some(([red, green, blue]) => red - green > 30 && red - blue > 50), 'Expected saturated warm copper highlights/shadows');
  const warmHinge = hingePaint(copper).paint.fillStyle.stops.map(({ color }) => rgb(color));
  assert.ok(warmHinge.some(([red, green, blue]) => red > green && green > blue && red - blue > 50), 'Expected copper hinge metal');
  assert.notDeepEqual(copper.calls, gold.calls); assert.notDeepEqual(copper.calls, silver.calls);
  assert.deepEqual(fixture.draw('classic').calls, gold.calls); assert.deepEqual(fixture.draw('silver').calls, silver.calls);
});

await check('copper front/back hardware placement is mirrored and every render is deterministic', () => {
  const fixture = renderer(); const front = fixture.draw('copper', 'front'); const back = fixture.draw('copper', 'back');
  const frontHinge = hingePaint(front).path.find((segment) => segment.op === 'roundRect').args;
  const backHinge = hingePaint(back).path.find((segment) => segment.op === 'roundRect').args;
  assert.ok(frontHinge[0] < 42); assert.ok(backHinge[0] > 816);
  assert.deepEqual(front.calls, fixture.draw('copper', 'front').calls); assert.deepEqual(back.calls, fixture.draw('copper', 'back').calls);
});

await check('copper shared engraving guides are absent from actual PNG exports', async () => {
  const fixture = renderer(); const guided = fixture.draw('copper', 'front', true);
  const guide = dashedStrokes(guided)[0]; const rect = guide.path.find((segment) => segment.op === 'roundRect').args;
  assert.deepEqual(rect.slice(0, 4), [fixture.api.SAFE.x, fixture.api.SAFE.y, fixture.api.SAFE.w, fixture.api.SAFE.h]);
  fixture.api.state.finish = 'copper';
  const front = await fixture.api.exportFace('front'); const back = fixture.api.renderFaceDataUrl('back');
  assert.equal(front.blob.type, 'image/png'); assert.ok(back.startsWith('data:image/png;'));
  assert.equal(fixture.outputs.length, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(fixture.itemCalls)), [{ face: 'front', selected: null }, { face: 'back', selected: null }]);
  for (const context of fixture.outputs) { assert.equal(dashedStrokes(context).length, 0); assert.equal(context.depth, 0); }
});

process.stdout.write(`Checked ${passed} material renderer contracts using actual product drawing functions.\n`);
