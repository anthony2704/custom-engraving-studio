// Runs the real Apps Script handlers against local memory only. No email/network.
import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';

const properties = new Map();
const folders = new Map();
const messages = [];
const triggers = [];
const iteratorTokens = new Map();
let sequence = 0;
let mailFails = false;
let failingFilename = '';
let quota = 100;

function iterator(items, start = 0) {
  let at = start;
  return {
    hasNext: () => at < items.length,
    next: () => items[at++],
    getContinuationToken() {
      const token = 'cursor-' + ++sequence;
      iteratorTokens.set(token, { items, at });
      return token;
    }
  };
}

function blob(bytes, type, name) {
  const buffer = Buffer.from(bytes);
  return {
    getBytes: () => Array.from(buffer, n => n > 127 ? n - 256 : n),
    getDataAsString: () => buffer.toString('utf8'),
    setName(value) { this.name = value; return this; },
    name, type, buffer
  };
}

function folder(name, parent = null) {
  const files = [];
  const children = [];
  const id = 'folder-' + ++sequence;
  const value = {
    name,
    getId: () => id,
    getUrl: () => 'https://drive.google.com/drive/folders/' + id,
    getParents: () => iterator(parent ? [parent] : []),
    getFolders: () => iterator(children),
    getFoldersByName: n => iterator(children.filter(f => f.name === n)),
    getFilesByName: n => iterator(files.filter(f => f.name === n)),
    createFolder(n) { const child = folder(n, value); children.push(child); return child; },
    createFile(value, contents, type) {
      const data = typeof value === 'string' ? blob(Buffer.from(contents), type, value) : value;
      if (data.name === failingFilename) throw Error('Simulated Drive failure');
      const file = {
        name: data.name,
        getBlob: () => data,
        getSize: () => data.buffer.length,
        setContent(text) {
          const updated = blob(Buffer.from(text), 'application/json', file.name);
          file.getBlob = () => updated;
          return file;
        }
      };
      files.push(file);
      return file;
    }
  };
  folders.set(id, value);
  return value;
}

const rootFolder = folder('root');
const context = {
  console: { log() {} },
  Date, JSON, Error, Object, Array, String, Number, Math, RegExp,
  PropertiesService: {
    getScriptProperties: () => ({
      getProperty: key => properties.get(key) || null,
      setProperty: (key, value) => properties.set(key, value),
      deleteProperty: key => properties.delete(key)
    })
  },
  LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) },
  DriveApp: {
    getFolderById: id => { const value = folders.get(id); if (!value) throw Error('Unknown folder'); return value; },
    getFoldersByName: name => iterator([...folders.values()].filter(value => value.name === name)),
    continueFolderIterator: token => {
      const saved = iteratorTokens.get(token);
      if (!saved) throw Error('Expired continuation token');
      return iterator(saved.items, saved.at);
    },
    createFolder: name => rootFolder.createFolder(name)
  },
  MailApp: {
    getRemainingDailyQuota: () => quota,
    sendEmail: message => { if (mailFails) throw Error('Simulated Mail failure'); messages.push(message); }
  },
  Utilities: {
    getUuid: () => crypto.randomUUID(),
    base64Decode: text => Array.from(Buffer.from(text, 'base64'), n => n > 127 ? n - 256 : n),
    base64Encode: bytes => Buffer.from(bytes).toString('base64'),
    newBlob: blob,
    DigestAlgorithm: { SHA_256: 'sha256' },
    Charset: { UTF_8: 'utf8' },
    computeDigest: (algorithm, value) => Array.from(
      crypto.createHash(algorithm).update(typeof value === 'string' ? value : Buffer.from(value)).digest(),
      n => n > 127 ? n - 256 : n
    )
  },
  ScriptApp: {
    getProjectTriggers: () => triggers,
    newTrigger: name => ({
      timeBased() { return this; },
      everyMinutes(interval) { assert.equal(interval, 5); return this; },
      create() { const trigger = { getHandlerFunction: () => name }; triggers.push(trigger); return trigger; }
    })
  },
  ContentService: {
    MimeType: { JSON: 'json' },
    createTextOutput: data => ({ data, setMimeType() { return this; } })
  }
};

