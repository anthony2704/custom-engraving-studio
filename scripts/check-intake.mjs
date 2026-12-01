// Local contract checks only: every outbound request is mocked.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { webcrypto } from 'node:crypto';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const proxySource = await readFile(new URL('functions/api/design-requests.js', root), 'utf8');
const proxy = await import(`data:text/javascript;base64,${Buffer.from(proxySource).toString('base64')}`);
const browserSource = await readFile(new URL('submission.js', root), 'utf8');
const baseUrl = 'https://khac-rieng-classic.pages.dev';
const endpoint = `${baseUrl}/api/design-requests`;
const requestId = '73d155d6-3622-46fb-90c8-6a51a40d147a';
const pngBytes = Buffer.alloc(24);
Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(pngBytes);
pngBytes.write('IHDR', 12, 'ascii');
const png = `data:image/png;base64,${pngBytes.toString('base64')}`;
const payload = { name: 'Khách hàng', contact: 'customer@example.com', note: '', product: 'Classic', designs: { front: png, back: png } };
const env = { GOOGLE_APPS_SCRIPT_URL: 'https://script.google.com/macros/s/fake-deployment/exec', DESIGN_INTAKE_SECRET: 'mock-secret-used-only-in-local-checks' };
const goodResult = (id = requestId, extra = {}) => ({ success: true, requestId: id, stored: true, emailSent: true, ...extra });
let passed = 0;

async function check(name, callback) {
  await callback();
  passed += 1;
  process.stdout.write(`PASS ${name}\n`);
}

function context(body = { ...payload, requestId }, headers = {}) {
  return { env, request: new Request(endpoint, { method: 'POST', headers: { Origin: baseUrl, 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) }) };
}

async function withProxyFetch(fetchImpl, callback) {
  const savedFetch = globalThis.fetch;
  globalThis.fetch = fetchImpl;
  try { return await callback(); } finally { globalThis.fetch = savedFetch; }
}

function browser(fetchImpl, storage = new Map()) {
  const timers = new Map(); let sequence = 0;
  const sandbox = {
    window: { location: { href: `${baseUrl}/`, origin: baseUrl } },
    fetch: (...args) => fetchImpl(...args), URL, AbortController, TextEncoder, Uint8Array,
    crypto: webcrypto,
    sessionStorage: { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) },
    setTimeout: (callback, delay) => { const id = ++sequence; timers.set(id, { callback, delay }); return id; },
    clearTimeout: (id) => timers.delete(id),
  };
  vm.runInNewContext(browserSource, sandbox, { filename: 'submission.js' });
  return { intake: sandbox.window.DesignIntake, timers, storage };
}

await check('configuration check has no upstream side effects', async () => {
  const result = await proxy.onRequestGet({ env: {} }).json();
  assert.equal(result.configured, false);
  assert.equal((await proxy.onRequestGet({ env }).json()).configured, true);
});

await check('cross-origin request rejected before reaching Google', async () => {
  await withProxyFetch(() => { throw new Error('Unexpected upstream call'); }, async () => {
    assert.equal((await proxy.onRequestPost(context(undefined, { Origin: 'https://attacker.example' }))).status, 403);
  });
});

await check('Chrome same-origin POST headers accepted; only server secret forwarded', async () => {
  await withProxyFetch(async (url, options) => {
    assert.equal(url, env.GOOGLE_APPS_SCRIPT_URL);
    assert.equal(options.redirect, 'follow');
    const forwarded = JSON.parse(options.body);
    assert.equal(forwarded.secret, env.DESIGN_INTAKE_SECRET);
    assert.equal(forwarded.product, 'Classic');
    assert.equal(forwarded.requestId, requestId);
    return Response.json(goodResult());
  }, async () => {
    const response = await proxy.onRequestPost(context({ ...payload, requestId, secret: 'client-secret' }, { 'Sec-Fetch-Site': 'same-origin' }));
    assert.equal(response.status, 200);
    assert.equal((await response.json()).success, true);
  });
});

