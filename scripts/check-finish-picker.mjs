// Fresh-page finish selection checks using actual app handlers and initial HTML.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../app.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
function actualFunction(name) {
  const match = new RegExp(`(?:async )?function ${name}\\(`).exec(source);
  assert.ok(match, `Missing actual function ${name}`);
  const firstLine = source.slice(match.index, source.indexOf('\n', match.index));
  if (firstLine.trimEnd().endsWith('}')) return firstLine;
  const end = source.indexOf('\n  }', match.index);
  assert.ok(end > match.index, `Cannot extract actual function ${name}`);
  return source.slice(match.index, end + 4);
}

function attributes(text) {
  return Object.fromEntries([...text.matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map((match) => [match[1], match[2] || '']));
}

function initialButtons() {
  const ancestors = []; const buttons = [];
  const voidTags = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
  for (const match of html.matchAll(/<(\/?)([a-z][a-z0-9]*)\b([^>]*)>/gi)) {
    const closing = Boolean(match[1]); const tag = match[2].toLowerCase(); const attrs = attributes(match[3]);
    if (closing) { const index = ancestors.map((entry) => entry.tag).lastIndexOf(tag); if (index >= 0) ancestors.length = index; continue; }
    if (tag === 'button' && Object.hasOwn(attrs, 'data-finish')) buttons.push({ attrs, ancestors: structuredClone(ancestors), body: html.slice(match.index + match[0].length).split('</button>')[0] });
    if (!voidTags.has(tag) && !match[3].endsWith('/')) ancestors.push({ tag, attrs });
  }
  return buttons;
}

function control(attrs) {
  const listeners = new Map(); const classes = new Set((attrs.class || '').split(/\s+/).filter(Boolean));
  return {
    attrs: { ...attrs }, dataset: { finish: attrs['data-finish'] }, style: {},
    classList: { toggle: (key, enabled) => { if (enabled) classes.add(key); else classes.delete(key); }, contains: (key) => classes.has(key) },
    addEventListener: (event, callback) => { const handlers = listeners.get(event) || []; handlers.push(callback); listeners.set(event, handlers); },
    setAttribute(key, value) { this.attrs[key] = String(value); }, getAttribute(key) { return this.attrs[key] ?? null; },
    click() { for (const callback of listeners.get('click') || []) callback({ currentTarget: this, target: this }); },
    listeners,
  };
}

function editor() {
  const buttons = initialButtons().map(({ attrs }) => control(attrs)); const globals = new Map();
  const swatches = [control({}), control({}), control({})];
  const effects = { draws: 0, renders: 0, saves: 0, stops: 0 };
  const document = {
    querySelector(selector) { if (!globals.has(selector)) globals.set(selector, control({})); return globals.get(selector); },
    querySelectorAll(selector) { return selector === '[data-finish]' ? buttons : selector === '.mini-lighter, .summary-swatch' ? swatches : []; },
  };
  const preamble = source.slice(source.indexOf('  const W ='), source.indexOf('  const canvas ='));
  const names = ['clone', 'normalizeFinish', 'pushHistory', 'restoreSnapshot', 'undo', 'redo', 'activeItems', 'selectedItem', 'escapeHtml', 'renderDesignPanel', 'renderAll', 'setFinish'];
  const sandbox = { document, effects, console };
  const stubs = `function draw() { effects.draws++; } function renderPanel() { effects.renders++; } function saveDraft() { effects.saves++; } function updateHistoryButtons() {} function updateImageCount() {} function stopPointerAction() { effects.stops++; } function addOptionsMarkup() { return '<button>+</button>'; } function bindAddOptions() {} `;
  const bindLine = source.split(/\r?\n/).find((line) => line.includes("querySelectorAll('[data-finish]')") && line.includes('addEventListener'));
  assert.ok(bindLine, 'Missing initial finish button click binding');
  const context = vm.createContext(sandbox);
  vm.runInContext(`${preamble}\n${names.map(actualFunction).join('\n')}\n${stubs}\n${bindLine}\nglobalThis.editor = { state, FINISHES, ${names.join(',')} };`, context);
  return { ...sandbox.editor, buttons, swatches, effects,
    async initialize(saved) {
      sandbox.readDraft = async () => structuredClone(saved);
      const initialization = source.slice(source.lastIndexOf('  (async () => {'), source.lastIndexOf('\n})();')).trim();
      assert.ok(initialization.startsWith('(async'), 'Missing actual draft initialization');
      vm.runInContext(`globalThis.initialization = ${initialization}`, context);
      await sandbox.initialization;
    },
    button: (key) => { const button = buttons.find((option) => option.dataset.finish === key); assert.ok(button, `Missing finish button ${key}`); return button; }
  };
}

let passed = 0;
function check(name, callback) { callback(); passed += 1; process.stdout.write(`PASS ${name}\n`); }

// Checks follow the completed stage finish picker implementation.
check('initial HTML exposes all three labeled finish choices outside the editor panel', () => {
  const fixture = editor(); const entries = initialButtons();
  assert.equal(entries.length, 3);
  assert.deepEqual(entries.map((entry) => entry.attrs['data-finish']).sort(), Object.keys(fixture.FINISHES).sort());
  for (const entry of entries) {
    assert.equal(entry.attrs.type, 'button');
    assert.ok(entry.body.replace(/<[^>]*>/g, '').trim().length, 'Finish choice has no visible text');
    assert.ok(entry.ancestors.some((ancestor) => (ancestor.attrs.class || '').split(/\s+/).includes('stage-panel')));
    assert.ok(entry.ancestors.every((ancestor) => ancestor.attrs.id !== 'editorBody'));
    assert.ok([...entry.ancestors.map((ancestor) => ancestor.attrs), entry.attrs].every((attrs) => !Object.hasOwn(attrs, 'hidden') && attrs['aria-hidden'] !== 'true' && !/display\s*:\s*none/i.test(attrs.style || '')));
  }
  assert.equal(fixture.button('classic').getAttribute('aria-pressed'), 'true');
  assert.equal(fixture.buttons.filter((button) => button.getAttribute('aria-pressed') === 'true').length, 1);
});

check('finish buttons work on a completely empty design and add no image or text layers', () => {
  const fixture = editor();
  for (const finish of ['silver', 'copper', 'classic']) {
    fixture.button(finish).click(); assert.equal(fixture.state.finish, finish);
    assert.equal(fixture.state.faces.front.length, 0); assert.equal(fixture.state.faces.back.length, 0);
    assert.equal(fixture.button(finish).getAttribute('aria-pressed'), 'true');
    assert.equal(fixture.button(finish).classList.contains('is-current'), true);
    assert.equal(fixture.buttons.filter((button) => button.getAttribute('aria-pressed') === 'true').length, 1);
  }
  assert.equal(fixture.state.undo.length, 3); assert.equal(fixture.effects.saves, 3);
  assert.equal(fixture.effects.stops, 3);
});

check('switching color preserves selected text, editor tab, active face, and both designs', () => {
  const fixture = editor();
  fixture.state.faces.front.push({ id: 'front-text', type: 'text', text: 'Front', x: 50, y: 50 });
  fixture.state.faces.back.push({ id: 'back-text', type: 'text', text: 'Back', x: 40, y: 65 });
  fixture.state.face = 'back'; fixture.state.tab = 'text'; fixture.state.selectedId = 'back-text';
  const original = JSON.stringify(fixture.state.faces);
  fixture.button('silver').click();
  assert.equal(fixture.state.finish, 'silver'); assert.equal(fixture.state.face, 'back');
  assert.equal(fixture.state.tab, 'text'); assert.equal(fixture.state.selectedId, 'back-text');
  assert.equal(JSON.stringify(fixture.state.faces), original);
});

check('invalid and already-selected finish values create no history, save, redraw, or pointer cleanup', () => {
  const fixture = editor();
  for (const value of ['classic', 'missing', '__proto__', 'toString', '', null, undefined]) fixture.setFinish(value);
  assert.equal(fixture.state.finish, 'classic'); assert.equal(fixture.state.undo.length, 0);
  assert.equal(fixture.effects.saves, 0); assert.equal(fixture.effects.draws, 0); assert.equal(fixture.effects.stops, 0);
  fixture.button('silver').click();
  const snapshot = JSON.stringify(fixture.effects); const historyLength = fixture.state.undo.length;
  fixture.button('silver').click();
  assert.equal(fixture.state.undo.length, historyLength); assert.equal(JSON.stringify(fixture.effects), snapshot);
});

check('undo and redo restore product finish and synchronize ARIA/current indicators', () => {
  const fixture = editor(); fixture.button('silver').click(); fixture.button('copper').click();
  fixture.undo(); assert.equal(fixture.state.finish, 'silver'); assert.equal(fixture.button('silver').getAttribute('aria-pressed'), 'true');
  fixture.undo(); assert.equal(fixture.state.finish, 'classic'); assert.equal(fixture.button('classic').getAttribute('aria-pressed'), 'true');
  fixture.redo(); assert.equal(fixture.state.finish, 'silver'); assert.equal(fixture.button('silver').classList.contains('is-current'), true);
  fixture.redo(); assert.equal(fixture.state.finish, 'copper'); assert.equal(fixture.button('copper').getAttribute('aria-pressed'), 'true');
  assert.equal(fixture.state.faces.front.length + fixture.state.faces.back.length, 0);
});

check('empty design panel does not own or remove the persistent stage finish controls', () => {
  const fixture = editor(); const body = { innerHTML: '' };
  fixture.renderDesignPanel(body);
  assert.ok(body.innerHTML.includes('Chưa có thành phần nào'));
  assert.equal(body.innerHTML.includes('data-finish='), false);
  fixture.button('silver').click(); assert.equal(fixture.state.finish, 'silver');
  fixture.state.tab = 'upload'; fixture.renderAll(); fixture.button('copper').click();
  assert.equal(fixture.state.finish, 'copper'); assert.equal(fixture.state.tab, 'upload');
});

check('repeated panel updates keep exactly one click listener per finish control', () => {
  const fixture = editor();
  for (let count = 0; count < 5; count += 1) fixture.renderAll();
  for (const button of fixture.buttons) assert.equal(button.listeners.get('click').length, 1);
  fixture.button('silver').click(); assert.equal(fixture.state.undo.length, 1); assert.equal(fixture.effects.saves, 1);
});

check('silver and copper finish selections update both face thumbnails and summary swatch', () => {
  const fixture = editor();
  fixture.button('silver').click();
  for (const swatch of fixture.swatches) { assert.equal(swatch.classList.contains('is-silver'), true); assert.equal(swatch.classList.contains('is-copper'), false); }
  fixture.button('copper').click();
  for (const swatch of fixture.swatches) { assert.equal(swatch.classList.contains('is-silver'), false); assert.equal(swatch.classList.contains('is-copper'), true); }
  fixture.button('classic').click();
  for (const swatch of fixture.swatches) { assert.equal(swatch.classList.contains('is-silver'), false); assert.equal(swatch.classList.contains('is-copper'), false); }
});

check('current finishes remain available while retired black and navy values migrate predictably', () => {
  const fixture = editor();
  for (const finish of ['classic', 'silver', 'copper']) assert.equal(fixture.normalizeFinish(finish), finish);
  assert.equal(fixture.normalizeFinish('black'), 'copper'); assert.equal(fixture.normalizeFinish('navy'), 'classic');
  for (const finish of ['unknown', '__proto__', 'toString', '', undefined, null]) assert.equal(fixture.normalizeFinish(finish), 'classic');
  assert.equal(fixture.buttons.some((button) => button.dataset.finish === 'black'), false);
  assert.equal(fixture.FINISHES.black, undefined);
  assert.ok(initialButtons().find((entry) => entry.attrs['data-finish'] === 'copper').body.includes('Đồng đỏ'));
});

check('restoring old black snapshots selects copper without losing either face artwork', () => {
  const fixture = editor();
  const faces = { front: [{ id: 'first', type: 'text', text: 'Front' }], back: [{ id: 'second', type: 'text', text: 'Back' }] };
  fixture.restoreSnapshot(JSON.stringify({ faces, finish: 'black' }));
  assert.equal(fixture.state.finish, 'copper'); assert.equal(fixture.button('copper').getAttribute('aria-pressed'), 'true');
  assert.equal(JSON.stringify(fixture.state.faces), JSON.stringify(faces));
  assert.equal(fixture.state.selectedId, 'first');
  fixture.restoreSnapshot(JSON.stringify({ faces, finish: 'navy' })); assert.equal(fixture.state.finish, 'classic');
  fixture.restoreSnapshot(JSON.stringify({ faces, finish: 'unknown' })); assert.equal(fixture.state.finish, 'classic');
});

for (const [savedFinish, expected] of [['black', 'copper'], ['navy', 'classic'], ['unknown', 'classic'], ['silver', 'silver'], ['copper', 'copper']]) {
  const fixture = editor();
  const faces = { front: [{ id: 'saved-text', type: 'text', text: 'Saved design' }], back: [] };
  await fixture.initialize({ faces, finish: savedFinish });
  check(`real startup restores ${savedFinish} draft as ${expected} with artwork intact`, () => {
    assert.equal(fixture.state.finish, expected); assert.equal(fixture.button(expected).getAttribute('aria-pressed'), 'true');
    assert.equal(JSON.stringify(fixture.state.faces), JSON.stringify(faces));
    assert.equal(fixture.state.selectedId, 'saved-text');
  });
}

process.stdout.write(`Checked ${passed} finish picker interactions using actual app functions and initial HTML.\n`);