vm.createContext(context);
vm.runInContext(fs.readFileSync(new URL('../integrations/google-apps-script/Code.gs', import.meta.url), 'utf8'), context);
context.setup();
context.setup();
assert.equal(triggers.length, 1, 'setup must not create duplicate retry triggers');
assert.equal(messages.length, 0, 'setup must not send real or simulated email');
assert.equal(properties.get('DESIGN_INTAKE_SECRET').length, 64);

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aJ7cAAAAASUVORK5CYII=';
const base = {
  secret: properties.get('DESIGN_INTAKE_SECRET'),
  requestId: 'design_request_000001', name: 'Khoa', email: 'Customer@Example.com', contact: 'Customer@Example.com', phone: '+84 912 345 678',
  customerNote: 'Two faces', note: 'Two faces\n\nSố điện thoại: +84 912 345 678', product: 'Classic',
  designs: { front: png, back: png }
};
const post = payload => JSON.parse(context.doPost({ postData: { contents: JSON.stringify(payload) } }).data);
const requestFolder = id => [...folders.values()].find(value => value.name === id);
const record = id => JSON.parse(requestFolder(id).getFilesByName('request.json').next().getBlob().getDataAsString());

const initialFolderCount = folders.size;
assert.equal(post({ ...base, secret: 'x'.repeat(64) }).code, 'UNAUTHORIZED');
assert.equal(folders.size, initialFolderCount, 'wrong secret must not write to Drive');
assert.equal(messages.length, 0);

mailFails = true;
let result = post(base);
assert.equal(result.success, true);
assert.equal(result.stored, true);
assert.equal(result.emailSent, false);
assert.equal(record(base.requestId).stored, true, 'mail failure must preserve the accepted design');
assert.equal(record(base.requestId).version, 3);
assert.equal(record(base.requestId).email, 'customer@example.com');
assert.equal(record(base.requestId).phone, '+84 912 345 678');
assert.equal(record(base.requestId).note, 'Two faces', 'v2 must not duplicate the legacy phone suffix in the customer note');
assert.equal(requestFolder(base.requestId).getParents().next().name, 'customer@example.com');
const savedFolderCount = folders.size;

mailFails = false;
result = post(base);
assert.equal(result.duplicate, true);
assert.equal(result.emailSent, true);
assert.equal(folders.size, savedFolderCount, 'retry must reuse the request folder');
assert.equal(messages.length, 1);
assert.equal(messages[0].attachments.length, 2);
assert.equal(messages[0].to, 'khoa.v.nguyen.work@gmail.com');
assert.equal(messages[0].replyTo, 'customer@example.com');
assert.match(messages[0].body, /Số điện thoại: \+84 912 345 678/);
assert.match(messages[0].htmlBody, /Số điện thoại/);
assert.equal(messages[0].body.match(/Số điện thoại/g).length, 1);
assert.equal(Object.keys(messages[0].inlineImages).length, 2);
post(base);
assert.equal(messages.length, 1, 'retry after sending must not send duplicate mail');
assert.equal(post({ ...base, name: 'Changed' }).code, 'REQUEST_CONFLICT');
assert.equal(post({ ...base, phone: '0912345679' }).code, 'REQUEST_CONFLICT');
assert.equal(post({ ...base, email: 'someone@example.com', contact: 'someone@example.com' }).code, 'REQUEST_CONFLICT', 'changing email cannot bypass the ID conflict check');

const partial = { ...base, requestId: 'design_request_partial1' };
failingFilename = 'thiet-ke-mat-sau.png';
result = post(partial);
assert.equal(result.success, false);
assert.equal(result.code, 'STORAGE_FAILED');
assert.equal(record(partial.requestId).stored, false);
assert.equal(messages.length, 1, 'partially stored requests must not send mail');
const partialFolderCount = folders.size;
failingFilename = '';
result = post(partial);
assert.equal(result.stored, true);
assert.equal(result.emailSent, true);
assert.equal(folders.size, partialFolderCount);
assert.equal(messages.length, 2);

