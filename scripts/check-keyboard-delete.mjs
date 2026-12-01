// Keyboard deletion checks against the actual editor handler; no browser/network.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../app.js', import.meta.url), 'utf8');
const plain = (value) => JSON.parse(JSON.stringify(value));
function actualFunction(name) {
  const match = new RegExp(`(?:async )?function ${name}\\(`).exec(source); assert.ok(match, `Missing actual helper ${name}`);
  const line = source.slice(match.index, source.indexOf('\n', match.index));
  if (line.trimEnd().endsWith('}')) return line;
  const end = source.indexOf('\n  }', match.index); assert.ok(end > match.index, `Cannot extract ${name}`);
  return source.slice(match.index, end + 4);
}

class Element {
  constructor(tagName = 'div', attributes = {}, parent = null) {
    this.nodeType = 1; this.tagName = tagName.toUpperCase(); this.attributes = attributes; this.parentElement = parent;
    this.hidden = false; this.open = false; this.style = {}; this.isContentEditable = false;
  }
  getAttribute(name) { return Object.hasOwn(this.attributes, name) ? this.attributes[name] : null; }
  hasAttribute(name) { return Object.hasOwn(this.attributes, name); }
  matches(selector) {
    return selector.split(',').some((part) => {
      const value = part.trim();
      if (/^[a-z]+$/i.test(value)) return this.tagName.toLowerCase() === value.toLowerCase();
      if (value === '[role="textbox"]' || value === "[role='textbox']" || value === '[role=textbox]') return this.attributes.role === 'textbox';
      if (value.includes('contenteditable')) return this.hasAttribute('contenteditable') && this.attributes.contenteditable !== 'false';
      return false;
    });
  }
  closest(selector) { for (let element = this; element; element = element.parentElement) if (element.matches(selector)) return element; return null; }
}

function editor() {
  const body = new Element('body'); const modals = []; const dialogs = []; const captures = new Set();
  const document = { activeElement: body, body,
    querySelectorAll(selector) {
      const result = []; if (selector.includes('.modal-backdrop')) result.push(...modals.filter((node) => !selector.includes(':not([hidden])') || !node.hidden));
      if (selector.includes('dialog')) result.push(...dialogs.filter((node) => !selector.includes('[open]') || node.open));
      return result;
    },
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; },
  };
  const canvas = new Element('canvas'); canvas.style = {};
  canvas.hasPointerCapture = (id) => captures.has(id); canvas.releasePointerCapture = (id) => captures.delete(id);
  const effects = { renders: 0, panels: 0, saves: 0 };
  const names = ['clone', 'activeItems', 'selectedItem', 'normalizeFinish', 'pushHistory', 'restoreSnapshot', 'undo', 'redo', 'deleteItem', 'stopPointerAction', 'isEditingTarget', 'handleEditorKeyDown'];
  const preamble = source.slice(source.indexOf('  const W ='), source.indexOf('  const canvas ='));
  const sandbox = { document, canvas, effects, console, Element,
    getComputedStyle: (element) => ({ display: element.style.display || 'block', visibility: element.style.visibility || 'visible' }),
  };
  const stubs = 'function renderAll(){effects.renders++;} function renderPanel(){effects.panels++;} function saveDraft(){effects.saves++;} function updateHistoryButtons(){}';
  vm.runInNewContext(`${preamble}\n${names.map(actualFunction).join('\n')}\n${stubs}\nglobalThis.api={state,${names.join(',')}};`, sandbox);
  const api = { ...sandbox.api, document, canvas, effects, modals, dialogs, captures };
  api.add = (id, type = 'text', face = api.state.face) => { const item = { id, type, x: 50, y: 50, angle: 35, ...(type === 'text' ? { text: id } : { src: 'data:image/png;base64,YXJ0' }) }; api.state.faces[face].push(item); api.state.selectedId = id; return item; };
  api.event = (detail = {}) => { const target = detail.target || body; return { key: 'Delete', target, defaultPrevented: false, repeat: false, isComposing: false, preventDefault() { this.defaultPrevented = true; }, composedPath: () => [target, body, document], ...detail }; };
  api.key = (detail = {}) => { const event = api.event(detail); api.handleEditorKeyDown(event); return event; };
  return api;
}

let passed = 0;
function check(name, callback) { callback(); passed += 1; process.stdout.write(`PASS ${name}\n`); }

for (const type of ['image', 'text']) check(`Delete removes only the selected ${type}, saves and supports undo/redo`, () => {
  const api = editor(); api.add('keep', type === 'image' ? 'text' : 'image'); api.add('remove', type); api.add('other-face', 'text', 'back'); api.state.selectedId = 'remove';
  const original = plain(api.state.faces), event = api.key({ target: api.canvas });
  assert.equal(event.defaultPrevented, true); assert.deepEqual(plain(api.state.faces.front.map((item) => item.id)), ['keep']);
  assert.deepEqual(plain(api.state.faces.back), original.back); assert.equal(api.state.selectedId, 'keep');
  assert.equal(api.state.undo.length, 1); assert.equal(api.effects.saves, 1);
  api.undo(); assert.deepEqual(plain(api.state.faces), original); api.redo(); assert.deepEqual(plain(api.state.faces.front.map((item) => item.id)), ['keep']);
});