await check('every catalog model is allowlisted and preserved for legacy v1/v2 Google deployments', async () => {
  const catalog = { window: {} };
  vm.runInNewContext(await readFile(new URL('products.js', root), 'utf8'), catalog);
  for (const product of catalog.window.ZORRO_PRODUCTS) {
    let calls = 0;
    await withProxyFetch(async (_url, options) => {
      calls++;
      const forwarded = JSON.parse(options.body);
      assert.equal(forwarded.product, 'Classic', 'legacy Google deployments must keep accepting the wire product');
      assert.equal(forwarded.actualProduct, product.name);
      assert.equal(forwarded.productId, product.id);
      assert.equal(forwarded.productCode, product.code);
      const prefix = `[Sản phẩm: ${product.name}${product.code ? ` | Mã: ${product.code}` : ''}]\n\n`;
      assert.equal(forwarded.customerNote, prefix + 'Khắc hai mặt');
      assert.equal(forwarded.note, prefix + 'Khắc hai mặt\n\nSố điện thoại: 0912345678');
      assert.equal(forwarded.originalCustomerNote, 'Khắc hai mặt');
      return Response.json(goodResult());
    }, async () => {
      const response = await proxy.onRequestPost(context({ ...payload, requestId, product: product.name, productId: product.id, productCode: product.code, note: 'Khắc hai mặt', phone: '0912345678' }));
      assert.equal(response.status, 200, `Rejected catalog model ${product.id}`);
    });
    assert.equal(calls, 1, `Successful model ${product.id} must use one Google POST`);
  }
});

await check('new model rejected by an older model-aware Google script uses one safe Classic retry with the same ID and visible model notes', async () => {
  const sent = [];
  await withProxyFetch(async (_url, options) => {
    sent.push(JSON.parse(options.body));
    return Response.json(sent.length === 1 ? { success: false, code: 'INVALID_FIELD' } : goodResult());
  }, async () => {
    const response = await proxy.onRequestPost(context({ ...payload, requestId, product: 'Zorro Z92070', productId: 'z92070', productCode: 'Z92070', note: 'Mẫu mới', phone: '0912345678' }));
    assert.equal(response.status, 200);
    assert.equal((await response.json()).stored, true);
  });
  assert.equal(sent.length, 2);
  assert.equal(sent[0].actualProduct, 'Zorro Z92070');
  assert.equal(sent[1].requestId, sent[0].requestId);
  assert.equal(sent[1].product, 'Classic');
  assert.equal(sent[1].actualProduct, 'Classic');
  assert.equal(sent[1].productId, 'classic');
  assert.equal(sent[1].productCode, '');
  assert.equal(sent[1].designs.front, sent[0].designs.front);
  assert.equal(sent[1].designs.back, sent[0].designs.back);
  assert.equal(sent[1].secret, env.DESIGN_INTAKE_SECRET);
  for (const field of ['note', 'customerNote', 'originalCustomerNote']) {
    assert.ok(sent[1][field].startsWith('[Sản phẩm: Zorro Z92070 | Mã: Z92070]\n\n'));
    assert.match(sent[1][field], /Mẫu mới/);
    assert.ok(sent[1][field].length <= 3000);
  }
  assert.match(sent[1].note, /Số điện thoại: 0912345678/);
});

await check('a second validation rejection stops after two calls', async () => {
  let calls = 0;
  await withProxyFetch(async () => { calls++; return Response.json({ success: false, code: 'INVALID_FIELD' }); }, async () => {
    assert.equal((await proxy.onRequestPost(context({ ...payload, requestId, product: 'Zorro Z92070' }))).status, 502);
  });
  assert.equal(calls, 2);
});

for (const upstream of [
  { success: false, code: 'STORAGE_FAILED' },
  { success: false, code: 'REQUEST_CONFLICT' },
  { success: false, code: 'UNAUTHORIZED' },
  { success: false, code: 'INVALID_FIELD', stored: true },
  { success: false, code: 'INVALID_FIELD', stored: 'true' },
  { success: false, code: 'INVALID_FIELD', stored: 1 },
  { success: false, code: 'INVALID_FIELD', emailSent: true },
  { success: false, code: 'INVALID_FIELD', emailSent: 'false' },
  { success: false, code: 'INVALID_FIELD', emailSent: 1 },
  { success: false, code: 'INVALID_FIELD', requestId: 'another-request-id' },
  { success: 'false', code: 'INVALID_FIELD' }
]) {
  await check(`new model ${upstream.code} response without explicit no-storage validation evidence is not retried (${JSON.stringify(upstream)})`, async () => {
    let calls = 0;
    await withProxyFetch(async () => { calls++; return Response.json(upstream); }, async () => {
      assert.equal((await proxy.onRequestPost(context({ ...payload, requestId, product: 'Zorro Z92070' }))).status, 502);
    });
    assert.equal(calls, 1);
  });
}

