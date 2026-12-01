(() => {
  'use strict';

  // Configure FormSubmit for native multipart uploads or a CORS-enabled JSON endpoint.
  // JSON endpoints receive { name, contact, note, product, designs: { front, back } }.
  const SUBMISSION_ENDPOINT = window.CUSTOMIZER_CONFIG?.submissionEndpoint || '';
  const W = 900;
  const H = 1350;
  const PRODUCT = typeof window !== 'undefined' ? window.ProductEditor : null;
  const SAFE = { x: 74, y: 74, w: 752, h: 1197 };
  const FINISHES = {
    classic: { label: 'Classic vàng xước', left: '#bd8c52', mid: '#f2d9a8', right: '#d2a36a', edge: '#704822' },
    copper: { label: 'Đồng đỏ', left: '#d99160', mid: '#efb181', right: '#d18a55', edge: '#602b19' },
    silver: { label: 'Bạc xước', left: '#c3c3bb', mid: '#e6e5d8', right: '#cdccc1', edge: '#686b67' }
  };
  const PALETTE = ['#111111', '#929292', '#ffffff', '#4598de', '#55bf61', '#f0d94a', '#f28c2e', '#e94132'];
  const FONT_OPTIONS = [
    ['Dancing Script', "'Dancing Script', cursive"], ['Great Vibes', "'Great Vibes', cursive"],
    ['Pacifico', "'Pacifico', cursive"], ['Lobster', "'Lobster', cursive"],
    ['Patrick Hand', "'Patrick Hand', cursive"], ['Playfair Display', "'Playfair Display', Georgia, serif"],
    ['Roboto', "'Roboto', Arial, sans-serif"], ['Montserrat', "'Montserrat', Arial, sans-serif"],
    ['Oswald', "'Oswald', Arial, sans-serif"], ['Anton', "'Anton', Impact, sans-serif"]
  ];
  const TEXT_ART = [
    ['normal', 'Chữ thường'], ['outline', 'Viền nét'], ['shadow', 'Đổ bóng'],
    ['spacing', 'Giãn rộng'], ['bold', 'Đậm nét'], ['italic', 'Nghiêng']
  ];
  const state = {
    face: 'front', tab: 'design', finish: 'classic', zoom: 1, addMenuOpen: false,
    textFont: 'Dancing Script', textEffect: 'normal', textColor: PALETTE[0],
    textSize: 110, textSpacing: 0, textAlign: 'center', textBold: false,
    textItalic: false, textUnderline: false,
    selectedId: null, dragging: null,
    faces: { front: [], back: [] },
    undo: [], redo: []
  };
  const canvas = document.querySelector('#productCanvas');
  const ctx = canvas.getContext('2d');
  const imageCache = new Map();
  const dbPromise = openDraftDb();
  let toastTimer;

  function openDraftDb() {
    return new Promise((resolve) => {
      if (!('indexedDB' in window)) return resolve(null);
      const request = indexedDB.open('khac-rieng-drafts', 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains('drafts')) request.result.createObjectStore('drafts');
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    });
  }

  async function readDraft() {
    const db = await dbPromise;
    if (!db) return null;
    return new Promise((resolve) => {
      const request = db.transaction('drafts', 'readonly').objectStore('drafts').get(PRODUCT?.draftKey || 'current');
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => resolve(null);
    });
  }

  let persistTimer;
  function saveDraft() {
    clearTimeout(persistTimer);
    const note = document.querySelector('.autosave');
    if (note) note.innerHTML = '<i></i> Đang lưu thiết kế';
    persistTimer = setTimeout(async () => {
      const db = await dbPromise;
      if (!db) {
        if (note) note.innerHTML = '<i></i> Đang làm việc';
        return;
      }
      const draft = { faces: state.faces, finish: state.finish, productId:PRODUCT?.id || 'classic', version: 1, savedAt: Date.now() };
      const request = db.transaction('drafts', 'readwrite').objectStore('drafts').put(draft, PRODUCT?.draftKey || 'current');
      request.onsuccess = () => { if (note) note.innerHTML = '<i></i> Đã lưu trên thiết bị'; };
      request.onerror = () => { if (note) note.innerHTML = '<i></i> Chưa lưu được'; };
    }, 350);
  }

  async function saveDraftNow() {
    clearTimeout(persistTimer);
    const db = await dbPromise;
    if (!db) return;
    const draft = { faces: clone(state.faces), finish: state.finish, productId:PRODUCT?.id || 'classic', version: 1, savedAt: Date.now() };
    await new Promise((resolve) => {
      const transaction = db.transaction('drafts', 'readwrite');
      transaction.objectStore('drafts').put(draft, PRODUCT?.draftKey || 'current');
      transaction.oncomplete = resolve;
      transaction.onerror = resolve;
      transaction.onabort = resolve;
    });
  }

  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function pushHistory() {
    state.undo.push(JSON.stringify({ faces: state.faces, finish: state.finish }));
    if (state.undo.length > 30) state.undo.shift();
    state.redo.length = 0;
    updateHistoryButtons();
  }
  function restoreSnapshot(serialized) {
    const snapshot = JSON.parse(serialized);
    state.faces = snapshot.faces;
    state.finish = normalizeFinish(snapshot.finish);
    const current = state.faces[state.face];
    state.selectedId = current.length ? current[current.length - 1].id : null;
    renderAll();
  }
  function undo() {
    if (!state.undo.length) return;
    state.redo.push(JSON.stringify({ faces: state.faces, finish: state.finish }));
    restoreSnapshot(state.undo.pop());
    updateHistoryButtons(); saveDraft();
  }
  function redo() {
    if (!state.redo.length) return;
    state.undo.push(JSON.stringify({ faces: state.faces, finish: state.finish }));
    restoreSnapshot(state.redo.pop());
    updateHistoryButtons(); saveDraft();
  }
  function updateHistoryButtons() {
    const undoButton = document.querySelector('#undoButton');
    const redoButton = document.querySelector('#redoButton');
    undoButton.disabled = !state.undo.length;
    redoButton.disabled = !state.redo.length;
    undoButton.classList.toggle('is-muted', !state.undo.length);
    redoButton.classList.toggle('is-muted', !state.redo.length);
  }
  function activeItems() { return state.faces[state.face]; }
  function normalizeFinish(finish) {
    if (finish === 'black') return 'copper';
    if (finish === 'navy') return 'classic';
    return Object.hasOwn(FINISHES, finish) ? finish : 'classic';
  }
  function makeId() { return `layer-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`; }
  function addItem(item) {
    if (item.type === 'image' && activeItems().filter((layer) => layer.type === 'image').length >= 10) {
      showToast('Mỗi mặt sản phẩm có thể dùng tối đa 10 hình ảnh.'); return;
    }
    pushHistory();
    const complete = { id: makeId(), x: 50, y: 50, width: item.type === 'text' ? 78 : 32, height: item.type === 'text' ? 12 : 25, ...item };
    activeItems().push(complete);
    state.selectedId = complete.id;
    state.tab = item.type === 'text' ? 'text' : state.tab;
    renderAll(); saveDraft();
  }
  function selectedItem() { return activeItems().find((item) => item.id === state.selectedId) || null; }
  function changeSelected(change) {
    const item = selectedItem();
    if (!item) return;
    Object.assign(item, change);
    draw(); renderPanel(); saveDraft();
  }
  function setItemRotation(item, degrees) {
    if (!item || item !== selectedItem() || !activeItems().includes(item) || state.dragging) return;
    const angle = normalizeRotation(degrees);
    if (Math.abs(normalizeRotation(item.angle) - angle) < .000001) return;
    pushHistory(); item.angle = angle; draw(); saveDraft();
  }
  function deleteItem(id) {
    const index = activeItems().findIndex((item) => item.id === id);
    if (index < 0) return;
    pushHistory(); activeItems().splice(index, 1);
    state.selectedId = activeItems().length ? activeItems()[Math.max(0, index - 1)].id : null;
    renderAll(); saveDraft();
  }

  function roundedRect(context, x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    context.beginPath();
    if (context.roundRect) context.roundRect(x, y, width, height, r);
    else {
      context.moveTo(x + r, y); context.arcTo(x + width, y, x + width, y + height, r);
      context.arcTo(x + width, y + height, x, y + height, r); context.arcTo(x, y + height, x, y, r);
      context.arcTo(x, y, x + width, y, r);
    }
    context.closePath();
  }

  function productBase(context, face, withGuides) {
    if (PRODUCT?.isProduct) {
      Object.assign(SAFE, PRODUCT.bounds(face));
      PRODUCT.drawBase(context, face, withGuides); return;
    }
    if (state.finish === 'silver') { drawSilverProduct(context, face, withGuides); return; }
    if (state.finish === 'copper') { drawCopperProduct(context, face, withGuides); return; }
    const finish = FINISHES[state.finish] || FINISHES.classic;
    context.clearRect(0, 0, W, H);
    context.save();
    context.shadowColor = 'rgba(42, 28, 12, .25)'; context.shadowBlur = 42; context.shadowOffsetX = 0; context.shadowOffsetY = 22;
    roundedRect(context, 42, 30, 816, 1290, 59);
    const body = context.createLinearGradient(40, 0, 860, 0);
    body.addColorStop(0, finish.edge); body.addColorStop(.035, finish.left); body.addColorStop(.20, finish.mid);
    body.addColorStop(.53, finish.mid); body.addColorStop(.83, finish.right); body.addColorStop(.97, finish.left); body.addColorStop(1, finish.edge);
    context.fillStyle = body; context.fill(); context.restore();
    context.save(); roundedRect(context, 51, 38, 798, 1275, 53); context.clip();
    const sheen = context.createLinearGradient(48, 0, 854, 0);
    sheen.addColorStop(0, 'rgba(255,255,255,.22)'); sheen.addColorStop(.05, 'rgba(255,255,255,.08)');
    sheen.addColorStop(.23, 'rgba(255,255,255,.015)'); sheen.addColorStop(.78, 'rgba(255,255,255,0)'); sheen.addColorStop(.96, 'rgba(255,255,255,.18)'); sheen.addColorStop(1, 'rgba(80,48,20,.12)');
    context.fillStyle = sheen; context.fillRect(48, 35, 806, 1280);
    const topTint = context.createLinearGradient(0, 40, 0, 560);
    topTint.addColorStop(0, 'rgba(255,255,255,.17)'); topTint.addColorStop(.45, 'rgba(255,255,255,.035)'); topTint.addColorStop(1, 'rgba(80,48,20,.11)');
    context.fillStyle = topTint; context.fillRect(48, 35, 806, 520);
    if (state.finish === 'classic') {
      for (let i = 0; i < 308; i++) {
        const y = 45 + i * 4.1;
        const start = 55 + ((i * 53) % 155);
        const length = 360 + ((i * 79) % 405);
        context.beginPath(); context.moveTo(start, y); context.lineTo(Math.min(844, start + length), y + ((i % 5) - 2) * .16);
        context.strokeStyle = i % 4 === 0 ? 'rgba(255,255,255,.16)' : i % 3 === 0 ? 'rgba(115,74,35,.11)' : 'rgba(255,246,220,.12)';
        context.lineWidth = i % 7 === 0 ? 1.4 : .7; context.stroke();
      }
    }
    context.restore();
    context.save();
    context.strokeStyle = 'rgba(255,248,224,.72)'; context.lineWidth = 2;
    roundedRect(context, 51, 38, 798, 1275, 53); context.stroke();
    context.strokeStyle = 'rgba(54,36,19,.78)'; context.lineWidth = 4;
    roundedRect(context, 63, 50, 774, 1251, 47); context.stroke();
    context.strokeStyle = 'rgba(255,238,202,.38)'; context.lineWidth = 1.5;
    roundedRect(context, 69, 56, 762, 1239, 42); context.stroke();
    context.strokeStyle = 'rgba(32,23,13,.95)'; context.lineWidth = 8; context.beginPath(); context.moveTo(47, 529); context.lineTo(853, 529); context.stroke();
    context.strokeStyle = 'rgba(255,243,215,.72)'; context.lineWidth = 2; context.beginPath(); context.moveTo(50, 534); context.lineTo(850, 534); context.stroke();
    context.strokeStyle = 'rgba(116,78,39,.45)'; context.lineWidth = 1; context.beginPath(); context.moveTo(55, 543); context.lineTo(845, 543); context.stroke();
    const hingeX = face === 'front' ? 13 : 842;
    const hinge = context.createLinearGradient(hingeX, 0, hingeX + 45, 0);
    hinge.addColorStop(0, '#76542f'); hinge.addColorStop(.28, '#f1d59c'); hinge.addColorStop(.55, '#9e7543'); hinge.addColorStop(1, '#56391e');
    roundedRect(context, hingeX, 503, 45, 52, 16); context.fillStyle = hinge; context.fill();
    context.strokeStyle = 'rgba(56,39,22,.85)'; context.lineWidth = 2; roundedRect(context, hingeX + 8, 509, 26, 39, 11); context.stroke();
    context.fillStyle = '#785a34'; context.beginPath(); context.arc(hingeX + 21, 517, 4, 0, Math.PI * 2); context.fill();
    context.beginPath(); context.arc(hingeX + 21, 540, 4, 0, Math.PI * 2); context.fill();
    context.restore();
    if (withGuides) {
      context.save(); context.setLineDash([8, 8]); context.strokeStyle = 'rgba(255,255,255,.86)'; context.lineWidth = 2;
      roundedRect(context, SAFE.x, SAFE.y, SAFE.w, SAFE.h, 26); context.stroke(); context.restore();
    }
  }

  function drawSilverProduct(context, face, withGuides) {
    context.clearRect(0, 0, W, H);
    context.save();
    context.shadowColor = 'rgba(21,29,26,.24)'; context.shadowBlur = 34; context.shadowOffsetY = 18;
    const chrome = context.createLinearGradient(42, 0, 858, 0);
    [[0,'#585b57'],[.009,'#dcddd5'],[.022,'#fffef3'],[.039,'#93978e'],[.062,'#d9dbd1'],[.5,'#e1e0d4'],[.938,'#cccdc3'],[.969,'#fffef1'],[.986,'#9b9e94'],[1,'#484c46']].forEach(([stop,color]) => chrome.addColorStop(stop,color));
    roundedRect(context, 42, 30, 816, 1290, 48); context.fillStyle = chrome; context.fill();
    context.restore();

    context.save(); roundedRect(context, 62, 48, 776, 1250, 35); context.clip();
    const faceTone = context.createLinearGradient(0, 48, 0, 1298);
    [[0,'#f1f0e3'],[.28,'#e6e4d7'],[.4,'#d7d5c9'],[.63,'#cecec3'],[.89,'#d9d8cd'],[1,'#c2c4b9']].forEach(([stop,color]) => faceTone.addColorStop(stop,color));
    context.fillStyle = faceTone; context.fillRect(62, 48, 776, 1250);
    const sideShading = context.createLinearGradient(62, 0, 838, 0);
    [[0,'rgba(56,66,56,.15)'],[.036,'rgba(255,255,244,.18)'],[.13,'rgba(255,255,245,.06)'],[.76,'rgba(255,255,245,0)'],[.94,'rgba(62,72,60,.035)'],[1,'rgba(42,52,42,.16)']].forEach(([stop,color]) => sideShading.addColorStop(stop,color));
    context.fillStyle = sideShading; context.fillRect(62, 48, 776, 1250);
    const reflection = context.createLinearGradient(110, 1000, 790, 1240);
    [[0,'rgba(255,255,249,0)'],[.19,'rgba(255,255,249,0)'],[.32,'rgba(255,255,247,.22)'],[.43,'rgba(255,255,249,.025)'],[.56,'rgba(255,255,247,.19)'],[.68,'rgba(255,255,249,.01)'],[.82,'rgba(255,255,248,.09)'],[1,'rgba(255,255,248,0)']].forEach(([stop,color]) => reflection.addColorStop(stop,color));
    context.fillStyle = reflection; context.fillRect(62, 48, 776, 1250);
    // Fixed fine strokes keep the brushed texture identical in previews/exports.
    for (let i = 0; i < 445; i += 1) {
      const y = 49 + i * 2.81; const start = 63 + (i * 43 % 83);
      context.beginPath(); context.moveTo(start, y); context.lineTo(Math.min(837, start + 580 + i * 67 % 190), y + (i % 3 - 1) * .18);
      context.strokeStyle = i % 3 === 0 ? 'rgba(69,79,66,.036)' : 'rgba(255,255,247,.09)';
      context.lineWidth = i % 7 === 0 ? .65 : .4; context.stroke();
    }
    context.restore();

    context.save();
    const lowerEdge = context.createLinearGradient(0, 1291, 0, 1320);
    [[0,'rgba(232,238,221,0)'],[.38,'rgba(250,255,235,.68)'],[.6,'rgba(66,76,66,.56)'],[.82,'rgba(18,27,21,.8)'],[1,'rgba(202,215,196,.5)']].forEach(([stop,color]) => lowerEdge.addColorStop(stop,color));
    roundedRect(context, 43, 31, 814, 1288, 47); context.clip();
    context.fillStyle = lowerEdge; context.fillRect(42, 1291, 816, 29);
    context.restore();
    context.save();
    context.strokeStyle = 'rgba(250,255,240,.82)'; context.lineWidth = 2;
    roundedRect(context, 51, 38, 798, 1274, 42); context.stroke();
    context.strokeStyle = 'rgba(63,74,62,.48)'; context.lineWidth = 1.5;
    roundedRect(context, 62, 48, 776, 1250, 35); context.stroke();
    context.strokeStyle = 'rgba(37,47,38,.82)'; context.lineWidth = 4;
    context.beginPath(); context.moveTo(47, 529); context.lineTo(853, 529); context.stroke();
    context.strokeStyle = 'rgba(252,255,240,.94)'; context.lineWidth = 2;
    context.beginPath(); context.moveTo(49, 533); context.lineTo(851, 533); context.stroke();
    context.strokeStyle = 'rgba(83,95,79,.25)'; context.lineWidth = 1;
    context.beginPath(); context.moveTo(55, 538); context.lineTo(845, 538); context.stroke();
    const hingeX = face === 'front' ? 13 : 842;
    const hinge = context.createLinearGradient(hingeX, 0, hingeX + 45, 0);
    [[0,'#5a6059'],[.24,'#e9ebdf'],[.47,'#aeb2a5'],[.66,'#f7f8eb'],[1,'#4c554c']].forEach(([stop,color]) => hinge.addColorStop(stop,color));
    roundedRect(context, hingeX, 503, 45, 52, 14); context.fillStyle = hinge; context.fill();
    context.strokeStyle = 'rgba(52,67,53,.8)'; context.lineWidth = 2;
    roundedRect(context, hingeX + 8, 509, 26, 39, 10); context.stroke();
    context.fillStyle = '#7b8375';
    context.beginPath(); context.arc(hingeX + 21, 517, 3, 0, Math.PI * 2); context.fill();
    context.beginPath(); context.arc(hingeX + 21, 540, 3, 0, Math.PI * 2); context.fill();
    context.restore();
    if (withGuides) {
      context.save(); context.setLineDash([8, 8]); context.strokeStyle = 'rgba(91,103,88,.56)'; context.lineWidth = 2;
      roundedRect(context, SAFE.x, SAFE.y, SAFE.w, SAFE.h, 26); context.stroke(); context.restore();
    }
  }

  function drawCopperProduct(context, face, withGuides) {
    context.clearRect(0, 0, W, H);
    context.save();
    context.shadowColor = 'rgba(45,25,17,.26)'; context.shadowBlur = 34; context.shadowOffsetY = 18;
    const rim = context.createLinearGradient(42, 0, 858, 0);
    [[0,'#6b2e18'],[.012,'#ffd7a8'],[.027,'#eaa66e'],[.046,'#a9552b'],[.075,'#edb17e'],[.5,'#e4a174'],[.94,'#bd6736'],[.973,'#f2b471'],[.989,'#8e391b'],[1,'#451c10']].forEach(([stop,color]) => rim.addColorStop(stop,color));
    roundedRect(context, 42, 30, 816, 1290, 48); context.fillStyle = rim; context.fill();
    context.restore();

    context.save(); roundedRect(context, 61, 47, 778, 1252, 35); context.clip();
    const faceTone = context.createLinearGradient(61, 0, 839, 0);
    [[0,'#efb88e'],[.18,'#f2b88c'],[.53,'#eeb080'],[.82,'#e6a476'],[1,'#d9915e']].forEach(([stop,color]) => faceTone.addColorStop(stop,color));
    context.fillStyle = faceTone; context.fillRect(61, 47, 778, 1252);
    const verticalTone = context.createLinearGradient(0, 47, 0, 1299);
    [[0,'rgba(255,229,195,.14)'],[.25,'rgba(255,230,202,.025)'],[.42,'rgba(111,48,24,.025)'],[.73,'rgba(255,218,179,.04)'],[1,'rgba(111,45,22,.06)']].forEach(([stop,color]) => verticalTone.addColorStop(stop,color));
    context.fillStyle = verticalTone; context.fillRect(61, 47, 778, 1252);
    const reflection = context.createLinearGradient(50, 920, 790, 1170);
    [[0,'rgba(255,239,213,.16)'],[.16,'rgba(255,235,205,.10)'],[.35,'rgba(255,230,204,0)'],[.52,'rgba(255,235,206,.065)'],[.74,'rgba(255,229,200,0)'],[1,'rgba(89,31,14,.035)']].forEach(([stop,color]) => reflection.addColorStop(stop,color));
    context.fillStyle = reflection; context.fillRect(61, 47, 778, 1252);
    for (let i = 0; i < 100; i += 1) {
      const x = 75 + i * 131 % 700; const y = 62 + i * 197 % 1210;
      context.beginPath(); context.moveTo(x, y); context.lineTo(Math.min(835, x + 12 + i * 29 % 80), y + (i % 5 - 2) * .8);
      context.strokeStyle = i % 4 === 0 ? 'rgba(103,45,24,.05)' : 'rgba(255,227,196,.12)'; context.lineWidth = .55; context.stroke();
    }
    context.restore();

    context.save();
    const lowerEdge = context.createLinearGradient(0, 1291, 0, 1320);
    [[0,'rgba(255,204,151,0)'],[.35,'rgba(255,213,160,.7)'],[.6,'rgba(124,52,24,.65)'],[.84,'rgba(48,18,10,.88)'],[1,'rgba(205,125,73,.6)']].forEach(([stop,color]) => lowerEdge.addColorStop(stop,color));
    roundedRect(context, 43, 31, 814, 1288, 47); context.clip();
    context.fillStyle = lowerEdge; context.fillRect(42, 1291, 816, 29);
    context.restore();
    context.save();
    context.strokeStyle = 'rgba(255,219,176,.84)'; context.lineWidth = 2;
    roundedRect(context, 51, 38, 798, 1274, 42); context.stroke();
    context.strokeStyle = 'rgba(121,52,26,.52)'; context.lineWidth = 1.5;
    roundedRect(context, 61, 47, 778, 1252, 35); context.stroke();
    context.strokeStyle = 'rgba(85,35,18,.85)'; context.lineWidth = 4;
    context.beginPath(); context.moveTo(47, 529); context.lineTo(853, 529); context.stroke();
    context.strokeStyle = 'rgba(255,213,165,.8)'; context.lineWidth = 1.5;
    context.beginPath(); context.moveTo(49, 533); context.lineTo(851, 533); context.stroke();
    const hingeX = face === 'front' ? 13 : 842;
    const hinge = context.createLinearGradient(hingeX, 0, hingeX + 45, 0);
    [[0,'#854023'],[.24,'#f4bd87'],[.49,'#c17c4d'],[.68,'#edb57c'],[1,'#652b17']].forEach(([stop,color]) => hinge.addColorStop(stop,color));
    roundedRect(context, hingeX, 503, 45, 52, 14); context.fillStyle = hinge; context.fill();
    context.strokeStyle = 'rgba(100,43,21,.82)'; context.lineWidth = 2;
    roundedRect(context, hingeX + 8, 509, 26, 39, 10); context.stroke();
    context.fillStyle = '#a15e35';
    context.beginPath(); context.arc(hingeX + 21, 517, 3, 0, Math.PI * 2); context.fill();
    context.beginPath(); context.arc(hingeX + 21, 540, 3, 0, Math.PI * 2); context.fill();
    context.restore();
    if (withGuides) {
      context.save(); context.setLineDash([8, 8]); context.strokeStyle = 'rgba(255,239,215,.85)'; context.lineWidth = 2;
      roundedRect(context, SAFE.x, SAFE.y, SAFE.w, SAFE.h, 26); context.stroke(); context.restore();
    }
  }

  function getImage(src) {
    if (imageCache.has(src)) return imageCache.get(src);
    const image = new Image(); imageCache.set(src, image);
    image.onload = () => draw(); image.onerror = () => imageCache.delete(src); image.src = src;
    return image;
  }
  function fontStack(name) { return FONT_OPTIONS.find(([font]) => font === name)?.[1] || "'DM Sans', Arial, sans-serif"; }
  function textMetrics(context, item) {
    const size = item.size || state.textSize;
    const weight = item.bold || item.effect === 'bold' ? 700 : 500;
    const italic = item.italic || item.effect === 'italic';
    context.save(); context.font = `${weight} ${size}px ${fontStack(item.font || state.textFont)}`;
    const lines = String(item.text || '').split('\n');
    const spacing = Number(item.letterSpacing || 0) + (item.effect === 'spacing' ? 5 : 0);
    const width = Math.min(SAFE.w * .92, Math.max(...lines.map((line) => context.measureText(line || ' ').width + Math.max(0, [...line].length - 1) * spacing + (italic ? size * .22 : 0)), size));
    context.restore();
    return { width, height: Math.max(1, lines.length) * size * 1.34 };
  }
  function normalizeRotation(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return 0;
    return Math.round(((number % 360 + 360) % 360) * 1000) / 1000 % 360;
  }
  function rotationRadians(item) { return normalizeRotation(item?.angle) * Math.PI / 180; }
  function rotatePoint(point, center, degrees) {
    const radians = normalizeRotation(degrees) * Math.PI / 180;
    const cos = Math.cos(radians), sin = Math.sin(radians);
    const dx = point.x - center.x, dy = point.y - center.y;
    return { x:center.x + dx * cos - dy * sin, y:center.y + dx * sin + dy * cos };
  }
  function itemBounds(context, item) {
    const anchorX = SAFE.x + SAFE.w * item.x / 100;
    const centerY = SAFE.y + SAFE.h * item.y / 100;
    let width, height;
    if (item.type === 'text') ({ width, height } = textMetrics(context, item));
    else {
      width = SAFE.w * (item.width || 30) / 100; height = SAFE.h * (item.height || 20) / 100;
      const image = getImage(item.src);
      if (image.complete && image.naturalWidth && image.naturalHeight) {
        const scale = Math.min(width / image.naturalWidth, height / image.naturalHeight);
        width = image.naturalWidth * scale; height = image.naturalHeight * scale;
      }
    }
    const centerX = anchorX + (item.type === 'text' && item.align === 'left' ? width / 2 : item.type === 'text' && item.align === 'right' ? -width / 2 : 0);
    return { x: centerX - width / 2, y: centerY - height / 2, width, height, centerX, centerY, anchorX };
  }
  function canvasUnitsPerPixel() {
    const rect = canvas.getBoundingClientRect();
    return { x: W / (rect.width || W), y: H / (rect.height || H) };
  }
  function selectionFrame(context, item) {
    const box = itemBounds(context, item);
    const units = canvasUnitsPerPixel();
    const padX = item.type === 'image' ? units.x * 3 : 12;
    const padY = item.type === 'image' ? units.y * 3 : 12;
    return { x:box.x - padX, y:box.y - padY, width:box.width + padX * 2, height:box.height + padY * 2 };
  }
  function frameCorners(frame) {
    return [
      { key:'nw', x:frame.x, y:frame.y, sx:-1, sy:-1, cursor:'nwse-resize' },
      { key:'ne', x:frame.x + frame.width, y:frame.y, sx:1, sy:-1, cursor:'nesw-resize' },
      { key:'sw', x:frame.x, y:frame.y + frame.height, sx:-1, sy:1, cursor:'nesw-resize' },
      { key:'se', x:frame.x + frame.width, y:frame.y + frame.height, sx:1, sy:1, cursor:'nwse-resize' }
    ];
  }
  function selectionGeometry(context, item) {
    const box = itemBounds(context, item), frame = selectionFrame(context, item);
    const center = { x:box.centerX, y:box.centerY }, angle = normalizeRotation(item.angle);
    const units = canvasUnitsPerPixel();
    const corners = frameCorners(frame).map((corner) => {
      const direction = Math.round((Math.atan2(corner.sy, corner.sx) * 180 / Math.PI + angle) / 45);
      const cursor = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][(direction % 4 + 4) % 4];
      return { ...corner, ...rotatePoint(corner, center, angle), cursor };
    });
    const midX = frame.x + frame.width / 2, midY = frame.y + frame.height / 2;
    const candidates = [
      [{ x:midX, y:frame.y }, { x:midX, y:frame.y - units.y * 30 }],
      [{ x:midX, y:frame.y + frame.height }, { x:midX, y:frame.y + frame.height + units.y * 30 }],
      [{ x:frame.x + frame.width, y:midY }, { x:frame.x + frame.width + units.x * 30, y:midY }],
      [{ x:frame.x, y:midY }, { x:frame.x - units.x * 30, y:midY }]
    ].map(([stem, rotation]) => ({ stem:rotatePoint(stem, center, angle), rotation:rotatePoint(rotation, center, angle) }));
    const marginX = units.x * 12, marginY = units.y * 12;
    const chosen = candidates.find(({ rotation }) => rotation.x >= marginX && rotation.x <= W - marginX && rotation.y >= marginY && rotation.y <= H - marginY) || candidates[0];
    const rotation = { x:Math.max(marginX, Math.min(W - marginX, chosen.rotation.x)), y:Math.max(marginY, Math.min(H - marginY, chosen.rotation.y)) };
    return { box, frame, corners, rotation, stem:chosen.stem, angle };
  }
  function drawSelection(context, item) {
    const geometry = selectionGeometry(context, item), { frame, corners, rotation, stem } = geometry;
    const units = canvasUnitsPerPixel();
    const isImage = item.type === 'image';
    context.save(); context.setLineDash(isImage ? [units.x * 4, units.x * 3] : [5, 5]);
    context.strokeStyle = 'rgba(191,55,51,.92)'; context.lineWidth = isImage ? units.x * 1.2 : 3;
    if (geometry.angle) {
      context.beginPath(); context.moveTo(corners[0].x, corners[0].y);
      [corners[1], corners[3], corners[2]].forEach((corner) => context.lineTo(corner.x, corner.y));
      context.closePath(); context.stroke();
    } else context.strokeRect(frame.x, frame.y, frame.width, frame.height);
    context.setLineDash([]); context.fillStyle = '#fff'; context.strokeStyle = '#bf3733';
    corners.forEach(({ x, y }) => {
      context.beginPath(); context.arc(x, y, isImage ? units.x * 5 : 7, 0, Math.PI * 2); context.fill(); context.stroke();
    });
    context.lineWidth = units.x * 1.2;
    context.beginPath(); context.moveTo(stem.x, stem.y); context.lineTo(rotation.x, rotation.y); context.stroke();
    context.beginPath(); context.arc(rotation.x, rotation.y, units.x * 10, 0, Math.PI * 2); context.fill(); context.stroke();
    context.fillStyle = '#bf3733'; context.font = `${units.y * 17}px Arial, sans-serif`;
    context.textAlign = 'center'; context.textBaseline = 'middle';
    context.fillText('↻', rotation.x, rotation.y + units.y * .5);
    context.restore();
  }
  function drawTextLine(context, item, line, centerX, y, maxWidth, mode) {
    const spacing = Number(item.letterSpacing || 0) + (item.effect === 'spacing' ? 5 : 0);
    if (spacing <= 0) {
      context.save(); context.textAlign = item.align || 'center';
      context[mode](line, centerX, y, maxWidth);
      context.restore();
      return;
    }
    const characters = [...line];
    const widths = characters.map((character) => context.measureText(character).width);
    const naturalWidth = widths.reduce((sum, width) => sum + width, 0) + Math.max(0, characters.length - 1) * spacing;
    const scale = naturalWidth > maxWidth ? maxWidth / naturalWidth : 1;
    const renderedWidth = naturalWidth * scale;
    const align = item.align || 'center';
    let cursor = align === 'left' ? centerX : align === 'right' ? centerX - renderedWidth : centerX - renderedWidth / 2;
    context.save(); context.translate(cursor, y); context.scale(scale, 1); cursor = 0;
    characters.forEach((character, index) => { context[mode](character, cursor, 0); cursor += widths[index] + spacing; });
    context.restore();
  }
  function drawItems(context, face, selected) {
    for (const item of state.faces[face]) {
      const box = itemBounds(context, item);
      const angle = rotationRadians(item);
      context.save();
      if (angle) { context.translate(box.centerX, box.centerY); context.rotate(angle); context.translate(-box.centerX, -box.centerY); }
      if (item.type === 'text') {
        const size = item.size || state.textSize;
        const weight = item.bold || item.effect === 'bold' ? 700 : 500;
        const italic = item.italic || item.effect === 'italic';
        const lines = String(item.text || '').split('\n');
        context.save(); context.fillStyle = item.color || PALETTE[0]; context.strokeStyle = item.color || PALETTE[0];
        context.textAlign = 'left'; context.textBaseline = 'middle'; context.font = `${weight} ${size}px ${fontStack(item.font || state.textFont)}`;
        if (item.effect === 'shadow') { context.shadowColor = 'rgba(0,0,0,.36)'; context.shadowBlur = size * .08; context.shadowOffsetY = size * .06; }
        const lineHeight = size * 1.25; const startY = box.centerY - ((lines.length - 1) * lineHeight) / 2;
        lines.forEach((line, index) => {
          const y = startY + index * lineHeight;
          context.save();
          if (italic) { context.translate(box.centerX, y); context.transform(1, 0, -.25, 1, 0, 0); context.translate(-box.centerX, -y); }
          if (item.effect === 'outline') { context.lineWidth = Math.max(2, size * .04); drawTextLine(context, item, line, box.anchorX, y, SAFE.w * .91, 'strokeText'); }
          else drawTextLine(context, item, line, box.anchorX, y, SAFE.w * .91, 'fillText');
          if (item.underline) {
            const width = textMetrics(context, { ...item, text:line }).width;
            const align = item.align || 'center';
            const startX = align === 'left' ? box.anchorX : align === 'right' ? box.anchorX - width : box.anchorX - width / 2;
            context.beginPath(); context.lineWidth = Math.max(2, size * .025); context.moveTo(startX, y + size * .48); context.lineTo(startX + width, y + size * .48); context.stroke();
          }
          context.restore();
        });
        context.restore();
      } else {
        const image = getImage(item.src);
        if (image.complete && image.naturalWidth) {
          const maxW = box.width, maxH = box.height;
          const ratio = Math.min(maxW / image.naturalWidth, maxH / image.naturalHeight);
          const drawW = image.naturalWidth * ratio, drawH = image.naturalHeight * ratio;
          context.save(); context.globalAlpha = item.opacity == null ? 1 : item.opacity;
          context.drawImage(image, box.centerX - drawW / 2, box.centerY - drawH / 2, drawW, drawH); context.restore();
        }
      }
      context.restore();
    }
    const selectedLayer = selected && state.faces[face].find((item) => item.id === selected);
    if (selectedLayer) drawSelection(context, selectedLayer);
  }  function draw(face = state.face, withGuides = true, selected = state.selectedId) {
    productBase(ctx, face, withGuides);
    drawItems(ctx, face, withGuides ? selected : null);
    syncRotationControls();
  }
  function renderAll() {
    draw(); renderPanel(); updateHistoryButtons(); updateImageCount();
    document.querySelector('#productStage').style.transform = `scale(${state.zoom})`;
    document.querySelectorAll('.face-option').forEach((button) => button.classList.toggle('is-active', button.dataset.face === state.face));
    document.querySelectorAll('.rail-tab').forEach((button) => button.classList.toggle('is-active', button.dataset.tab === state.tab));
    document.querySelectorAll('[data-finish]').forEach((button) => {
      const current = button.dataset.finish === state.finish;
      button.classList.toggle('is-current', current); button.setAttribute('aria-pressed', String(current));
    });
    document.querySelectorAll('.mini-lighter, .summary-swatch').forEach((swatch) => {
      swatch.classList.toggle('is-silver', state.finish === 'silver');
      swatch.classList.toggle('is-copper', state.finish === 'copper');
    });
  }
  function updateImageCount() {
    const count = activeItems().filter((item) => item.type === 'image').length;
    document.querySelector('#imageCount').textContent = String(count);
  }
  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (character) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[character]));
  }
  function iconSvg(key, color = '#34271b') {
    const forms = {
      heart: '<path d="M50 84 15 51C-4 28 13 7 32 14c8 3 13 9 18 16 6-8 12-13 20-16 20-7 37 14 18 37Z"/>',
      star: '<path d="m50 6 12 29 31 2-24 20 8 31-27-17-27 17 8-31L7 37l31-2z"/>',
      mountain: '<path d="m8 78 25-38 12 17 17-32 30 53H8Z"/><path d="m41 56 9-12 9 15" fill="none"/>',
      flower: '<circle cx="50" cy="50" r="11"/><ellipse cx="50" cy="25" rx="11" ry="18"/><ellipse cx="50" cy="75" rx="11" ry="18"/><ellipse cx="25" cy="50" rx="18" ry="11"/><ellipse cx="75" cy="50" rx="18" ry="11"/>',
      wave: '<path d="M8 38c14-18 26-18 42 0s28 18 42 0M8 58c14-18 26-18 42 0s28 18 42 0" fill="none" stroke-width="7" stroke-linecap="round"/>',
      moon: '<path d="M75 14c-4 29-25 48-55 49 8 23 33 35 56 24 25-12 30-45 10-63-3-4-7-7-11-10Z"/>'
    };
    const fill = key === 'wave' || key === 'mountain' ? 'none' : color;
    const stroke = key === 'wave' || key === 'mountain' ? color : 'none';
    return `<svg viewBox="0 0 100 100" aria-hidden="true" fill="${fill}" stroke="${stroke}" stroke-linejoin="round" stroke-linecap="round">${forms[key] || forms.star}</svg>`;
  }
  const gallery = [
    { key:'heart', name:'Trái tim' }, { key:'star', name:'Ngôi sao' }, { key:'mountain', name:'Núi' },
    { key:'flower', name:'Hoa' }, { key:'wave', name:'Sóng' }, { key:'moon', name:'Trăng khuyết' }
  ];

  function renderPanel() {
    const body = document.querySelector('#editorBody');
    const title = document.querySelector('#panelTitle');
    const tabTitles = { design:'Thiết kế', upload:'Tải ảnh', gallery:'Hình ảnh', text:'Chữ', shapes:'Hình khối' };
    title.textContent = tabTitles[state.tab] || 'Thiết kế';
    if (state.tab === 'design') renderDesignPanel(body);
    if (state.tab === 'upload') renderUploadPanel(body);
    if (state.tab === 'gallery') renderGalleryPanel(body);
    if (state.tab === 'text') renderTextPanel(body);
    if (state.tab === 'shapes') renderShapesPanel(body);
    updateImageCount();
  }
  function addOptionsMarkup() {
    const options = [
      ['upload','↑','Tải ảnh'], ['gallery','▧','Hình ảnh'],
      ['text','Tt','Chữ'], ['shapes','◇','Hình khối']
    ];
    const tiles = options.map(([key, icon, label]) => `<button class="add-option" data-add-option="${key}" type="button"><span class="add-option-icon">${icon}</span><span>${label}</span></button>`).join('');
    return `<div class="add-control"><button class="add-menu-toggle" id="addMenuToggle" type="button" aria-label="Thêm thành phần thiết kế" aria-expanded="${state.addMenuOpen}" aria-controls="addOptions">+</button><div class="add-menu-rule"></div>${state.addMenuOpen ? `<div class="add-options-grid" id="addOptions">${tiles}</div>` : ''}</div>`;
  }
  function bindAddOptions(body) {
    body.querySelector('#addMenuToggle')?.addEventListener('click', () => { state.addMenuOpen = !state.addMenuOpen; renderPanel(); });
    body.querySelectorAll('[data-add-option]').forEach((button) => button.addEventListener('click', () => {
      if (button.dataset.addOption === 'text') { startNewText(); return; }
      state.tab = button.dataset.addOption; state.addMenuOpen = false; renderAll();
      if (state.tab === 'upload') document.querySelector('#imageInput')?.click();
    }));
  }
  function renderDesignPanel(body) {
    const items = activeItems();
    if (!items.length) {
      body.innerHTML = `<div class="panel-section-title"><h3>Các thành phần thiết kế</h3></div><p class="panel-description">Chưa có thành phần nào trên mặt ${state.face === 'front' ? 'trước' : 'sau'}. Bấm + để thêm chữ, hình ảnh hoặc hình khối.</p>${addOptionsMarkup()}<div class="tip-box"><strong>Mẹo:</strong> Kéo thành phần trên sản phẩm để điều chỉnh vị trí.</div>`;
      bindAddOptions(body);
      return;
    }
    const rows = items.map((item) => {
      const label = item.type === 'text' ? item.text.replace(/\n/g, ' ') : item.name;
      const thumb = item.type === 'text' ? escapeHtml((item.text || 'T').slice(0, 2)) : `<img src="${item.src}" alt="" />`;
      return `<div class="layer-row ${item.id === state.selectedId ? 'is-selected' : ''}" data-select="${item.id}" role="button" tabindex="0"><span class="layer-thumb">${thumb}</span><span class="layer-name">${escapeHtml(label || 'Hình ảnh')}<small class="layer-kind">${item.type === 'text' ? 'Văn bản' : 'Hình ảnh'}</small></span><button class="layer-delete" data-delete="${item.id}" type="button" aria-label="Xóa ${escapeHtml(label || 'thành phần')}">×</button></div>`;
    }).join('');
    body.innerHTML = `<div class="panel-section-title"><h3>Các thành phần thiết kế</h3><span>${items.length} thành phần</span></div><div class="layer-list">${rows}</div>${addOptionsMarkup()}${selectedItem() ? renderSelectedEditor(selectedItem()) : ''}`;
    body.querySelectorAll('[data-select]').forEach((row) => {
      const choose = () => { state.selectedId = row.dataset.select; renderAll(); };
      row.addEventListener('click', (event) => { if (!event.target.closest('[data-delete]')) choose(); });
      row.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose(); } });
    });
    body.querySelectorAll('[data-delete]').forEach((button) => button.addEventListener('click', (event) => { event.stopPropagation(); deleteItem(button.dataset.delete); }));
    bindAddOptions(body); bindSelectedEditor(body);
  }  function renderSelectedEditor(item) {
    if (item.type === 'text') {
      const colors = PALETTE.map((color) => `<button class="color-chip ${item.color === color ? 'is-current' : ''}" data-color="${color}" style="background:${color}" type="button" title="${color}" aria-label="Chọn màu ${color}"></button>`).join('');
      return `<div class="selected-editor"><div class="panel-section-title"><h3>Chỉnh sửa chữ</h3></div><label class="field-label">Nội dung<input id="editText" value="${escapeHtml(item.text)}" maxlength="80" /></label><div class="field-label"><span>Cỡ chữ</span><div class="range-line"><input id="editSize" type="range" min="34" max="126" value="${item.size || 72}" /><output>${item.size || 72}</output></div></div><div class="field-label"><span>Màu chữ</span><div class="color-line">${colors}</div></div>${rotationControlsMarkup(item)}</div>`;
    }
    const imageWidth = Math.round(itemBounds(ctx, item).width / SAFE.w * 1000) / 10;
    return `<div class="selected-editor"><div class="panel-section-title"><h3>Chỉnh sửa hình</h3></div><p class="image-resize-note">Kéo góc ảnh để đổi kích thước; kéo nút ↻ trên khung để xoay. Giữ Shift để xoay theo từng 15°.</p><label class="field-label">Kích thước<div class="range-line"><input id="editWidth" type="range" min="1" max="100" step="0.1" value="${imageWidth}" /><output>${imageWidth}%</output></div></label><label class="field-label">Độ mờ<div class="range-line"><input id="editOpacity" type="range" min="25" max="100" value="${Math.round((item.opacity == null ? 1 : item.opacity) * 100)}" /><output>${Math.round((item.opacity == null ? 1 : item.opacity) * 100)}%</output></div></label>${rotationControlsMarkup(item)}</div>`;
  }
  function bindSelectedEditor(body) {
    const item = selectedItem(); if (!item) return;
    const text = body.querySelector('#editText');
    if (text) text.addEventListener('input', () => { item.text = text.value; draw(); saveDraft(); });
    const size = body.querySelector('#editSize');
    if (size) size.addEventListener('input', () => { item.size = Number(size.value); size.nextElementSibling.value = size.value; draw(); saveDraft(); });
    body.querySelectorAll('[data-color]').forEach((button) => button.addEventListener('click', () => { item.color = button.dataset.color; renderAll(); saveDraft(); }));
    const width = body.querySelector('#editWidth');
    if (width) width.addEventListener('input', () => {
      setImageWidth(item, Number(width.value));
      const value = Math.round(itemBounds(ctx, item).width / SAFE.w * 1000) / 10;
      width.value = String(value); width.nextElementSibling.value = `${value}%`; draw(); saveDraft();
    });
    const opacity = body.querySelector('#editOpacity');
    if (opacity) opacity.addEventListener('input', () => { item.opacity = Number(opacity.value) / 100; opacity.nextElementSibling.value = `${opacity.value}%`; draw(); saveDraft(); });
    bindRotationControls(body, selectedItem);
  }
  function rotationControlsMarkup(item, targetType = item?.type || 'text') {
    const disabled = item ? '' : ' disabled';
    return `<div class="rotation-setting-row" data-rotation-controls data-rotation-target="${targetType}" role="group" aria-label="Xoay thành phần đang chọn"><label for="editRotationAngle">Góc xoay</label><div class="rotation-controls"><span class="rotation-angle-field"><input id="editRotationAngle" data-rotation-angle type="number" inputmode="decimal" min="0" max="359.999" step="1" value="${normalizeRotation(item?.angle)}" aria-label="Góc xoay, đơn vị độ"${disabled} /><span aria-hidden="true">°</span></span><button data-rotation-step="90" type="button" aria-label="Xoay thêm 90 độ"${disabled}>+90°</button><button data-rotation-reset type="button" aria-label="Đặt góc xoay về 0 độ"${disabled}>Đặt lại</button></div></div>`;
  }
  function syncRotationControls() {
    const body = document.querySelector('#editorBody');
    body?.querySelectorAll('[data-rotation-controls]').forEach((group) => {
      const selected = selectedItem();
      const item = selected && activeItems().includes(selected) && selected.type === group.dataset.rotationTarget ? selected : null;
      const input = group.querySelector('[data-rotation-angle]');
      if (input) {
        input.disabled = !item;
        if (document.activeElement !== input) input.value = String(normalizeRotation(item?.angle));
      }
      group.querySelectorAll('button').forEach((button) => { button.disabled = !item; });
    });
  }
  function bindRotationControls(body, getTarget) {
    const input = body.querySelector('[data-rotation-angle]');
    if (!input) return;
    const commit = (degrees) => {
      const item = getTarget();
      if (!item || item !== selectedItem() || !activeItems().includes(item)) { syncRotationControls(); return; }
      setItemRotation(item, degrees);
      // The focused field must also show the normalized value after committing.
      input.value = String(normalizeRotation(item.angle));
      syncRotationControls();
    };
    input.addEventListener('change', () => {
      if (!input.value.trim() || !Number.isFinite(Number(input.value))) {
        input.value = String(normalizeRotation(getTarget()?.angle)); return;
      }
      commit(Number(input.value));
    });
    body.querySelector('[data-rotation-step]')?.addEventListener('click', () => {
      const item = getTarget(); if (item) commit(normalizeRotation(item.angle) + 90);
    });
    body.querySelector('[data-rotation-reset]')?.addEventListener('click', () => { if (getTarget()) commit(0); });
    syncRotationControls();
  }
  function renderTextPanel(body) {
    const selected = selectedItem();
    let targetItem = selected?.type === 'text' ? selected : null;
    const current = {
      font:targetItem?.font || state.textFont, effect:targetItem?.effect || state.textEffect,
      color:targetItem?.color || state.textColor, size:targetItem?.size || state.textSize,
      letterSpacing:targetItem?.letterSpacing ?? state.textSpacing,
      align:targetItem?.align || state.textAlign, bold:targetItem ? Boolean(targetItem.bold) : state.textBold,
      italic:targetItem ? Boolean(targetItem.italic) : state.textItalic,
      underline:targetItem ? Boolean(targetItem.underline) : state.textUnderline
    };
    const artButtons = TEXT_ART.map(([key, label]) => `<button class="text-art-option ${current.effect === key ? 'is-active' : ''}" data-effect="${key}" type="button" aria-pressed="${current.effect === key}"><span class="art-sample ${key}">TEXT ART</span></button>`).join('');
    const fontButtons = FONT_OPTIONS.map(([font]) => `<button class="font-option ${current.font === font ? 'is-active' : ''}" data-font="${escapeHtml(font)}" type="button" style="font-family:${fontStack(font)}" aria-pressed="${current.font === font}">${escapeHtml(font)}</button>`).join('');
    const colorButtons = PALETTE.map((color) => `<button class="text-color-chip ${current.color.toLowerCase() === color.toLowerCase() ? 'is-current' : ''}" data-text-color="${color}" style="--chip:${color}" type="button" aria-label="Chọn màu ${color}" aria-pressed="${current.color.toLowerCase() === color.toLowerCase()}"></button>`).join('');
    body.innerHTML = `<div class="text-panel">
      <div class="text-layer-toolbar"><label id="textLayerLabel" for="textLayerSelect">Các đoạn chữ</label><button class="text-layer-add" id="addTextLayer" type="button">+ Thêm chữ</button></div>
      <div class="text-layer-picker"><select id="textLayerSelect" aria-labelledby="textLayerLabel"></select><button class="text-layer-delete" id="deleteTextLayer" type="button" aria-label="Xóa đoạn chữ đang chọn">Xóa</button></div>
      <textarea id="textInput" class="text-entry text-area" maxlength="120" placeholder="Nhập chữ của bạn" aria-label="Nhập chữ để khắc">${escapeHtml(targetItem?.text || '')}</textarea>
      <div class="text-art-grid" role="group" aria-label="Kiểu chữ nghệ thuật">${artButtons}</div>
      <div class="text-heading-row"><span>Phông chữ</span><span id="currentFontName">${escapeHtml(current.font)}</span></div>
      <div class="font-list" id="fontList" role="listbox" aria-label="Chọn phông chữ">${fontButtons}</div>
      <div class="text-setting-row format-row"><span>Kiểu</span><div class="format-buttons">
        <button class="format-button ${current.bold ? 'is-active' : ''}" data-format="bold" type="button" aria-label="Đậm" aria-pressed="${current.bold}"><b>B</b></button>
        <button class="format-button ${current.italic ? 'is-active' : ''}" data-format="italic" type="button" aria-label="Nghiêng" aria-pressed="${current.italic}"><i>I</i></button>
        <button class="format-button ${current.underline ? 'is-active' : ''}" data-format="underline" type="button" aria-label="Gạch chân" aria-pressed="${current.underline}"><u>U</u></button>
      </div></div>
      <div class="text-setting-row color-row"><span>Màu</span><div class="text-color-controls"><div class="text-palette">${colorButtons}</div><label class="custom-color-wrap" title="Màu tùy chỉnh"><input id="customTextColor" type="color" value="${current.color}" aria-label="Chọn màu tùy chỉnh" /></label></div></div>
      <div class="text-setting-row range-setting"><label for="textSize">Cỡ chữ</label><input id="textSize" type="range" min="24" max="150" value="${current.size}" /><output id="textSizeValue">${current.size}</output></div>
      <div class="text-setting-row range-setting"><label for="textSpacing">Giãn chữ</label><input id="textSpacing" type="range" min="0" max="20" value="${current.letterSpacing}" /><output id="textSpacingValue">${current.letterSpacing}</output></div>
      <div class="text-setting-row align-row"><span>Căn lề</span><div class="align-buttons">
        <button class="align-button ${current.align === 'left' ? 'is-active' : ''}" data-align="left" type="button" aria-label="Căn trái" aria-pressed="${current.align === 'left'}">☰</button>
        <button class="align-button ${current.align === 'center' ? 'is-active' : ''}" data-align="center" type="button" aria-label="Căn giữa" aria-pressed="${current.align === 'center'}">☰</button>
        <button class="align-button ${current.align === 'right' ? 'is-active' : ''}" data-align="right" type="button" aria-label="Căn phải" aria-pressed="${current.align === 'right'}">☰</button>
      </div></div>
      ${rotationControlsMarkup(targetItem, 'text')}
      <p class="text-live-note">Bấm Thêm chữ để tạo đoạn riêng. Chọn một đoạn trong danh sách hoặc trên sản phẩm để chỉnh sửa; kéo chữ để đổi vị trí.</p>
    </div>`;
    const input = body.querySelector('#textInput');
    const layerSelect = body.querySelector('#textLayerSelect');
    function refreshTextLayers() {
      const layers = activeItems().filter((item) => item.type === 'text');
      body.querySelector('#textLayerLabel').textContent = `Các đoạn chữ (${layers.length})`;
      layerSelect.innerHTML = '<option value="">Đoạn chữ mới</option>' + layers.map((item, index) => {
        const label = (item.text || '').replace(/\s+/g, ' ').trim();
        return `<option value="${escapeHtml(item.id)}">${index + 1}. ${escapeHtml(label ? label.slice(0, 48) : 'Chữ trống')}</option>`;
      }).join('');
      layerSelect.value = targetItem?.id || '';
      body.querySelector('#deleteTextLayer').disabled = !targetItem;
      syncRotationControls();
    }
    body.querySelector('#addTextLayer').addEventListener('click', startNewText);
    body.querySelector('#deleteTextLayer').addEventListener('click', () => { if (targetItem) deleteItem(targetItem.id); });
    layerSelect.addEventListener('change', () => {
      if (!layerSelect.value) { startNewText(); return; }
      const item = activeItems().find((layer) => layer.id === layerSelect.value && layer.type === 'text');
      if (!item) return;
      state.selectedId = item.id; renderAll();
      document.querySelector('#textInput')?.focus();
    });
    refreshTextLayers();
    bindRotationControls(body, () => targetItem);
    function createTextLayerIfNeeded() {
      if (targetItem || !input.value.trim()) return;
      pushHistory();
      const textPositions = [50, 65, 35, 80, 20, 90, 10];
      const textCount = activeItems().filter((item) => item.type === 'text').length;
      targetItem = { id:makeId(), type:'text', x:50, y:textPositions[textCount % textPositions.length], width:78, height:12, text:'', font:current.font, effect:current.effect, color:current.color, size:current.size, letterSpacing:current.letterSpacing, align:current.align, bold:current.bold, italic:current.italic, underline:current.underline };
      activeItems().push(targetItem); state.selectedId = targetItem.id;
    }
    function applySetting(key, value) {
      current[key] = value;
      const stateKey = { font:'textFont', effect:'textEffect', color:'textColor', size:'textSize', letterSpacing:'textSpacing', align:'textAlign', bold:'textBold', italic:'textItalic', underline:'textUnderline' }[key];
      if (stateKey) state[stateKey] = value;
      createTextLayerIfNeeded();
      if (targetItem) { targetItem[key] = value; targetItem.text = input.value; }
      refreshTextLayers(); draw(); saveDraft();
    }
    input.addEventListener('input', () => { createTextLayerIfNeeded(); if (targetItem) targetItem.text = input.value; refreshTextLayers(); draw(); saveDraft(); });
    body.querySelectorAll('[data-effect]').forEach((button) => button.addEventListener('click', () => {
      applySetting('effect', button.dataset.effect);
      body.querySelectorAll('[data-effect]').forEach((option) => { option.classList.toggle('is-active', option === button); option.setAttribute('aria-pressed', String(option === button)); });
    }));
    body.querySelectorAll('[data-font]').forEach((button) => button.addEventListener('click', () => {
      applySetting('font', button.dataset.font); body.querySelector('#currentFontName').textContent = button.dataset.font;
      body.querySelectorAll('[data-font]').forEach((option) => { option.classList.toggle('is-active', option === button); option.setAttribute('aria-pressed', String(option === button)); });
    }));
    body.querySelectorAll('[data-text-color]').forEach((button) => button.addEventListener('click', () => {
      applySetting('color', button.dataset.textColor);
      body.querySelectorAll('[data-text-color]').forEach((option) => { option.classList.toggle('is-current', option === button); option.setAttribute('aria-pressed', String(option === button)); });
      body.querySelector('#customTextColor').value = button.dataset.textColor;
    }));
    body.querySelector('#customTextColor').addEventListener('input', (event) => {
      applySetting('color', event.target.value);
      body.querySelectorAll('[data-text-color]').forEach((option) => { option.classList.toggle('is-current', option.dataset.textColor.toLowerCase() === event.target.value.toLowerCase()); option.setAttribute('aria-pressed', String(option.dataset.textColor.toLowerCase() === event.target.value.toLowerCase())); });
    });
    body.querySelector('#textSize').addEventListener('input', (event) => { applySetting('size', Number(event.target.value)); body.querySelector('#textSizeValue').value = event.target.value; });
    body.querySelector('#textSpacing').addEventListener('input', (event) => { applySetting('letterSpacing', Number(event.target.value)); body.querySelector('#textSpacingValue').value = event.target.value; });
    body.querySelectorAll('[data-format]').forEach((button) => button.addEventListener('click', () => {
      const key = button.dataset.format; applySetting(key, !current[key]);
      button.classList.toggle('is-active', current[key]); button.setAttribute('aria-pressed', String(current[key]));
    }));
    body.querySelectorAll('[data-align]').forEach((button) => button.addEventListener('click', () => {
      applySetting('align', button.dataset.align);
      body.querySelectorAll('[data-align]').forEach((option) => { option.classList.toggle('is-active', option === button); option.setAttribute('aria-pressed', String(option === button)); });
    }));
  }  function renderUploadPanel(body) {
    body.innerHTML = `<div class="upload-panel"><h3>Tải hình ảnh của bạn</h3><p class="panel-description">Thêm logo, hình kỷ niệm hoặc nét vẽ riêng để tạo thiết kế độc đáo.</p><input id="imageInput" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" multiple hidden /><div class="dropzone" id="dropzone"><div class="upload-symbol" aria-hidden="true">↑</div><strong>Kéo thả hình ảnh vào đây</strong><span>PNG, JPG, WEBP hoặc SVG · tối đa 4 MB mỗi ảnh</span><button id="chooseImages" type="button">Chọn tệp từ thiết bị</button></div><div class="upload-tip">Dùng ảnh rõ nét, nền trong suốt sẽ cho kết quả khắc đẹp hơn. Tối đa 10 hình trên mỗi mặt sản phẩm.</div></div>`;
    const input = body.querySelector('#imageInput'); const zone = body.querySelector('#dropzone');
    body.querySelector('#chooseImages').addEventListener('click', () => input.click());
    input.addEventListener('change', () => { Array.from(input.files || []).forEach(addUploadedFile); input.value = ''; });
    zone.addEventListener('dragover', (event) => { event.preventDefault(); zone.classList.add('drag-over'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('drag-over'));
    zone.addEventListener('drop', (event) => { event.preventDefault(); zone.classList.remove('drag-over'); Array.from(event.dataTransfer.files || []).forEach(addUploadedFile); });
  }
  function addUploadedFile(file) {
    if (!file.type.startsWith('image/')) { showToast('Tệp này không phải hình ảnh.'); return; }
    if (file.size > 4 * 1024 * 1024) { showToast('Mỗi hình ảnh cần nhỏ hơn 4 MB.'); return; }
    if (activeItems().filter((item) => item.type === 'image').length >= 10) { showToast('Mỗi mặt sản phẩm có thể dùng tối đa 10 hình ảnh.'); return; }
    const reader = new FileReader();
    reader.onload = () => addItem({ type:'image', name:file.name.replace(/\.[^.]+$/, '') || 'Hình tải lên', src:String(reader.result), width:34, height:26 });
    reader.onerror = () => showToast('Không đọc được tệp hình ảnh này.');
    reader.readAsDataURL(file);
  }
  function renderGalleryPanel(body) {
    body.innerHTML = `<div class="gallery-panel"><h3>Chọn hình trang trí</h3><p class="panel-description">Thêm một biểu tượng đơn giản rồi tùy chỉnh kích thước và vị trí.</p><div class="gallery-grid">${gallery.map((item) => `<button class="gallery-card" data-symbol="${item.key}" type="button" aria-label="Thêm hình ${item.name}">${iconSvg(item.key)}</button>`).join('')}</div><div class="gallery-grid-labels">${gallery.map((item) => `<p class="gallery-name">${item.name}</p>`).join('')}</div><div class="tip-box">Hình trang trí được tạo dạng vector để giữ nét rõ khi phóng to.</div></div>`;
    body.querySelectorAll('[data-symbol]').forEach((button) => button.addEventListener('click', () => {
      const selected = gallery.find((item) => item.key === button.dataset.symbol);
      const svg = iconSvg(selected.key, '#34271b').replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ');
      addItem({ type:'image', name:selected.name, src:`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, width:28, height:22 });
    }));
  }

  const geometricShapes = [
    { key:'circle', name:'Hình tròn', markup:'<circle cx="50" cy="50" r="35"/>' },
    { key:'square', name:'Hình vuông', markup:'<rect x="16" y="16" width="68" height="68" rx="5"/>' },
    { key:'diamond', name:'Hình thoi', markup:'<path d="M50 8 91 50 50 92 9 50Z"/>' },
    { key:'triangle', name:'Tam giác', markup:'<path d="M50 9 94 88H6Z"/>' }
  ];
  function renderShapesPanel(body) {
    body.innerHTML = `<div class="gallery-panel"><h3>Chọn hình khối</h3><p class="panel-description">Thêm hình cơ bản vào vùng khắc rồi kéo để đặt vị trí.</p><div class="shape-grid">${geometricShapes.map((shape) => `<button class="shape-card" data-shape="${shape.key}" type="button" aria-label="Thêm ${shape.name}"><svg viewBox="0 0 100 100" aria-hidden="true" fill="#34271b" stroke="#be9a65" stroke-width="2">${shape.markup}</svg></button>`).join('')}</div><div class="shape-labels">${geometricShapes.map((shape) => `<p class="shape-label">${shape.name}</p>`).join('')}</div></div>`;
    body.querySelectorAll('[data-shape]').forEach((button) => button.addEventListener('click', () => {
      const shape = geometricShapes.find((item) => item.key === button.dataset.shape);
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="#34271b">${shape.markup}</svg>`;
      addItem({ type:'image', name:shape.name, src:`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, width:24, height:20 });
    }));
  }

  function pointerPoint(event) {
    const rect = canvas.getBoundingClientRect();
    return { x:(event.clientX - rect.left) * W / rect.width, y:(event.clientY - rect.top) * H / rect.height };
  }
  function imageScaleLimits(box) {
    const max = Math.min(SAFE.w / box.width, SAFE.h / box.height);
    return { min:Math.min(max, 24 / Math.max(box.width, box.height)), max };
  }
  function setImageWidth(item, percent) {
    const box = itemBounds(ctx, item); const limits = imageScaleLimits(box);
    const scale = Math.max(limits.min, Math.min(limits.max, SAFE.w * percent / 100 / box.width));
    item.width = box.width * scale / SAFE.w * 100;
    item.height = box.height * scale / SAFE.h * 100;
  }
  function hitResizeHandle(point, pointerType = 'mouse') {
    const item = selectedItem();
    if (item?.type !== 'image') return null;
    const units = canvasUnitsPerPixel(); const radius = pointerType === 'touch' ? 20 : 12;
    let nearest = null; let distance = Infinity;
    selectionGeometry(ctx, item).corners.forEach((corner) => {
      const current = Math.hypot((point.x - corner.x) / units.x, (point.y - corner.y) / units.y);
      if (current <= radius && current < distance) { nearest = corner; distance = current; }
    });
    return nearest;
  }
  function hitRotationHandle(point, pointerType = 'mouse') {
    const item = selectedItem();
    if (!item) return null;
    const handle = selectionGeometry(ctx, item).rotation;
    const units = canvasUnitsPerPixel(); const radius = pointerType === 'touch' ? 20 : 12;
    return Math.hypot((point.x - handle.x) / units.x, (point.y - handle.y) / units.y) <= radius ? handle : null;
  }
  function imageResizeGeometry(action, point) {
    const box = action.box;
    const center = { x:box.centerX, y:box.centerY };
    const localPoint = rotatePoint(point, center, -action.angle);
    const localStart = rotatePoint(action.startPoint, center, -action.angle);
    const projectedWidth = box.width + action.sx * (localPoint.x - localStart.x);
    const projectedHeight = box.height + action.sy * (localPoint.y - localStart.y);
    const requestedScale = (projectedWidth * box.width + projectedHeight * box.height) / (box.width * box.width + box.height * box.height);
    const limits = imageScaleLimits(box);
    const scale = Math.max(limits.min, Math.min(limits.max, requestedScale));
    const width = box.width * scale; const height = box.height * scale;
    const offset = rotatePoint({ x:action.sx * width / 2, y:action.sy * height / 2 }, { x:0, y:0 }, action.angle);
    return {
      x:(action.anchorX + offset.x - SAFE.x) / SAFE.w * 100,
      y:(action.anchorY + offset.y - SAFE.y) / SAFE.h * 100,
      width:width / SAFE.w * 100, height:height / SAFE.h * 100
    };
  }
  function rotationGeometry(action, point, snap = false) {
    const pointerAngle = Math.atan2(point.y - action.centerY, point.x - action.centerX) * 180 / Math.PI;
    let delta = pointerAngle - action.pointerAngle;
    if (delta > 180) delta -= 360;
    else if (delta < -180) delta += 360;
    action.pointerAngle = pointerAngle;
    action.angleDelta += delta;
    let angle = action.startAngle + action.angleDelta;
    if (snap) angle = Math.round(angle / 15) * 15;
    return { angle:normalizeRotation(angle) };
  }
  function applyPointerGeometry(item, geometry, action) {
    const changed = Object.entries(geometry).some(([key, value]) => Math.abs((key === 'angle' ? normalizeRotation(item.angle) : item[key]) - value) > 0.000001);
    if (!changed) return;
    if (!action.changed) { pushHistory(); action.changed = true; }
    Object.assign(item, geometry); draw();
  }
  function hitTest(point) {
    for (let index = activeItems().length - 1; index >= 0; index--) {
      const item = activeItems()[index]; const box = itemBounds(ctx, item); const padding = item.type === 'text' ? 16 : 8;
      const local = rotatePoint(point, { x:box.centerX, y:box.centerY }, -normalizeRotation(item.angle));
      if (local.x >= box.x - padding && local.x <= box.x + box.width + padding && local.y >= box.y - padding && local.y <= box.y + box.height + padding) return item;
    }
    return null;
  }
  function handleCanvasPointerDown(event) {
    if (state.dragging || (event.button !== undefined && event.button !== 0)) return;
    canvas.focus?.({ preventScroll:true });
    const point = pointerPoint(event); const rotation = hitRotationHandle(point, event.pointerType);
    if (rotation) {
      const item = selectedItem(); const box = itemBounds(ctx, item);
      state.dragging = {
        mode:'rotate', id:item.id, pointerId:event.pointerId, face:state.face, changed:false,
        centerX:box.centerX, centerY:box.centerY, startPoint:point,
        startAngle:normalizeRotation(item.angle), angleDelta:0,
        pointerAngle:Math.atan2(point.y - box.centerY, point.x - box.centerX) * 180 / Math.PI
      };
      canvas.setPointerCapture(event.pointerId); canvas.style.cursor = 'grabbing'; event.preventDefault();
      return;
    }
    const handle = hitResizeHandle(point, event.pointerType);
    if (handle) {
      const item = selectedItem(); const box = itemBounds(ctx, item);
      const angle = normalizeRotation(item.angle);
      const anchor = rotatePoint({ x:box.centerX - handle.sx * box.width / 2, y:box.centerY - handle.sy * box.height / 2 }, { x:box.centerX, y:box.centerY }, angle);
      state.dragging = {
        mode:'resize', id:item.id, pointerId:event.pointerId, face:state.face, changed:false,
        box, startPoint:point, sx:handle.sx, sy:handle.sy, angle,
        anchorX:anchor.x, anchorY:anchor.y
      };
      canvas.setPointerCapture(event.pointerId); canvas.style.cursor = handle.cursor; event.preventDefault();
      return;
    }
    const item = hitTest(point);
    if (item) {
      state.selectedId = item.id;
      const box = itemBounds(ctx, item);
      state.dragging = { mode:'move', id:item.id, pointerId:event.pointerId, face:state.face, changed:false, dx:(box.anchorX ?? box.centerX) - point.x, dy:box.centerY - point.y };
      canvas.setPointerCapture(event.pointerId); canvas.style.cursor = 'grabbing'; renderPanel(); draw(); event.preventDefault();
    } else {
      state.selectedId = null; renderPanel(); draw();
    }
  }
  function handleCanvasPointerMove(event) {
    const point = pointerPoint(event);
    const action = state.dragging;
    if (!action) {
      const rotation = hitRotationHandle(point, event.pointerType);
      const handle = hitResizeHandle(point, event.pointerType);
      canvas.style.cursor = rotation ? 'grab' : handle ? handle.cursor : hitTest(point) ? 'grab' : 'crosshair';
      return;
    }
    if (event.pointerId !== action.pointerId || state.face !== action.face) return;
    const item = activeItems().find((layer) => layer.id === action.id); if (!item) return;
    if (action.mode === 'rotate') {
      const units = canvasUnitsPerPixel();
      if (Math.hypot((point.x - action.centerX) / units.x, (point.y - action.centerY) / units.y) < 2) return;
      if (!action.changed && !event.shiftKey && Math.hypot((point.x - action.startPoint.x) / units.x, (point.y - action.startPoint.y) / units.y) < .5) return;
      applyPointerGeometry(item, rotationGeometry(action, point, event.shiftKey), action);
    } else if (action.mode === 'resize') {
      const units = canvasUnitsPerPixel();
      if (!action.changed && Math.hypot((point.x - action.startPoint.x) / units.x, (point.y - action.startPoint.y) / units.y) < .5) return;
      applyPointerGeometry(item, imageResizeGeometry(action, point), action);
    } else {
      applyPointerGeometry(item, {
        x:Math.max(2, Math.min(98, ((point.x + action.dx - SAFE.x) / SAFE.w) * 100)),
        y:Math.max(2, Math.min(98, ((point.y + action.dy - SAFE.y) / SAFE.h) * 100))
      }, action);
    }
  }
  function stopPointerAction(event) {
    const action = state.dragging;
    if (!action || (event?.pointerId !== undefined && event.pointerId !== action.pointerId)) return;
    state.dragging = null;
    if (canvas.hasPointerCapture?.(action.pointerId)) canvas.releasePointerCapture(action.pointerId);
    canvas.style.cursor = 'grab'; renderPanel();
    if (action.changed) saveDraft();
  }
  canvas.addEventListener('pointerdown', handleCanvasPointerDown);
  canvas.addEventListener('pointermove', handleCanvasPointerMove);
  canvas.addEventListener('pointerup', stopPointerAction);
  canvas.addEventListener('pointercancel', stopPointerAction);
  canvas.addEventListener('lostpointercapture', stopPointerAction);

  function showToast(message) {
    const toast = document.querySelector('#toast'); toast.textContent = message; toast.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove('show'), 2800);
  }
  function setFace(face) { stopPointerAction(); state.face = face; state.selectedId = state.faces[face].length ? state.faces[face][state.faces[face].length - 1].id : null; renderAll(); }
  function setTab(tab) { state.tab = tab; state.addMenuOpen = false; renderAll(); }
  function setFinish(finish) {
    if (PRODUCT?.isProduct) return;
    if (!Object.hasOwn(FINISHES, finish) || state.finish === finish) return;
    stopPointerAction(); pushHistory(); state.finish = finish;
    renderAll(); saveDraft();
  }
  function startNewText() {
    state.selectedId = null; state.tab = 'text'; state.addMenuOpen = false;
    renderAll();
    document.querySelector('#textInput')?.focus();
  }

  function ensureImages(face) {
    return Promise.all([PRODUCT?.ensureReady(), ...state.faces[face].filter((item) => item.type === 'image').map((item) => new Promise((resolve) => {
      const image = getImage(item.src);
      if (image.complete && image.naturalWidth) return resolve();
      const finish = () => {
        image.removeEventListener('load', finish);
        image.removeEventListener('error', finish);
        resolve();
      };
      image.addEventListener('load', finish, { once: true });
      image.addEventListener('error', finish, { once: true });
      if (image.complete) finish();
    }))]);
  }
  async function exportFace(face) {
    await ensureImages(face);
    const exportCanvas = document.createElement('canvas'); exportCanvas.width = W; exportCanvas.height = H;
    const exportContext = exportCanvas.getContext('2d');
    try {
      productBase(exportContext, face, false); drawItems(exportContext, face, null);
      const dataUrl = exportCanvas.toDataURL('image/png');
      return new Promise((resolve, reject) => exportCanvas.toBlob((blob) => blob ? resolve({ blob, dataUrl }) : reject(new Error('IMAGE_EXPORT_FAILED')), 'image/png'));
    } finally { if (PRODUCT?.isProduct) Object.assign(SAFE, PRODUCT.bounds(state.face)); }
  }
  function downloadBlob(blob, name) {
    if (!blob) return;
    const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = name;
    document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  function renderFaceDataUrl(face) {
    if (PRODUCT?.isProduct && !PRODUCT.ready()) throw new Error('PRODUCT_PHOTOS_UNAVAILABLE');
    const exportCanvas = document.createElement('canvas'); exportCanvas.width = W; exportCanvas.height = H;
    const context = exportCanvas.getContext('2d');
    if (!context) throw new Error('Could not create the design image.');
    try {
      productBase(context, face, false); drawItems(context, face, null);
      return exportCanvas.toDataURL('image/png');
    } finally { if (PRODUCT?.isProduct) Object.assign(SAFE, PRODUCT.bounds(state.face)); }
  }
  function dataUrlBytes(dataUrl) {
    const binary = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  function crc32(bytes) {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let value = n;
      for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
      table[n] = value >>> 0;
    }
    let checksum = 0xffffffff;
    for (const byte of bytes) checksum = table[(checksum ^ byte) & 0xff] ^ (checksum >>> 8);
    return (checksum ^ 0xffffffff) >>> 0;
  }
  function createStoredZip(entries) {
    const encoder = new TextEncoder(); const localParts = []; const centralParts = [];
    let localOffset = 0;
    entries.forEach(({ name, bytes }) => {
      const filename = encoder.encode(name); const checksum = crc32(bytes);
      const localHeader = new Uint8Array(30 + filename.length); const localView = new DataView(localHeader.buffer);
      localView.setUint32(0, 0x04034b50, true); localView.setUint16(4, 20, true); localView.setUint16(6, 0x0800, true);
      localView.setUint16(8, 0, true); localView.setUint16(10, 0, true); localView.setUint16(12, 0x21, true);
      localView.setUint32(14, checksum, true); localView.setUint32(18, bytes.length, true); localView.setUint32(22, bytes.length, true);
      localView.setUint16(26, filename.length, true); localView.setUint16(28, 0, true); localHeader.set(filename, 30);
      localParts.push(localHeader, bytes);

      const centralHeader = new Uint8Array(46 + filename.length); const centralView = new DataView(centralHeader.buffer);
      centralView.setUint32(0, 0x02014b50, true); centralView.setUint16(4, 20, true); centralView.setUint16(6, 20, true);
      centralView.setUint16(8, 0x0800, true); centralView.setUint16(10, 0, true); centralView.setUint16(12, 0, true);
      centralView.setUint16(14, 0x21, true); centralView.setUint32(16, checksum, true);
      centralView.setUint32(20, bytes.length, true); centralView.setUint32(24, bytes.length, true);
      centralView.setUint16(28, filename.length, true); centralView.setUint16(30, 0, true); centralView.setUint16(32, 0, true);
      centralView.setUint16(34, 0, true); centralView.setUint16(36, 0, true); centralView.setUint32(38, 0, true);
      centralView.setUint32(42, localOffset, true); centralHeader.set(filename, 46); centralParts.push(centralHeader);
      localOffset += localHeader.length + bytes.length;
    });
    const centralOffset = localOffset; const centralSize = centralParts.reduce((total, part) => total + part.length, 0);
    const endRecord = new Uint8Array(22); const endView = new DataView(endRecord.buffer);
    endView.setUint32(0, 0x06054b50, true); endView.setUint16(4, 0, true); endView.setUint16(6, 0, true);
    endView.setUint16(8, entries.length, true); endView.setUint16(10, entries.length, true);
    endView.setUint32(12, centralSize, true); endView.setUint32(16, centralOffset, true); endView.setUint16(20, 0, true);
    return new Blob([...localParts, ...centralParts, endRecord], { type: 'application/zip' });
  }
  async function downloadBothFaces() {
    try {
      await Promise.all([ensureImages('front'), ensureImages('back')]);
      const front = dataUrlBytes(renderFaceDataUrl('front'));
      const back = dataUrlBytes(renderFaceDataUrl('back'));
      const archive = createStoredZip([
        { name: `thiet-ke-${PRODUCT?.filename || 'classic'}-mat-truoc.png`, bytes: front },
        { name: `thiet-ke-${PRODUCT?.filename || 'classic'}-mat-sau.png`, bytes: back }
      ]);
      downloadBlob(archive, `thiet-ke-${PRODUCT?.filename || 'classic'}-hai-mat.zip`);
      showToast('Đang tải file ZIP gồm hai ảnh PNG.');
    } catch (error) {
      console.error('Could not download both design faces', error);
      showToast(error.message === 'PRODUCT_PHOTOS_UNAVAILABLE' ? 'Cần đủ ảnh sản phẩm hai mặt trước khi tải thiết kế.' : 'Không tạo được file tải xuống. Vui lòng thử lại.');
    }
  }
  async function combineDesignBlobs(frontBlob, backBlob) {
    const loadImage = (blob) => new Promise((resolve, reject) => {
      const image = new Image(); const objectUrl = URL.createObjectURL(blob);
      image.onload = () => { URL.revokeObjectURL(objectUrl); resolve(image); };
      image.onerror = () => { URL.revokeObjectURL(objectUrl); reject(new Error('Could not prepare the combined design image.')); };
      image.src = objectUrl;
    });
    const [frontImage, backImage] = await Promise.all([loadImage(frontBlob), loadImage(backBlob)]);
    const output = document.createElement('canvas'); output.width = W * 2 + 24; output.height = H + 68;
    const context = output.getContext('2d');
    if (!context) throw new Error('Could not create the combined design image.');
    context.fillStyle = '#ffffff'; context.fillRect(0, 0, output.width, output.height);
    context.fillStyle = '#34414c'; context.font = '600 26px Arial, sans-serif'; context.textAlign = 'center'; context.textBaseline = 'middle';
    context.fillText('Mặt trước', W / 2, 34); context.fillText('Mặt sau', W + 24 + W / 2, 34);
    context.drawImage(frontImage, 0, 68, W, H); context.drawImage(backImage, W + 24, 68, W, H);
    return new Promise((resolve, reject) => output.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Could not export the combined design image.')), 'image/png'));
  }
  function submitFormSubmitRequest(form, payload, attachmentBlob) {
    const requestId = Date.now() + '-' + Math.random().toString(36).slice(2);
    const temporaryFields = [];
    const originalAttributes = ['action', 'method', 'enctype', 'target'].map((name) => [name, form.getAttribute(name)]);
    const addField = (name, value) => {
      const input = document.createElement('input'); input.type = 'hidden'; input.name = name; input.value = value;
      form.append(input); temporaryFields.push(input);
    };
    const addFile = (name, blob, filename) => {
      if (!blob || typeof DataTransfer === 'undefined') throw new Error('This browser cannot attach the exported PNG images.');
      const input = document.createElement('input'); input.type = 'file'; input.name = name; input.tabIndex = -1; input.setAttribute('aria-hidden', 'true');
      input.style.cssText = 'position:fixed;left:-10000px;width:1px;height:1px;opacity:0;pointer-events:none';
      form.append(input); temporaryFields.push(input);
      const transfer = new DataTransfer(); transfer.items.add(new File([blob], filename, { type: 'image/png' }));
      input.files = transfer.files;
    };

    try {
      addField('email', payload.contact.includes('@') ? payload.contact : '');
      addField('product', payload.product);
      addField('_subject', `Yêu cầu thiết kế ${payload.product} - ${payload.name}`);
      addField('_template', 'table');
      addField('_url', window.location.href);
      const nextUrl = new URL('/submit-complete.html', window.location.origin);
      nextUrl.searchParams.set('request', requestId);
      nextUrl.searchParams.set('product', PRODUCT?.id || 'classic');
      addField('_next', nextUrl.href);
      addFile('attachment', attachmentBlob, `thiet-ke-${PRODUCT?.filename || 'classic'}-hai-mat.png`);
      const attachedFile = new FormData(form).get('attachment');
      if (!(attachedFile instanceof File) || attachedFile.size !== attachmentBlob.size) throw new Error('The exported design file could not be added to the form.');
      form.action = SUBMISSION_ENDPOINT; form.method = 'POST'; form.enctype = 'multipart/form-data'; form.target = '_self';
      form.submit();
    } catch (error) {
      temporaryFields.forEach((field) => field.remove());
      originalAttributes.forEach(([name, value]) => value === null ? form.removeAttribute(name) : form.setAttribute(name, value));
      throw error;
    }
  }
  async function openPreview() {
    const modal = document.querySelector('#previewModal'); const area = document.querySelector('#previewExports');
    area.innerHTML = '<p class="panel-description">Đang tạo ảnh xem trước…</p>'; modal.hidden = false;
    try {
      const [front, back] = await Promise.all([exportFace('front'), exportFace('back')]);
      area.innerHTML = `<div class="preview-face"><img alt="Thiết kế mặt trước" src="${front.dataUrl}" /><strong>Mặt trước</strong></div><div class="preview-face"><img alt="Thiết kế mặt sau" src="${back.dataUrl}" /><strong>Mặt sau</strong></div>`;
      document.querySelector('#downloadDesign').onclick = downloadBothFaces;
    } catch (_) { area.textContent = 'Chưa tạo được ảnh xem trước. Vui lòng kiểm tra ảnh sản phẩm rồi thử lại.'; }
  }
  function openSubmit() {
    if (PRODUCT?.isProduct && !PRODUCT.ready()) { showToast('Cần đủ ảnh sản phẩm hai mặt trước khi gửi thiết kế.'); return; }
    document.querySelector('#submitModal').hidden = false;
    document.querySelector('#formFeedback').textContent = '';
    document.querySelector('#manualExport').hidden = Boolean(SUBMISSION_ENDPOINT);
  }
  document.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', () => { document.getElementById(button.dataset.close).hidden = true; }));
  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => backdrop.addEventListener('click', (event) => { if (event.target === backdrop) backdrop.hidden = true; }));
  function isEditingTarget(target) {
    return Boolean(target && (target.isContentEditable
      || target.closest?.('input, textarea, select, [role="textbox"], [contenteditable]:not([contenteditable="false"])')));
  }
  function handleEditorKeyDown(event) {
    if (event.key === 'Escape') {
      document.querySelectorAll('.modal-backdrop').forEach((modal) => { modal.hidden = true; }); return;
    }
    if (event.key !== 'Delete' || event.defaultPrevented || event.repeat || event.isComposing
      || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (isEditingTarget(document.activeElement) || isEditingTarget(event.target)
      || (event.composedPath?.() || []).some(isEditingTarget)) return;
    if (document.querySelector('.modal-backdrop:not([hidden]), dialog[open]')) return;
    const item = selectedItem();
    if (!item) return;
    event.preventDefault();
    if (state.dragging) stopPointerAction();
    deleteItem(item.id);
  }
  document.addEventListener('keydown', handleEditorKeyDown);
  document.querySelector('#openPreview').addEventListener('click', openPreview);
  document.querySelector('#downloadFaces').addEventListener('click', downloadBothFaces);
  document.querySelector('#openSubmit').addEventListener('click', openSubmit);
  document.querySelector('#previewSubmit').addEventListener('click', () => { document.querySelector('#previewModal').hidden = true; openSubmit(); });
  document.querySelector('#manualExport').addEventListener('click', downloadBothFaces);
  document.querySelector('#undoButton').addEventListener('click', undo);
  document.querySelector('#redoButton').addEventListener('click', redo);
  document.querySelector('#zoomIn').addEventListener('click', () => { state.zoom = Math.min(1.18, state.zoom + .06); renderAll(); });
  document.querySelector('#zoomOut').addEventListener('click', () => { state.zoom = Math.max(.82, state.zoom - .06); renderAll(); });
  document.querySelector('#resetDesign').addEventListener('click', () => {
    if (!activeItems().length) { showToast('Mặt này chưa có thành phần nào.'); return; }
    pushHistory(); state.faces[state.face] = []; state.selectedId = null; renderAll(); saveDraft(); showToast('Đã xóa thiết kế trên mặt này.');
  });
  document.querySelector('#moreOptions').addEventListener('click', () => showToast('Chọn thành phần trên sản phẩm để chỉnh sửa.'));
  document.querySelectorAll('.face-option').forEach((button) => button.addEventListener('click', () => setFace(button.dataset.face)));
  document.querySelectorAll('.rail-tab').forEach((button) => button.addEventListener('click', () => setTab(button.dataset.tab)));
  document.querySelectorAll('[data-finish]').forEach((button) => button.addEventListener('click', () => setFinish(button.dataset.finish)));

  function buildSubmissionPayload(formData, frontDesign, backDesign) {
    return {
      name:String(formData.get('name') || '').trim(), contact:String(formData.get('contact') || '').trim(),
      email:String(formData.get('contact') || '').trim().toLowerCase(), phone:String(formData.get('phone') || '').trim(),
      note:String(formData.get('note') || '').trim(), product:PRODUCT?.name || 'Classic',
      productId:PRODUCT?.id || 'classic', productCode:PRODUCT?.code || '',
      designs:{ front:frontDesign.dataUrl, back:backDesign.dataUrl }
    };
  }
  document.querySelector('#submitForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget; if (!form.reportValidity()) return;
    const button = document.querySelector('#submitFormButton'); const feedback = document.querySelector('#formFeedback');
    if (button.disabled) return;
    if (PRODUCT?.isProduct && !PRODUCT.ready()) { feedback.textContent = 'Cần đủ ảnh sản phẩm hai mặt trước khi gửi thiết kế.'; return; }
    button.disabled = true; button.textContent = 'Đang gửi…'; feedback.classList.remove('is-success');
    try {
      const destination = await window.DesignIntake.resolveEndpoint(window.CUSTOMIZER_CONFIG || {});
      const formData = new FormData(form);
      const [frontDesign, backDesign] = await Promise.all([exportFace('front'), exportFace('back')]);
      const payload = buildSubmissionPayload(formData, frontDesign, backDesign);
      if (!destination.endpoint) {
        feedback.textContent = 'Email/Drive nhận đơn chưa được kết nối. Thiết kế chưa được gửi; hãy dùng “Tải ảnh PNG” để lưu bản thiết kế.';
        feedback.classList.remove('is-success');
        return;
      }
      let receivedRequestId = '';
      if (destination.google) {
        const result = await window.DesignIntake.sendGoogle(destination.endpoint, payload);
        receivedRequestId = result.requestId;
      } else if (/^https:\/\/formsubmit\.co\//i.test(destination.endpoint)) {
        if (!frontDesign.blob || !backDesign.blob) throw new Error('Could not export design images');
        const combinedDesign = await combineDesignBlobs(frontDesign.blob, backDesign.blob);
        if (combinedDesign.size > 10 * 1024 * 1024) throw new Error('Design images exceed the 10 MB attachment limit');
        await saveDraftNow();
        submitFormSubmitRequest(form, payload, combinedDesign);
        return;
      } else {
        const response = await fetch(destination.endpoint, { method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(payload) });
        const responseData = await response.json().catch(() => null);
        if (!response.ok || responseData?.success !== true) throw new Error(`Submission failed (${response.status})`);
      }
      feedback.textContent = receivedRequestId
        ? `Đã nhận thiết kế của bạn. Mã yêu cầu: ${receivedRequestId}. Cửa hàng sẽ liên hệ lại với bạn.`
        : 'Yêu cầu đã được gửi thành công.';
      feedback.classList.add('is-success'); document.querySelector('#manualExport').hidden = true;
      form.reset(); showToast('Đã gửi thiết kế thành công.');
    } catch (error) {
      feedback.textContent = error.message.includes('10 MB') || error.message === 'TOO_LARGE'
        ? 'Ảnh thiết kế quá lớn. Vui lòng giảm ảnh tải lên rồi gửi lại, hoặc tải ZIP hai mặt về.'
        : error.requestId
          ? `Chưa xác nhận được đơn đã lưu. Bạn có thể bấm gửi lại; mã ${error.requestId} được giữ để tránh tạo đơn trùng. Bạn cũng có thể tải ZIP hai mặt về.`
          : 'Chưa kết nối được cổng nhận thiết kế. Thông tin vẫn được giữ lại; vui lòng thử lại hoặc tải ZIP hai mặt về.';
      document.querySelector('#manualExport').hidden = false;
      console.error('Design submission failed', error);
    } finally {
      button.disabled = false; button.textContent = 'Gửi yêu cầu thiết kế';
    }
  });

  PRODUCT?.initialize(() => draw());
  (async () => {
    const saved = await readDraft();
    if (saved?.faces?.front && saved?.faces?.back) { state.faces = saved.faces; state.finish = normalizeFinish(saved.finish); }
    const allImages = [...state.faces.front, ...state.faces.back].filter((item) => item.type === 'image');
    allImages.forEach((item) => getImage(item.src));
    state.selectedId = activeItems().length ? activeItems()[activeItems().length - 1].id : null;
    renderAll();
  })();
})();
