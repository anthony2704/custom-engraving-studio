(() => {
  'use strict';
  const match = window.location.pathname.match(/^\/san-pham\/([^/]+)\/?$/i);
  const id = match ? match[1].toLowerCase() : 'classic';
  const isProduct = id !== 'classic';
  const product = isProduct ? (window.ZORRO_PRODUCTS || []).find((item) => item.id === id) : null;
  const invalid = isProduct && !product;
  const name = product?.name || (invalid ? 'Không tìm thấy sản phẩm' : 'Classic');
  const photos = { front: { status:'missing' }, back: { status:'missing' } };
  const defaultBounds = { x:74, y:74, w:752, h:1197 };
  let changed = () => {};

  function photoUrl(value) {
    if (typeof value !== 'string' || !value.trim()) return '';
    try {
      const url = new URL(value, window.location.origin + '/');
      if (url.username || url.password) return '';
      return url.protocol === 'https:' || (url.protocol === 'http:' && url.origin === window.location.origin) ? url.href : '';
    } catch (_) { return ''; }
  }
  function cropPhoto(image) {
    const scale = Math.min(1, 384 / Math.max(image.naturalWidth, image.naturalHeight));
    const probe = document.createElement('canvas');
    probe.width = Math.max(1, Math.round(image.naturalWidth * scale));
    probe.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = probe.getContext('2d', { willReadFrequently:true });
    context.drawImage(image, 0, 0, probe.width, probe.height);
    // Reading also verifies that this photo can safely be included in PNG exports.
    const { data } = context.getImageData(0, 0, probe.width, probe.height);
    let left = probe.width, top = probe.height, right = -1, bottom = -1;
    for (let y = 0; y < probe.height; y += 1) {
      for (let x = 0; x < probe.width; x += 1) {
        const offset = (y * probe.width + x) * 4;
        if (data[offset + 3] < 32 || Math.min(data[offset], data[offset + 1], data[offset + 2]) > 236) continue;
        left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y);
      }
    }
    if (right < left || bottom < top) return { x:0, y:0, w:image.naturalWidth, h:image.naturalHeight };
    const pad = 3;
    left = Math.max(0, left - pad); top = Math.max(0, top - pad);
    right = Math.min(probe.width, right + pad + 1); bottom = Math.min(probe.height, bottom + pad + 1);
    return { x:left / probe.width * image.naturalWidth, y:top / probe.height * image.naturalHeight,
      w:(right - left) / probe.width * image.naturalWidth, h:(bottom - top) / probe.height * image.naturalHeight };
  }
  function fittedPhoto(crop) {
    const scale = Math.min(810 / crop.w, 1260 / crop.h);
    const w = crop.w * scale, h = crop.h * scale;
    return { x:(900 - w) / 2, y:(1350 - h) / 2, w, h };
  }
  function photoBounds(face) {
    const area = product?.editor?.engravingArea?.[face] || product?.editor?.engravingArea;
    const photo = photos[face];
    if (!area || photo?.status !== 'ready'
      || !['x', 'y', 'width', 'height'].every((key) => Number.isFinite(area[key]))
      || area.x < 0 || area.y < 0 || area.width <= 0 || area.height <= 0
      || area.x + area.width > 1 || area.y + area.height > 1) return null;
    const { image, crop, fit } = photo;
    const scale = fit.w / crop.w;
    const x = fit.x + (area.x * image.naturalWidth - crop.x) * scale;
    const y = fit.y + (area.y * image.naturalHeight - crop.y) * scale;
    const w = area.width * image.naturalWidth * scale;
    const h = area.height * image.naturalHeight * scale;
    if (x < fit.x || y < fit.y || x + w > fit.x + fit.w || y + h > fit.y + fit.h) return null;
    const radius = Number.isFinite(area.radius) ? Math.max(0, area.radius) * Math.min(image.naturalWidth, image.naturalHeight) * scale : 0;
    return { x, y, w, h, radius:Math.min(radius, w / 2, h / 2) };
  }
  function bounds(face) {
    if (!isProduct) return { ...defaultBounds };
    const configured = product?.editor?.bounds?.[face] || product?.editor?.bounds;
    if (configured && ['x', 'y', 'width', 'height'].every((key) => Number.isFinite(configured[key]))
      && configured.x >= 0 && configured.y >= 0 && configured.width > 0 && configured.height > 0
      && configured.x + configured.width <= 900 && configured.y + configured.height <= 1350) {
      return { x:configured.x, y:configured.y, w:configured.width, h:configured.height };
    }
    const calibrated = photoBounds(face);
    if (calibrated) return calibrated;
    const fit = photos[face]?.fit;
    return fit ? { x:fit.x + fit.w * .09, y:fit.y + fit.h * .055, w:fit.w * .82, h:fit.h * .89 } : { ...defaultBounds };
  }
  function ready() { return !isProduct || (!invalid && photos.front.status === 'ready' && photos.back.status === 'ready'); }
  function updateStatus() {
    if (!isProduct) return;
    const status = document.querySelector('#productPhotoStatus');
    const allReady = ready();
    if (status) {
      status.hidden = allReady;
      const loading = Object.values(photos).some((photo) => photo.status === 'loading');
      const missing = ['front', 'back'].filter((face) => photos[face].status !== 'ready').map((face) => face === 'front' ? 'mặt trước' : 'mặt sau').join(' và ');
      status.textContent = invalid ? 'Mã sản phẩm không có trong bộ sưu tập. Vui lòng trở lại trang Sản phẩm.'
        : loading ? 'Đang tải ảnh sản phẩm…' : `Ảnh ${missing} của ${name} chưa sẵn sàng. Bạn có thể soạn thiết kế; tính năng gửi và tải ảnh sẽ mở khi có đủ hai mặt.`;
    }
    ['#downloadFaces', '#openPreview', '#openSubmit', '#previewSubmit', '#downloadDesign', '#manualExport'].forEach((selector) => {
      const button = document.querySelector(selector); if (button) button.disabled = !allReady;
    });
  }
  function loadPhoto(face) {
    const source = photoUrl(product?.images?.[face]);
    if (!source) return Promise.resolve();
    photos[face].status = 'loading';
    return new Promise((resolve) => {
      const image = new Image();
      let settled = false;
      const finish = (success) => {
        if (settled) return;
        settled = true; clearTimeout(timer); image.onload = null; image.onerror = null;
        try {
          if (!success || !image.naturalWidth || !image.naturalHeight) throw new Error('PHOTO_UNAVAILABLE');
          const crop = cropPhoto(image);
          photos[face] = { status:'ready', image, crop, fit:fittedPhoto(crop) };
        } catch (_) { photos[face] = { status:'error' }; }
        updateStatus(); changed(); resolve();
      };
      const timer = setTimeout(() => finish(false), 15000);
      image.crossOrigin = 'anonymous'; image.onload = () => finish(true); image.onerror = () => finish(false); image.src = source;
    });
  }
  let loading = Promise.resolve();
  function appendThumbnail(swatch, source) {
    if (!source) return;
    const image = document.createElement('img'); image.alt = '';
    image.onerror = () => image.remove(); image.src = source; swatch.append(image);
  }
  function initialize(onChange = () => {}) {
    changed = onChange;
    if (!isProduct) return;
    document.title = `Khắc riêng ${name}`;
    document.body.classList.add('photo-product-editor');
    document.querySelectorAll('.topbar-center strong, .product-summary strong').forEach((element) => { element.textContent = name; });
    document.querySelector('.stage-heading .eyebrow').textContent = `BỘ SƯU TẬP · ${name.toUpperCase()}`;
    document.querySelector('#productCanvas').setAttribute('aria-label', `${name}, kéo các thành phần để điều chỉnh vị trí`);
    document.querySelector('.product-finish-picker').hidden = true;
    document.querySelectorAll('.face-option').forEach((button) => {
      const swatch = button.querySelector('.mini-lighter');
      swatch.classList.add('photo-product-swatch'); swatch.replaceChildren();
      const source = photoUrl(product?.images?.[button.dataset.face]);
      appendThumbnail(swatch, source);
    });
    const swatch = document.querySelector('.summary-swatch');
    swatch.classList.add('photo-product-swatch');
    const source = photoUrl(product?.images?.front);
    appendThumbnail(swatch, source);
    loading = Promise.all(['front', 'back'].map(loadPhoto));
    updateStatus();
  }
  function drawBase(context, face, guides) {
    context.clearRect(0, 0, 900, 1350);
    const photo = photos[face];
    if (photo.status !== 'ready') {
      context.save(); context.fillStyle = '#f4f5f6'; context.fillRect(45, 45, 810, 1260);
      context.fillStyle = '#6b7782'; context.font = '28px Arial, sans-serif'; context.textAlign = 'center';
      context.fillText(name, 450, 630, 760);
      context.font = '24px Arial, sans-serif'; context.fillText(photo.status === 'loading' ? 'Đang tải ảnh…' : 'Ảnh sản phẩm đang cập nhật', 450, 680, 760); context.restore();
      return;
    }
    const { image, crop, fit } = photo;
    context.drawImage(image, crop.x, crop.y, crop.w, crop.h, fit.x, fit.y, fit.w, fit.h);
    if (guides) {
      const safe = bounds(face);
      context.save(); context.setLineDash([9, 7]); context.lineWidth = 2;
      context.strokeStyle = 'rgba(90,100,110,.7)';
      if (safe.radius > 0 && typeof context.roundRect === 'function') {
        context.beginPath(); context.roundRect(safe.x, safe.y, safe.w, safe.h, safe.radius); context.stroke();
      } else context.strokeRect(safe.x, safe.y, safe.w, safe.h);
      context.restore();
    }
  }
  async function ensureReady() {
    await loading;
    if (!ready()) throw new Error('PRODUCT_PHOTOS_UNAVAILABLE');
  }
  window.ProductEditor = { id, name, code:product?.code || '', isProduct, invalid, draftKey:isProduct ? `product:${id}` : 'current',
    filename:isProduct ? id : 'classic', initialize, bounds, drawBase, ensureReady, ready };
})();