await check('Classic validation rejection is never retried', async () => {
  let calls = 0;
  await withProxyFetch(async () => { calls++; return Response.json({ success: false, code: 'INVALID_FIELD' }); }, async () => {
    assert.equal((await proxy.onRequestPost(context())).status, 502);
  });
  assert.equal(calls, 1);
});

await check('new model HTTP errors and sign-in HTML never trigger the compatibility retry', async () => {
  for (const kind of ['http-error', 'html']) {
    let calls = 0;
    await withProxyFetch(async () => {
      calls++;
      return kind === 'http-error' ? Response.json({ success: false, code: 'INVALID_FIELD' }, { status: 500 })
        : new Response('<html>Sign in</html>');
    }, async () => {
      assert.equal((await proxy.onRequestPost(context({ ...payload, requestId, product: 'Zorro Z92070' }))).status, 502);
    });
    assert.equal(calls, 1);
  }
});

await check('legacy notes retain the model prefix and phone at 3000 characters without losing the original text for upgraded Google', async () => {
  const originalNote = 'a'.repeat(3000);
  await withProxyFetch(async (_url, options) => {
    const forwarded = JSON.parse(options.body);
    assert.equal(forwarded.originalCustomerNote, originalNote);
    assert.equal(forwarded.customerNote.length, 3000);
    assert.equal(forwarded.note.length, 3000);
    assert.ok(forwarded.customerNote.startsWith('[Sản phẩm: Zorro Z91328C | Mã: Z91328C]\n\n'));
    assert.ok(forwarded.note.startsWith('[Sản phẩm: Zorro Z91328C | Mã: Z91328C]\n\n'));
    assert.ok(forwarded.note.endsWith('\n\nSố điện thoại: 0912345678'));
    return Response.json(goodResult());
  }, async () => {
    assert.equal((await proxy.onRequestPost(context({ ...payload, requestId, product: 'Zorro Z91328C', note: originalNote, phone: '0912345678' }))).status, 200);
  });
});

await check('email and phone reach Google with the original note and a legacy phone note', async () => {
  await withProxyFetch(async (_url, options) => {
    const forwarded = JSON.parse(options.body);
    assert.equal(forwarded.email, 'customer@example.com');
    assert.equal(forwarded.phone, '+84 (912) 345-678');
    assert.equal(forwarded.customerNote, 'Khắc cả hai mặt');
    assert.equal(forwarded.note, 'Khắc cả hai mặt\n\nSố điện thoại: +84 (912) 345-678');
    return Response.json(goodResult());
  }, async () => {
    const response = await proxy.onRequestPost(context({ ...payload, requestId, email: ' Customer@EXAMPLE.COM ', phone: ' +84 (912) 345-678 ', note: 'Khắc cả hai mặt' }));
    assert.equal(response.status, 200);
  });
});

await check('3000-character note is retained separately while legacy note stays capped and includes phone', async () => {
  const originalNote = 'a'.repeat(3000);
  await withProxyFetch(async (_url, options) => {
    const forwarded = JSON.parse(options.body);
    assert.equal(forwarded.customerNote, originalNote);
    assert.equal(forwarded.customerNote.length, 3000);
    assert.equal(forwarded.note.length, 3000);
    assert.ok(forwarded.note.endsWith('\n\nSố điện thoại: 0912 345 678'));
    return Response.json(goodResult());
  }, async () => {
    assert.equal((await proxy.onRequestPost(context({ ...payload, requestId, email: 'customer@example.com', phone: '0912 345 678', note: originalNote }))).status, 200);
  });
});