mailFails = true;
result = post({ ...base, requestId: 'design_request_retry001' });
assert.equal(result.stored, true);
assert.equal(result.emailSent, false);
mailFails = false;
context.retryPendingEmails();
assert.equal(messages.length, 3);
context.retryPendingEmails();
assert.equal(messages.length, 3, 'retry trigger must skip completed requests');

quota = 0;
result = post({ ...base, requestId: 'design_request_quota001' });
assert.equal(result.stored, true);
assert.equal(result.emailSent, false);
assert.equal(messages.length, 3);
assert.equal(post({ ...base, requestId: 'design_request_badimage', designs: { front: 'data:image/png;base64,YWJj', back: png } }).code, 'INVALID_IMAGE');
assert.equal(post({ ...base, requestId: 'design_request_badcontact', contact: 'x@example.com\r\nBcc: other@example.com' }).code, 'INVALID_FIELD');

for (const request of [base, partial, { requestId: 'design_request_retry001' }, { requestId: 'design_request_quota001' }]) {
  const saved = requestFolder(request.requestId);
  assert.equal(saved.getFilesByName('thiet-ke-mat-truoc.png').hasNext(), true);
  assert.equal(saved.getFilesByName('thiet-ke-mat-sau.png').hasNext(), true);
  assert.equal('secret' in record(request.requestId), false);
}

quota = 100;
const intakeRoot = folders.get(properties.get('GOOGLE_DRIVE_FOLDER_ID'));
const customerFolder = requestFolder(base.requestId).getParents().next();
const beforeSameCustomer = folders.size;
result = post({ ...base, requestId: 'design_request_sameemail', email: 'customer@EXAMPLE.COM', contact: 'customer@EXAMPLE.COM' });
assert.equal(result.success, true);
assert.equal(folders.size, beforeSameCustomer + 1, 'same email with different casing must reuse the customer folder');
assert.equal(requestFolder('design_request_sameemail').getParents().next().getId(), customerFolder.getId());

const beforeDifferentCustomer = folders.size;
result = post({ ...base, requestId: 'design_request_otheremail', email: 'customer+gift@example.com', contact: 'customer+gift@example.com' });
assert.equal(result.success, true);
assert.equal(folders.size, beforeDifferentCustomer + 2, 'a different full email needs its own folder and request');
assert.equal(requestFolder('design_request_otheremail').getParents().next().name, 'customer+gift@example.com');

const legacy = { ...base, requestId: 'design_request_legacy001', email: undefined, phone: undefined, customerNote: undefined, contact: 'legacy@example.com', note: 'Older note' };
function seedRequest(parent, payload, version = 2, emailStatus = 'pending') {
  const design = context.validateDesign_(payload);
  const saved = parent.createFolder(payload.requestId);
  saved.createFile('request.json', JSON.stringify({
    version, requestId: design.requestId, fingerprint: version === 1 ? design.legacyFingerprint : version === 2 ? design.v2Fingerprint : design.fingerprint,
    name: design.name, contact: design.contact, email: version === 2 ? design.email : undefined,
    phone: version === 2 ? design.phone : undefined, note: version === 1 ? payload.note : design.note, product: 'Classic', stored: true,
    emailStatus, emailAttempts: 0,
    images: { front: { name: design.front.filename, sha256: design.front.sha256 }, back: { name: design.back.filename, sha256: design.back.sha256 } }
  }), 'application/json');
  saved.createFile(design.front.blob);
  saved.createFile(design.back.blob);
  return saved;
}
const legacyFolder = seedRequest(intakeRoot, legacy, 1);
const beforeLegacyReplay = folders.size;
result = post(legacy);
assert.equal(result.success, true);
assert.equal(result.duplicate, true);
assert.equal(result.emailSent, true);
assert.equal(folders.size, beforeLegacyReplay, 'root request from v1 must be reused without creating an email folder');
assert.equal(requestFolder(legacy.requestId).getId(), legacyFolder.getId());
assert.equal(record(legacy.requestId).version, 1, 'a replay must not rewrite historical v1 metadata');

