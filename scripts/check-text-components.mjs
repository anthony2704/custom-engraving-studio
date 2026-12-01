// Exercise actual editor handlers with a minimal local DOM; no browser/network.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../app.js', import.meta.url), 'utf8');
const decode = (value) => String(value).replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" }[entity]));

class Element {
  constructor(tag = 'div', attributes = {}) {
    this.tagName = tag.toUpperCase(); this.attributes = { ...attributes }; this.dataset = {}; this.listeners = new Map();
    this.value = attributes.value || ''; this.disabled = Object.hasOwn(attributes, 'disabled'); this.textContent = ''; this.style = {};
    this.children = []; this.renders = 0; this.focused = false;
    for (const [key, value] of Object.entries(attributes)) {
      if (key.startsWith('data-')) this.dataset[key.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = value;
    }
    const classes = new Set((attributes.class || '').split(/\s+/).filter(Boolean));
    this.classList = { toggle: (name, enabled) => { const add = enabled ?? !classes.has(name); if (add) classes.add(name); else classes.delete(name); return add; }, add: (...names) => names.forEach((name) => classes.add(name)), remove: (...names) => names.forEach((name) => classes.delete(name)), contains: (name) => classes.has(name) };
  }
  set innerHTML(value) {
    this._html = String(value); this.children = []; this.renders += 1;
    for (const match of this._html.matchAll(/<([a-z][a-z0-9]*)\b([^>]*)>/gi)) {
      const attributes = {};
      for (const attribute of match[2].matchAll(/([\w-]+)(?:="([^"]*)")?/g)) attributes[attribute[1]] = decode(attribute[2] || '');
      const element = new Element(match[1], attributes);
      const after = this._html.slice(match.index + match[0].length);
      element.textContent = decode(after.split('<')[0]);
      if (element.tagName === 'TEXTAREA') element.value = decode(after.split('</textarea>')[0]);
      if (element.tagName === 'SELECT') {
        element.innerHTML = after.split('</select>')[0];
        element.value = element.children.find((child) => Object.hasOwn(child.attributes, 'selected'))?.value || element.children[0]?.value || '';
      }
      this.children.push(element);
    }
  }
  get innerHTML() { return this._html || ''; }
  all() { return this.children.flatMap((child) => [child, ...child.all()]); }
  matches(selector) {
    if (selector.startsWith('#')) return this.attributes.id === selector.slice(1);
    const attribute = selector.match(/^\[([\w-]+)(?:=["']?([^"'\]]*)["']?)?\]$/);
    if (attribute) return Object.hasOwn(this.attributes, attribute[1]) && (attribute[2] === undefined || this.attributes[attribute[1]] === attribute[2]);
    if (selector.startsWith('.')) return this.classList.contains(selector.slice(1));
    return this.tagName.toLowerCase() === selector.toLowerCase();
  }
  querySelector(selector) { return this.all().find((element) => element.matches(selector)) || null; }
  querySelectorAll(selector) { return this.all().filter((element) => element.matches(selector)); }
  addEventListener(type, handler) { const handlers = this.listeners.get(type) || []; handlers.push(handler); this.listeners.set(type, handlers); }
  fire(type, detail = {}) { for (const handler of this.listeners.get(type) || []) handler({ target: this, currentTarget: this, preventDefault() {}, stopPropagation() {}, ...detail }); }
  setAttribute(key, value) { this.attributes[key] = String(value); }
  getAttribute(key) { return this.attributes[key] ?? null; }
  focus() { this.focused = true; }
  click() { this.fire('click'); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
}

function actualFunction(name) {
  const expression = new RegExp(`(?:async )?function ${name}\\(`);
  const match = expression.exec(source);
  assert.ok(match, `Missing actual function ${name}`);
  const firstLineEnd = source.indexOf('\n', match.index);
  const firstLine = source.slice(match.index, firstLineEnd);
  if (firstLine.trimEnd().endsWith('}')) return firstLine;
  const end = source.indexOf('\n  }', match.index);
  assert.ok(end > match.index, `Cannot extract actual function ${name}`);
  return source.slice(match.index, end + 4);
}

function createEditor() {
  const body = new Element(); const globals = new Map();
  const document = {
    querySelector(selector) {
      if (selector === '#editorBody') return body;
      const local = body.querySelector(selector); if (local) return local;
      if (!globals.has(selector)) globals.set(selector, new Element());
      return globals.get(selector);
    },
    createElement: (tag) => new Element(tag),
  };
  const preamble = source.slice(source.indexOf('  const W ='), source.indexOf('  const canvas ='));
  const names = ['clone', 'pushHistory', 'normalizeFinish', 'normalizeRotation', 'rotationRadians', 'setItemRotation', 'rotationControlsMarkup', 'bindRotationControls', 'syncRotationControls', 'restoreSnapshot', 'undo', 'redo', 'activeItems', 'makeId', 'selectedItem', 'deleteItem', 'escapeHtml', 'fontStack', 'addOptionsMarkup', 'bindAddOptions', 'renderTextPanel', 'startNewText', 'setFace', 'stopPointerAction', 'textMetrics', 'itemBounds', 'drawTextLine', 'drawItems'];
  const sandbox = { document, console, Math, Date, setTimeout, clearTimeout };
  const stubs = `function draw() {} function saveDraft() {} function updateHistoryButtons() {} function showToast() {} function renderAll() { if (state.tab === 'text') renderTextPanel(document.querySelector('#editorBody')); } function renderPanel() { renderAll(); }`;
  vm.runInNewContext(`${preamble}\n${names.map(actualFunction).join('\n')}\n${stubs}\nglobalThis.editor = {state, ${names.join(',')}};`, sandbox);
  return { ...sandbox.editor, body, document, control: (selector) => { const control = body.querySelector(selector); assert.ok(control, `Missing ${selector}`); return control; } };
}

let passed = 0;
function check(name, callback) { callback(); passed += 1; process.stdout.write(`PASS ${name}\n`); }

// Behavior checks are below. They invoke functions and handlers extracted above.
function typeText(editor, value) { const input = editor.control('#textInput'); input.value = value; input.fire('input'); }
function chooseText(editor, id) { const select = editor.control('#textLayerSelect'); select.value = id; select.fire('change'); }
function viaAddMenu(editor) {
  editor.state.tab = 'design'; editor.state.addMenuOpen = true;
  editor.body.innerHTML = editor.addOptionsMarkup(); editor.bindAddOptions(editor.body);
  editor.control('[data-add-option="text"]').click();
}
function twoTextEditor() {
  const editor = createEditor(); viaAddMenu(editor); typeText(editor, 'Dòng đầu');
  editor.control('#addTextLayer').click(); typeText(editor, 'Dòng thứ hai');
  return editor;
}

check('plus-menu Chữ creates a fresh text component even while another text is selected', () => {
  const editor = createEditor(); viaAddMenu(editor);
  assert.equal(editor.state.tab, 'text'); assert.equal(editor.state.addMenuOpen, false);
  assert.equal(editor.control('#textInput').focused, true);
  assert.equal(editor.state.faces.front.length, 0);
  typeText(editor, 'Dòng đầu'); const firstId = editor.state.selectedId;
  viaAddMenu(editor);
  assert.equal(editor.state.selectedId, null); assert.equal(editor.control('#textInput').value, '');
  typeText(editor, 'Dòng thứ hai');
  assert.equal(editor.state.faces.front.length, 2);
  assert.equal(editor.state.faces.front[0].text, 'Dòng đầu');
  assert.notEqual(editor.state.selectedId, firstId);
});

check('Thêm chữ button creates two independent centered components at different initial heights', () => {
  const editor = twoTextEditor(); const [first, second] = editor.state.faces.front;
  assert.equal(first.text, 'Dòng đầu'); assert.equal(second.text, 'Dòng thứ hai');
  assert.notEqual(first.id, second.id); assert.equal(first.x, 50); assert.equal(second.x, 50);
  assert.notEqual(first.y, second.y);
  assert.equal(editor.control('#textLayerSelect').value, second.id);
  assert.equal(editor.control('#textLayerSelect').querySelectorAll('option').length, 3);
});

check('typing refreshes text labels without replacing the textarea or losing focus', () => {
  const editor = createEditor(); editor.startNewText(); const input = editor.control('#textInput');
  const bodyRenders = editor.body.renders;
  typeText(editor, 'Một dòng'); typeText(editor, 'Một dòng mới');
  assert.equal(editor.control('#textInput'), input); assert.equal(editor.body.renders, bodyRenders);
  assert.equal(input.focused, true); assert.equal(editor.state.faces.front.length, 1);
  assert.match(editor.control('#textLayerSelect').querySelectorAll('option')[1].textContent, /Một dòng mới/);
});

check('font, size, color, style, spacing, and alignment edits affect only the selected text', () => {
  const editor = twoTextEditor(); const [first, second] = editor.state.faces.front;
  const originalFirst = JSON.stringify(first);
  editor.control('[data-font="Roboto"]').click();
  const size = editor.control('#textSize'); size.value = '70'; size.fire('input');
  const color = editor.control('#customTextColor'); color.value = '#4598de'; color.fire('input');
  editor.control('[data-format="bold"]').click(); editor.control('[data-format="italic"]').click();
  editor.control('[data-format="underline"]').click(); editor.control('[data-align="right"]').click();
  const spacing = editor.control('#textSpacing'); spacing.value = '7'; spacing.fire('input');
  assert.equal(JSON.stringify(first), originalFirst);
  assert.equal(second.font, 'Roboto'); assert.equal(second.size, 70); assert.equal(second.color, '#4598de');
  assert.equal(second.bold, true); assert.equal(second.italic, true); assert.equal(second.underline, true);
  assert.equal(second.align, 'right'); assert.equal(second.letterSpacing, 7);
  const editedSecond = JSON.stringify(second);
  chooseText(editor, first.id); typeText(editor, 'Đã sửa dòng đầu');
  assert.equal(first.text, 'Đã sửa dòng đầu'); assert.equal(JSON.stringify(second), editedSecond);
  assert.equal(editor.control('#textSize').value, '110');
});

check('dropdown switches between text components and supports a new empty draft', () => {
  const editor = twoTextEditor(); const [first, second] = editor.state.faces.front;
  chooseText(editor, first.id); assert.equal(editor.control('#textInput').value, first.text);
  chooseText(editor, second.id); assert.equal(editor.control('#textInput').value, second.text);
  chooseText(editor, ''); assert.equal(editor.state.selectedId, null); assert.equal(editor.control('#textInput').value, '');
  assert.equal(editor.control('#deleteTextLayer').disabled, true);
  assert.equal(editor.state.faces.front.length, 2);
});

check('each face has its own text components and picker choices', () => {
  const editor = twoTextEditor(); const front = JSON.stringify(editor.state.faces.front);
  editor.setFace('back'); assert.equal(editor.control('#textLayerSelect').querySelectorAll('option').length, 1);
  typeText(editor, 'Chữ mặt sau');
  assert.equal(editor.state.faces.back.length, 1); assert.equal(editor.state.faces.back[0].x, 50);
  assert.equal(editor.state.faces.back[0].y, 50); assert.equal(JSON.stringify(editor.state.faces.front), front);
  const back = JSON.stringify(editor.state.faces.back); editor.setFace('front');
  assert.equal(editor.control('#textLayerSelect').querySelectorAll('option').length, 3);
  typeText(editor, 'Dòng trước đã sửa'); assert.equal(JSON.stringify(editor.state.faces.back), back);
});

check('delete removes only the selected component; undo and redo restore correct layers', () => {
  const editor = twoTextEditor(); const [first, second] = editor.state.faces.front;
  const firstSnapshot = JSON.stringify(first); const secondSnapshot = JSON.stringify(second);
  editor.control('#deleteTextLayer').click();
  assert.equal(editor.state.faces.front.length, 1); assert.equal(JSON.stringify(editor.state.faces.front[0]), firstSnapshot);
  editor.undo(); assert.equal(editor.state.faces.front.length, 2);
  assert.equal(JSON.stringify(editor.state.faces.front[1]), secondSnapshot);
  editor.redo(); assert.equal(editor.state.faces.front.length, 1);
  assert.equal(JSON.stringify(editor.state.faces.front[0]), firstSnapshot);
});

check('settings-only and whitespace-only drafts create no phantom text components', () => {
  const editor = twoTextEditor(); editor.control('#addTextLayer').click();
  const count = editor.state.faces.front.length; const snapshots = JSON.stringify(editor.state.faces.front);
  editor.control('[data-font="Montserrat"]').click(); editor.control('[data-format="bold"]').click();
  const size = editor.control('#textSize'); size.value = '54'; size.fire('input');
  typeText(editor, '   \n  ');
  assert.equal(editor.state.faces.front.length, count); assert.equal(JSON.stringify(editor.state.faces.front), snapshots);
  assert.equal(editor.control('#deleteTextLayer').disabled, true);
  typeText(editor, 'Nội dung mới'); assert.equal(editor.state.faces.front.length, count + 1);
  assert.equal(editor.state.faces.front.at(-1).font, 'Montserrat'); assert.equal(editor.state.faces.front.at(-1).size, 54);
});

check('more than ten text components can be created without inheriting the image limit', () => {
  const editor = createEditor(); editor.startNewText();
  for (let index = 0; index < 12; index += 1) { if (index) editor.control('#addTextLayer').click(); typeText(editor, `Chữ ${index + 1}`); }
  assert.equal(editor.state.faces.front.length, 12);
  assert.equal(new Set(editor.state.faces.front.map((item) => item.id)).size, 12);
});

check('export drawing renders every text component from only the requested face', () => {
  const editor = twoTextEditor(); editor.setFace('back'); typeText(editor, 'Chữ mặt sau');
  const drawn = [];
  const context = { save() {}, restore() {}, translate() {}, scale() {}, transform() {}, measureText: (text) => ({ width: String(text).length * 10 }), fillText: (text) => drawn.push(text), strokeText: (text) => drawn.push(text) };
  editor.drawItems(context, 'front', null);
  assert.deepEqual(drawn, ['Dòng đầu', 'Dòng thứ hai']);
  drawn.length = 0; editor.drawItems(context, 'back', null); assert.deepEqual(drawn, ['Chữ mặt sau']);
});

process.stdout.write(`Checked ${passed} text component interactions using actual editor functions.\n`);