for (const [label, fields] of [
  ['non-email input', { email: 'invalid-email' }],
  ['empty explicit email', { email: '' }],
  ['email with control characters', { email: 'customer@example.com\nCc:other@example.com' }],
  ['email with slash', { email: 'customer/path@example.com' }],
  ['phone with letters', { email: 'customer@example.com', phone: '0912abcdef' }],
  ['phone with too few digits', { email: 'customer@example.com', phone: '123456' }],
  ['phone with too many digits', { email: 'customer@example.com', phone: '1234567890123456' }],
  ['phone with newline', { email: 'customer@example.com', phone: '0912\n345678' }],
  ['note over 3000 characters', { note: 'a'.repeat(3001) }],
  ['unknown model', { product: 'Zorro Custom Unknown' }],
  ['model name with injected newline', { product: 'Zorro Z91328C\nOther' }],
  ['mismatched model id', { product: 'Zorro Z91328C', productId: 'z91820' }],
  ['mismatched model code', { product: 'Zorro Z91328C', productCode: 'Z91820' }],
]) {
  await check(`invalid ${label} rejected before reaching Google`, async () => {
    await withProxyFetch(() => { throw new Error('Unexpected upstream call'); }, async () => {
      const response = await proxy.onRequestPost(context({ ...payload, requestId, ...fields }));
      assert.equal(response.status, 400);
      assert.equal((await response.json()).success, false);
    });
  });
}

for (const [label, fields, expectedEmail] of [
  ['optional phone absent', { email: 'Customer@Example.COM' }, 'customer@example.com'],
  ['optional phone empty', { email: 'customer@example.com', phone: '' }, 'customer@example.com'],
  ['legacy email contact only', {}, 'customer@example.com'],
  ['legacy phone contact only', { contact: '0912 345 678' }, ''],
]) {
  await check(`${label} remains accepted`, async () => {
    await withProxyFetch(async (_url, options) => {
      const forwarded = JSON.parse(options.body);
      assert.equal(forwarded.email, expectedEmail);
      assert.equal(forwarded.phone, '');
      assert.equal(forwarded.note, '');
      return Response.json(goodResult());
    }, async () => {
      assert.equal((await proxy.onRequestPost(context({ ...payload, requestId, ...fields }))).status, 200);
    });
  });
}

await check('phone HTML pattern compiles with browser v flag and accepts supported number formats', async () => {
  const html = await readFile(new URL('index.html', root), 'utf8');
  const phoneInput = html.match(/<input\b[^>]*\bname="phone"[^>]*>/)?.[0];
  assert.ok(phoneInput, 'Missing phone input');
  assert.match(phoneInput, /type="tel"/);
  assert.match(phoneInput, /autocomplete="tel"/);
  const pattern = phoneInput.match(/\bpattern="([^"]+)"/)?.[1];
  assert.ok(pattern, 'Missing phone pattern');
  const regex = new RegExp(`^(?:${pattern})$`, 'v');
  for (const number of ['0912345678', '0912 345 678', '+84 (912) 345-678', '1234567', '123456789012345']) {
    assert.equal(regex.test(number), true, `Rejected supported phone ${number}`);
  }
  for (const number of ['123456', '1234567890123456', 'phone', '0912abc678', '++84912345678', '0912\n345678']) {
    assert.equal(regex.test(number), false, `Accepted invalid phone ${number}`);
  }
});

for (const [name, upstream] of [
  ['Google HTTP 200 success:false', { success: false, code: 'FAILED' }],
  ['Google HTTP 200 success string', goodResult(requestId, { success: 'true' })],
  ['Google response missing stored flag', { success: true, requestId, emailSent: true }],
  ['Google response for another request', goodResult('another-request-id')],
  ['Google response missing email result', { success: true, requestId, stored: true }],
]) {
  await check(`${name} cannot produce success`, async () => {
    await withProxyFetch(async () => Response.json(upstream), async () => {
      const response = await proxy.onRequestPost(context());
      assert.equal(response.status, 502);
      assert.equal((await response.json()).success, false);
    });
  });
}

await check('Google sign-in HTML cannot produce success', async () => {
  await withProxyFetch(async () => new Response('<html>Sign in</html>', { headers: { 'Content-Type': 'text/html' } }), async () => {
    const response = await proxy.onRequestPost(context());
    assert.equal(response.status, 502);
    assert.equal((await response.json()).success, false);
  });
});

await check('Drive stored + email failed is acknowledged without claiming email delivery', async () => {
  await withProxyFetch(async () => Response.json(goodResult(requestId, { emailSent: false, folderUrl: 'https://private.example/', secret: 'must-not-leak' })), async () => {
    const response = await proxy.onRequestPost(context());
    const result = await response.json();
    assert.equal(response.status, 200);
    assert.equal(result.stored, true);
    assert.equal(result.emailSent, false);
    assert.equal(result.secret, undefined);
    assert.equal(result.folderUrl, undefined);
  });
});