const bridge = { ...base, requestId: 'design_request_upgradebridge' };
seedRequest(intakeRoot, { ...bridge, email: undefined, phone: undefined, customerNote: undefined }, 1, 'sent');
const beforeBridgeReplay = folders.size;
result = post(bridge);
assert.equal(result.success, true, 'v2 payload must match v1 fingerprint when the proxy previously embedded phone in legacy note');
assert.equal(result.duplicate, true);
assert.equal(folders.size, beforeBridgeReplay);
assert.match(record(bridge.requestId).note, /Số điện thoại/);

const noEmail = { ...legacy, requestId: 'design_request_legacyphone', email: '', contact: '0912345678' };
result = post(noEmail);
assert.equal(result.success, true, 'legacy explicit empty email must accept the contact-only phone payload');
assert.equal(requestFolder(noEmail.requestId).getParents().next().name, 'Khach-chua-co-email');
assert.equal(record(noEmail.requestId).phone, '0912345678');

for (const [key, value] of [
  ['email', 'bad/name@example.com'], ['email', 'bad\\name@example.com'],
  ['phone', '0912+345678'], ['phone', '0912\t345678'], ['phone', '0912\r\n345678'], ['phone', '1234']
]) {
  assert.equal(post({ ...base, requestId: 'design_request_invalid', [key]: value }).code, 'INVALID_FIELD');
}

// Force two-level continuation by putting a pending nested request after more
// than the forty-folder scan budget, plus a pending legacy root request later.
for (let index = 0; index < 45; index++) {
  seedRequest(customerFolder, { ...base, requestId: 'design_request_seed_' + index.toString().padStart(3, '0') }, 2, 'sent');
}
const nestedQueued = { ...base, requestId: 'design_request_nestedqueue' };
seedRequest(customerFolder, nestedQueued);
const rootQueued = { ...legacy, requestId: 'design_request_rootqueue' };
seedRequest(intakeRoot, rootQueued, 1);
let iterations = 0;
while ((record(nestedQueued.requestId).emailStatus !== 'sent' || record(rootQueued.requestId).emailStatus !== 'sent') && iterations < 10) {
  context.retryPendingEmails();
  iterations++;
}
assert.equal(record(nestedQueued.requestId).emailStatus, 'sent', 'nested request beyond scan budget must eventually be retried');
assert.equal(record(rootQueued.requestId).emailStatus, 'sent', 'legacy root request must not starve behind a large customer folder');
assert.ok(iterations > 1, 'fixture must exercise saved continuation state');
assert.equal(messages.filter(message => message.subject.includes(nestedQueued.requestId)).length, 1);
assert.equal(messages.filter(message => message.subject.includes(rootQueued.requestId)).length, 1);

// Every model uses the exact same identity as the editor catalog, including
// models without a manufacturer code. No customer can inject an arbitrary name.
const catalog = { window: {} };
vm.runInNewContext(fs.readFileSync(new URL('../products.js', import.meta.url), 'utf8'), catalog);
assert.equal(context.INTAKE_PRODUCTS.length, catalog.window.ZORRO_PRODUCTS.length + 1);
for (const product of catalog.window.ZORRO_PRODUCTS) {
  const canonical = context.selectedProduct_({ product: product.name, productId: product.id, productCode: product.code });
  assert.equal(canonical.name, product.name);
  assert.equal(canonical.id, product.id);
  assert.equal(canonical.code, product.code);
}