check('one initial keydown cannot delete neighboring layers through key repeat', () => {
  const api = editor(); api.add('first'); api.add('second'); api.add('third');
  api.key(); for (let count = 0; count < 5; count++) api.key({ repeat: true });
  assert.deepEqual(plain(api.state.faces.front.map((item) => item.id)), ['first', 'second']); assert.equal(api.state.undo.length, 1); assert.equal(api.effects.saves, 1);
});

check('no selection, stale IDs and a selected ID from another face do nothing', () => {
  for (const id of [null, 'unknown', 'back-item']) {
    const api = editor(); api.add('front-item'); api.add('back-item', 'image', 'back'); api.state.selectedId = id; const before = plain(api.state.faces);
    const event = api.key(); assert.equal(event.defaultPrevented, false); assert.deepEqual(plain(api.state.faces), before); assert.equal(api.state.undo.length, 0); assert.equal(api.effects.saves, 0);
  }
});

check('Delete operates on the active back face without changing front-face items', () => {
  const api = editor(); api.add('front-item'); api.state.face = 'back'; api.add('back-keep'); api.add('back-remove', 'image');
  api.key(); assert.deepEqual(plain(api.state.faces.back.map((item) => item.id)), ['back-keep']); assert.deepEqual(plain(api.state.faces.front.map((item) => item.id)), ['front-item']);
});

check('modifiers, composition, prevented events and other keys preserve the selection', () => {
  for (const detail of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { shiftKey: true }, { isComposing: true }, { defaultPrevented: true }, { key: 'Backspace' }, { key: 'Enter' }, { key: 'delete' }]) {
    const api = editor(); api.add('selected'); api.key(detail); assert.equal(api.state.faces.front.length, 1, JSON.stringify(detail)); assert.equal(api.state.undo.length, 0); assert.equal(api.effects.saves, 0);
  }
});

check('native editing controls protect both direct targets and child targets', () => {
  for (const tag of ['input', 'textarea', 'select']) for (const child of [false, true]) {
    const api = editor(); api.add('selected'); const parent = new Element(tag), target = child ? new Element('span', {}, parent) : parent;
    api.key({ target }); assert.equal(api.state.faces.front.length, 1, `${tag} child=${child}`); assert.equal(api.state.undo.length, 0);
  }
});

check('contenteditable and ARIA textbox ancestors preserve design components', () => {
  for (const attributes of [{ contenteditable: '' }, { contenteditable: 'true' }, { contenteditable: 'plaintext-only' }, { role: 'textbox' }]) {
    const api = editor(); api.add('selected'); const parent = new Element('div', attributes), target = new Element('span', {}, parent);
    if (attributes.contenteditable !== undefined) { parent.isContentEditable = true; target.isContentEditable = true; }
    api.key({ target }); assert.equal(api.state.faces.front.length, 1, JSON.stringify(attributes)); assert.equal(api.state.undo.length, 0);
  }
});

check('editable elements in a composed event path and activeElement also block deletion', () => {
  for (const scenario of ['path', 'active']) {
    const api = editor(); api.add('selected'); const input = new Element('input');
    if (scenario === 'active') api.document.activeElement = input;
    api.key(scenario === 'path' ? { composedPath: () => [api.canvas, input, api.document.body, api.document] } : {});
    assert.equal(api.state.faces.front.length, 1, scenario); assert.equal(api.state.undo.length, 0);
  }
});

check('visible custom modals and open native dialogs block background deletion', () => {
  for (const kind of ['custom', 'dialog']) {
    const api = editor(); api.add('selected'); const modal = new Element(kind === 'dialog' ? 'dialog' : 'div'); modal.open = kind === 'dialog';
    (kind === 'dialog' ? api.dialogs : api.modals).push(modal); const event = api.key();
    assert.equal(api.state.faces.front.length, 1, kind); assert.equal(api.state.undo.length, 0); assert.equal(event.defaultPrevented, false);
  }
});

check('hidden custom modals and closed native dialogs allow normal deletion', () => {
  const api = editor(); api.add('selected'); const modal = new Element(); modal.hidden = true; api.modals.push(modal); api.dialogs.push(new Element('dialog'));
  api.key(); assert.equal(api.state.faces.front.length, 0); assert.equal(api.state.undo.length, 1);
});

check('Delete cleans up an active pointer capture before removing its component', () => {
  for (const mode of ['move', 'resize', 'rotate']) {
    const api = editor(); api.add('selected', 'image'); api.state.dragging = { mode, id: 'selected', face: 'front', pointerId: 9, changed: false }; api.captures.add(9);
    api.key({ target: api.canvas }); assert.equal(api.state.dragging, null); assert.equal(api.captures.size, 0); assert.equal(api.state.faces.front.length, 0); assert.equal(api.state.undo.length, 1); assert.equal(api.effects.saves, 1);
    api.undo(); assert.equal(api.state.faces.front[0].id, 'selected');
  }
});

check('Escape still closes custom modals while editing without deleting components', () => {
  const api = editor(); api.add('selected'); const open = new Element(); const hidden = new Element(); hidden.hidden = true; api.modals.push(open, hidden);
  api.key({ key: 'Escape', target: new Element('input') }); assert.equal(open.hidden, true); assert.equal(hidden.hidden, true); assert.equal(api.state.faces.front.length, 1); assert.equal(api.state.undo.length, 0);
});

process.stdout.write(`Checked ${passed} keyboard Delete contracts using actual editor helpers; no network or emails.\n`);
