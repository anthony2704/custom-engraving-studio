(() => {
  'use strict';
  const products = Array.isArray(window.ZORRO_PRODUCTS) ? window.ZORRO_PRODUCTS : [];
  const search = document.querySelector('#productSearch');
  const grid = document.querySelector('#productGrid');
  const count = document.querySelector('#productCount');
  const empty = document.querySelector('#productEmpty');
  const photoStatus = document.querySelector('#photoStatus');
  const dialog = document.querySelector('#productDialog');
  let previewTrigger = null;

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (character) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[character]));
  }
  function normalizeSearch(value) {
    return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9]/g, '');
  }
  function safeImageUrl(source) {
    if (typeof source !== 'string' || !source.trim()) return '';
    try {
      const url = new URL(source, window.location.origin + '/');
      if (url.username || url.password) return '';
      return url.protocol === 'https:' || (url.protocol === 'http:' && url.origin === window.location.origin) ? url.href : '';
    } catch (_) { return ''; }
  }
  function missingPhotoMarkup(face) {
    const label = face === 'front' ? 'mặt trước' : 'mặt sau';
    return `<div class="product-photo-placeholder" role="img" aria-label="Ảnh ${label} đang cập nhật"><svg class="photo-placeholder-icon" viewBox="0 0 32 32" fill="none" aria-hidden="true"><path d="M6 9h5l2-3h6l2 3h5v17H6z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><circle cx="16" cy="17" r="5" stroke="currentColor" stroke-width="1.3"/></svg><span>Ảnh đang cập nhật</span></div>`;
  }
  function productFaceMarkup(product, face, large = false) {
    const label = face === 'front' ? 'Mặt trước' : 'Mặt sau';
    const source = safeImageUrl(product.images?.[face]);
    const photo = source
      ? `<img class="product-photo" src="${escapeHtml(source)}" alt="${escapeHtml(product.name)} — ${label.toLowerCase()}" loading="${large ? 'eager' : 'lazy'}" decoding="async" data-photo-face="${face}" />`
      : missingPhotoMarkup(face);
    return `<figure class="${large ? 'catalog-face large' : 'product-card-face'}">${photo}<figcaption class="product-face-caption">${label}</figcaption></figure>`;
  }
  function productCardMarkup(product) {
    const hasPhotos = Boolean(safeImageUrl(product.images?.front) || safeImageUrl(product.images?.back));
    const editorUrl = `/san-pham/${encodeURIComponent(product.id)}/`;
    return `<article class="product-card" data-product-id="${escapeHtml(product.id)}"><div class="product-card-media">${productFaceMarkup(product, 'front')}${productFaceMarkup(product, 'back')}</div><div class="product-card-info"><h2 class="product-card-title">${escapeHtml(product.name)}</h2><div class="product-card-actions"><button class="product-card-action" type="button" data-view-product="${escapeHtml(product.id)}" aria-label="Xem hai mặt ${escapeHtml(product.name)}" ${hasPhotos ? '' : 'disabled'}>${hasPhotos ? 'Xem ảnh lớn' : 'Đang cập nhật ảnh'}</button><a class="product-card-customize" href="${escapeHtml(editorUrl)}" aria-label="Khắc riêng ${escapeHtml(product.name)}">Khắc riêng</a></div></div></article>`;
  }
  function bindImageFallbacks(container) {
    container.querySelectorAll('img[data-photo-face]').forEach((image) => image.addEventListener('error', () => {
      const holder = document.createElement('div'); holder.innerHTML = missingPhotoMarkup(image.dataset.photoFace);
      image.replaceWith(holder.firstElementChild); photoStatus.hidden = false;
    }, { once:true }));
  }
  function renderProducts() {
    const query = normalizeSearch(search.value);
    const matches = products.filter((product) => normalizeSearch(product.name + ' ' + (product.code || '')).includes(query));
    grid.innerHTML = matches.map(productCardMarkup).join('');
    count.textContent = query ? `${matches.length} / ${products.length} sản phẩm` : `${products.length} sản phẩm`;
    empty.hidden = matches.length !== 0;
    photoStatus.hidden = products.every((product) => safeImageUrl(product.images?.front) && safeImageUrl(product.images?.back));
    bindImageFallbacks(grid);
    grid.querySelectorAll('[data-view-product]').forEach((button) => button.addEventListener('click', () => openProductPreview(button.dataset.viewProduct)));
  }
  function openProductPreview(id) {
    const product = products.find((item) => item.id === id);
    if (!product || (!safeImageUrl(product.images?.front) && !safeImageUrl(product.images?.back))) return;
    previewTrigger = document.activeElement;
    document.querySelector('#productDialogTitle').textContent = product.name;
    const faces = document.querySelector('#productDialogFaces');
    faces.innerHTML = productFaceMarkup(product, 'front', true) + productFaceMarkup(product, 'back', true);
    bindImageFallbacks(faces);
    if (!dialog.open) dialog.showModal();
  }
  function closeProductPreview() { if (dialog.open) dialog.close(); }
  search.addEventListener('input', renderProducts);
  document.querySelector('#clearProductSearch').addEventListener('click', () => { search.value = ''; renderProducts(); search.focus(); });
  document.querySelector('#closeProductDialog').addEventListener('click', closeProductPreview);
  dialog.addEventListener('close', () => { if (previewTrigger?.isConnected) previewTrigger.focus(); });
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) closeProductPreview();
  });
  renderProducts();
})();