await check('proxy timeout reports uncertainty with matching request ID', async () => {
  const savedSetTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (callback) => savedSetTimeout(callback, 0);
  let calls = 0;
  try {
    await withProxyFetch((_url, options) => {
      calls++;
      return new Promise((_resolve, reject) => options.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
    }, async () => {
      const response = await proxy.onRequestPost(context({ ...payload, requestId, product: 'Zorro Z92070' }));
      const result = await response.json();
      assert.equal(response.status, 504);
      assert.equal(result.code, 'TIMEOUT');
      assert.equal(result.requestId, requestId);
    });
    assert.equal(calls, 1, 'uncertain new-model submission must never be posted again automatically');
  } finally { globalThis.setTimeout = savedSetTimeout; }
});

await check('Google enabled selects same-origin endpoint', async () => {
  const fixture = browser(async () => Response.json({ configured: true }));
  const result = await fixture.intake.resolveEndpoint({ googleSubmissionEndpoint: '/api/design-requests', submissionEndpoint: 'https://formsubmit.co/recipient@example.com' });
  assert.equal(result.google, true);
  assert.equal(result.endpoint, endpoint);
});

await check('fallback allowed only when Google explicitly not configured', async () => {
  const fixture = browser(async () => Response.json({ configured: false }));
  const result = await fixture.intake.resolveEndpoint({ googleSubmissionEndpoint: '/api/design-requests', submissionEndpoint: 'https://formsubmit.co/recipient@example.com' });
  assert.equal(result.google, false);
  assert.equal(result.endpoint, 'https://formsubmit.co/recipient@example.com');
});

await check('health check HTML/error does not silently fallback', async () => {
  const fixture = browser(async () => new Response('<html>Unavailable</html>', { status: 500 }));
  await assert.rejects(fixture.intake.resolveEndpoint({ googleSubmissionEndpoint: '/api/design-requests', submissionEndpoint: 'https://formsubmit.co/recipient@example.com' }));
});

await check('browser rejects mismatched ID and reuses same ID for retry', async () => {
  const sent = [];
  const fixture = browser(async (_url, options) => {
    const body = JSON.parse(options.body); sent.push(body);
    return Response.json(goodResult('mismatched-request-id'));
  });
  await assert.rejects(fixture.intake.sendGoogle(endpoint, payload), (error) => error.requestId === sent[0].requestId);
  await assert.rejects(fixture.intake.sendGoogle(endpoint, payload));
  assert.equal(sent[0].requestId, sent[1].requestId);
});

await check('browser timeout keeps ID through page reload then accepts stored/email:false', async () => {
  const storage = new Map(); const sent = [];
  const first = browser((_url, options) => new Promise((_resolve, reject) => {
    sent.push(JSON.parse(options.body));
    options.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    queueMicrotask(() => { for (const timer of first.timers.values()) timer.callback(); });
  }), storage);
  await assert.rejects(first.intake.sendGoogle(endpoint, payload), (error) => error.requestId === sent[0].requestId);
  const second = browser(async (_url, options) => {
    const body = JSON.parse(options.body); sent.push(body);
    return Response.json(goodResult(body.requestId, { emailSent: false }));
  }, storage);
  const result = await second.intake.sendGoogle(endpoint, payload);
  assert.equal(sent[0].requestId, sent[1].requestId);
  assert.equal(result.stored, true);
  assert.equal(result.emailSent, false);
  assert.equal(storage.size, 0);
});

await check('edited design receives a new ID after uncertain response', async () => {
  const sent = [];
  const fixture = browser(async (_url, options) => { sent.push(JSON.parse(options.body)); throw new Error('network'); });
  await assert.rejects(fixture.intake.sendGoogle(endpoint, payload));
  await assert.rejects(fixture.intake.sendGoogle(endpoint, { ...payload, note: 'changed request' }));
  assert.notEqual(sent[0].requestId, sent[1].requestId);
});

process.stdout.write(`Checked ${passed} mocked intake contracts; no real network requests or emails were sent.\n`);