const modelPrefix = '[Sản phẩm: Zorro Z91328C | Mã: Z91328C]\n\n';
const model = {
  ...base, requestId: 'design_request_model001', product: 'Classic', actualProduct: 'Zorro Z91328C',
  productId: 'z91328c', productCode: 'Z91328C', originalCustomerNote: 'Model-specific engraving',
  customerNote: modelPrefix + 'Model-specific engraving',
  note: modelPrefix + 'Model-specific engraving\n\nSố điện thoại: +84 912 345 678'
};
const beforeModelEmail = messages.length;
result = post(model);
assert.equal(result.success, true);
assert.equal(result.emailSent, true);
assert.equal(record(model.requestId).version, 3);
assert.equal(record(model.requestId).product, 'Zorro Z91328C');
assert.equal(record(model.requestId).productId, 'z91328c');
assert.equal(record(model.requestId).productCode, 'Z91328C');
assert.equal(record(model.requestId).note, 'Model-specific engraving');
assert.match(messages.at(-1).subject, /Thiết kế Zorro Z91328C/);
assert.match(messages.at(-1).body, /Mã sản phẩm: Z91328C/);
assert.match(messages.at(-1).htmlBody, /Yêu cầu thiết kế Zorro Z91328C/);
assert.equal(messages.at(-1).attachments[0].name, 'z91328c-mat-truoc.png');
assert.equal(messages.at(-1).attachments[1].name, 'z91328c-mat-sau.png');
assert.equal(post(model).duplicate, true);
assert.equal(messages.length, beforeModelEmail + 1);
assert.equal(post({ ...model, actualProduct: 'Zorro Z91820', productId: 'z91820', productCode: 'Z91820' }).code, 'REQUEST_CONFLICT');
assert.equal(post({ ...model, requestId: 'design_request_modelbad', productId: 'z91820' }).code, 'INVALID_FIELD');
assert.equal(post({ ...model, requestId: 'design_request_modelbad', productCode: 'Z91820' }).code, 'INVALID_FIELD');
assert.equal(post({ ...model, requestId: 'design_request_modelbad', actualProduct: 'Injected model' }).code, 'INVALID_FIELD');
assert.equal(post({ ...model, requestId: 'design_request_modelbad', product: 'Zorro Z91820' }).code, 'INVALID_FIELD');

// Requests accepted by deployed Classic-only v1/v2 scripts retain their wire
// fingerprint during upgrade and must not produce another folder/email.
const oldModelV1 = { ...model, requestId: 'design_request_modelv1' };
const oldModelV2 = { ...model, requestId: 'design_request_modelv2' };
const beforeModelUpgrade = messages.length;
seedRequest(intakeRoot, { ...oldModelV1, actualProduct: undefined, productId: undefined, productCode: undefined, originalCustomerNote: undefined }, 1, 'sent');
seedRequest(intakeRoot, { ...oldModelV2, actualProduct: undefined, productId: undefined, productCode: undefined, originalCustomerNote: undefined }, 2, 'sent');
const beforeModelUpgradeFolders = folders.size;
assert.equal(post(oldModelV1).duplicate, true);
assert.equal(post(oldModelV2).duplicate, true);
assert.equal(folders.size, beforeModelUpgradeFolders);
assert.equal(messages.length, beforeModelUpgrade);
assert.match(record(oldModelV1.requestId).note, /Sản phẩm: Zorro Z91328C/);
assert.match(record(oldModelV2.requestId).note, /Sản phẩm: Zorro Z91328C/);
assert.equal(post({ ...base, actualProduct: model.actualProduct, productId: model.productId, productCode: model.productCode, requestId: legacy.requestId, email: legacy.email, contact: legacy.contact, phone: legacy.phone, customerNote: legacy.customerNote, note: legacy.note }).code, 'REQUEST_CONFLICT', 'an old Classic request cannot be relabeled as a model without the legacy model prefix');
const emptyModelV2 = { ...model, requestId: 'design_request_empty_modelv2', customerNote: modelPrefix, originalCustomerNote: undefined };
seedRequest(intakeRoot, { ...emptyModelV2, actualProduct: undefined, productId: undefined, productCode: undefined }, 2);
assert.equal(post(emptyModelV2).success, true);
assert.match(messages.at(-1).subject, /Thiết kế Zorro Z91328C/, 'legacy model prefix without a customer note must still label upgraded email correctly');

const fullOriginal = 'n'.repeat(3000);
const modelPhoneSuffix = '\n\nSố điện thoại: +84 912 345 678';
const longModel = {
  ...model, requestId: 'design_request_modellong', originalCustomerNote: fullOriginal,
  customerNote: modelPrefix + fullOriginal.slice(0, 3000 - modelPrefix.length),
  note: modelPrefix + fullOriginal.slice(0, 3000 - modelPrefix.length - modelPhoneSuffix.length) + modelPhoneSuffix
};
assert.equal(post(longModel).success, true);
assert.equal(record(longModel.requestId).note, fullOriginal);

// Emulate an owner's currently deployed v3 allowlist predating the new model.
// It rejects before writing; the proxy's bounded Classic retry saves the order.
const newModel = {
  ...base, requestId: 'design_request_z92070_bridge', product: 'Classic', actualProduct: 'Zorro Z92070',
  productId: 'z92070', productCode: 'Z92070', originalCustomerNote: 'Khắc mẫu mới',
  customerNote: '[Sản phẩm: Zorro Z92070 | Mã: Z92070]\n\nKhắc mẫu mới',
  note: '[Sản phẩm: Zorro Z92070 | Mã: Z92070]\n\nKhắc mẫu mới\n\nSố điện thoại: +84 912 345 678'
};
const newModelIndex = context.INTAKE_PRODUCTS.findIndex(product => product[0] === 'z92070');
assert.ok(newModelIndex >= 0);
const [newModelIdentity] = context.INTAKE_PRODUCTS.splice(newModelIndex, 1);
const beforeOldModelFolders = folders.size;
const beforeOldModelMail = messages.length;
assert.equal(post(newModel).code, 'INVALID_FIELD');
assert.equal(folders.size, beforeOldModelFolders);
assert.equal(messages.length, beforeOldModelMail);
const compatibilityPayload = request => ({ ...request, actualProduct: 'Classic', productId: 'classic', productCode: '', originalCustomerNote: request.customerNote });
result = post(compatibilityPayload(newModel));
assert.equal(result.success, true);
assert.equal(result.emailSent, true);
assert.equal(record(newModel.requestId).product, 'Classic');
assert.match(record(newModel.requestId).note, /Sản phẩm: Zorro Z92070 \| Mã: Z92070/);
assert.match(messages.at(-1).body, /Sản phẩm: Zorro Z92070 \| Mã: Z92070/);
const fallbackSavedFolderCount = folders.size;
const fallbackSavedMailCount = messages.length;
context.INTAKE_PRODUCTS.splice(newModelIndex, 0, newModelIdentity);
result = post(newModel);
assert.equal(result.success, true, 'after Google upgrade the original model payload must match the saved compatibility request');
assert.equal(result.duplicate, true);
assert.equal(folders.size, fallbackSavedFolderCount);
assert.equal(messages.length, fallbackSavedMailCount);
assert.equal(post({ ...newModel, originalCustomerNote: 'Changed note', customerNote: newModel.customerNote + ' changed', note: newModel.note + ' changed' }).code, 'REQUEST_CONFLICT');

// A pending compatibility order can be retried after upgrade and mailed once
// with the actual model title, without creating another order.
context.INTAKE_PRODUCTS.splice(newModelIndex, 1);
quota = 0;
const newModelPending = { ...newModel, requestId: 'design_request_z92070_pending' };
assert.equal(post(compatibilityPayload(newModelPending)).emailSent, false);
const pendingCompatibilityFolders = folders.size;
context.INTAKE_PRODUCTS.splice(newModelIndex, 0, newModelIdentity);
quota = 100;
result = post(newModelPending);
assert.equal(result.duplicate, true);
assert.equal(result.emailSent, true);
assert.equal(folders.size, pendingCompatibilityFolders);
assert.match(messages.at(-1).subject, /Thiết kế Zorro Z92070/);
post(newModelPending);
assert.equal(messages.filter(message => message.subject.includes(newModelPending.requestId)).length, 1);

console.log('Apps Script checks passed: canonical model metadata/mail, Classic-only deployment replay, email-grouped folders, phone metadata, nested retry, storage recovery, authorization and quota fallback. No cloud requests or real mail.');
