'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const createEngine = require('../wallpaper-engine.cjs');

const open = { action: 'open', id: 'test-1', mode: 'current', monitor: 0 };
const read = ticket => ({ action: 'read', id: open.id, ticket });
const close = ticket => ({ action: 'close', id: open.id, ticket });
const gif = Buffer.from('GIF89a1234567');
const jpg = Buffer.from('ffd8ff001122334455667788', 'hex');
const mp4 = Buffer.from('000000186674797069736f6d', 'hex');

function page(config = open) {
  return Object.assign(new EventEmitter(), {
    config, isDestroyed: () => false, async executeJavaScript(query) {
      assert.equal(query, "localStorage.getItem('liuli-dsh-wallpaper-engine')");
      return JSON.stringify(this.config);
    }
  });
}

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'liuli-we-fixture-'));
  t.after(() => {
    assert.equal(path.dirname(root), os.tmpdir());
    assert.match(path.basename(root), /^liuli-we-fixture-\w{6}$/);
    fs.rmSync(root, { force: true, recursive: true });
  });
  const write = (name, data) => {
    const file = path.join(root, name);
    fs.writeFileSync(file, data);
    return file;
  };
  const file = write('secret-video.mp4', mp4);
  const preview = write('secret-preview.gif', gif);
  const info = { running: true, current: file, source: 'api', monitorCount: 2, playlist: [file, preview] };
  const item = { file, preview, type: 'video', count: 1, id: 'opaque-project' };
  const discover = async () => info;
  const select = async () => item;
  const handle = createEngine({ discover, select });
  const wc = page();
  return { write, item, wc, handle, discover, select };
}

test('detect only returns metadata, selection uses the active config, unchanged current skips file transfer', async t => {
  const { item, wc, handle } = fixture(t);
  fs.unlinkSync(item.file);
  assert.deepEqual(await handle(wc, { action: 'detect', monitor: 0 }), {
    source: 'api', available: true, running: true, monitorCount: 2, playlistCount: 2
  });
  assert.deepEqual(await handle(wc, { ...open, previous: item.id }), {
    selected: item.id, unchanged: true, count: 1, source: 'api', monitorCount: 2
  });
  assert.equal(wc.listenerCount('destroyed'), 0);
  for (const patch of [{ id: '../bad' }, {mode: 'other'}, { monitor: 32 }, { monitor: 0.5 }, {previous: item.file}]) {
    assert.equal((await handle(wc, { ...open, ...patch })).error, 'invalid');
  }
  for (const patch of [{ monitor: 1 }, { mode: 'library' }, { id: 'replaced' }]) {
    assert.equal((await handle(wc, { ...open, ...patch })).error, 'stale');
  }
  const changed = createEngine({ discover: async () => { wc.config = { ...open, monitor: 1 }; return {}; },
    select: async () => item });
  assert.equal((await changed(wc, open)).error, 'stale');
});

test('bounded sequential video read, ticket isolation, preview after final chunk and explicit cleanup', async t => {
  const { item, wc, handle, write } = fixture(t);
  const data = Buffer.concat([mp4, Buffer.alloc(2130796, 7)]);
  fs.writeFileSync(item.file, data);
  const stream = await handle(wc, { ...open, file: write('ignored.jpg', jpg), type: 'image' });
  const { ticket } = stream;
  assert(!JSON.stringify(stream).includes('secret'));
  assert.equal(stream.mime, 'video/mp4');
  assert.equal(stream.size, data.length);
  assert.equal(stream.hasPreview, true);
  assert.equal((await handle(page(), read(ticket))).error, 'stale');
  assert.equal((await handle(wc, close('wrong'))).error, 'stale');
  assert.equal((await handle(wc, { ...read(ticket), id: 'other' })).error, 'stale');
  assert.equal((await handle(wc, open)).error, 'busy');
  const first = handle(wc, read(ticket));
  assert.equal((await handle(wc, read(ticket))).error, 'busy');
  const chunks = [await first];
  while (chunks.length < 5 && !chunks.at(-1).done) chunks.push(await handle(wc, read(ticket)));
  assert.equal(chunks.length, 3);
  assert.equal(chunks.at(-1).done, true);
  assert(chunks.every(part => Buffer.byteLength(part.base64, 'base64') <= 1024 * 1024));
  assert.deepEqual(Buffer.from(chunks.map(part => part.base64).join(''), 'base64'), data);
  const alt = await handle(wc, { ...read(ticket), action: 'preview' });
  assert.equal(alt.ticket, ticket);
  assert.equal(alt.type, 'preview');
  assert.equal(alt.mime, 'image/gif');
  assert.equal(alt.hasPreview, false);
  assert.deepEqual(await handle(wc, read(ticket)), { base64: gif.toString('base64'), done: true });
  assert.deepEqual(await handle(wc, close(ticket)), { closed: true });
  assert.equal((await handle(wc, read(ticket))).error, 'stale');
  assert.equal(wc.listenerCount('destroyed'), 0);
});

test('video fallback, image signatures, size caps and unavailable or malformed files', async t => {
  const { item, wc, handle, write } = fixture(t);
  fs.truncateSync(item.file, 100 * 1024 * 1024 + 1);
  let stream = await handle(wc, open);
  assert.equal(stream.type, 'preview');
  await handle(wc, close(stream.ticket));
  fs.writeFileSync(item.file, '<html>not a movie</html>');
  stream = await handle(wc, open);
  assert.equal(stream.type, 'preview');
  await handle(wc, close(stream.ticket));
  item.preview = '';
  assert.equal((await handle(wc, open)).error, 'format');
  for (const [name, bytes, mime] of [
    ['test.webm', Buffer.from('1a45dfa3800102037765626d', 'hex'), 'video/webm'],
    ['test.JPG', jpg, 'image/jpeg'],
    ['test.png', Buffer.from('89504e470d0a1a0a0000000d', 'hex'), 'image/png'],
    ['test.webp', Buffer.from('RIFF1234WEBP'), 'image/webp'],
    ['test.gif', gif, 'image/gif']
  ]) {
    item.type = mime.startsWith('video/') ? 'video' : 'image';
    item.file = write(name, bytes);
    stream = await handle(wc, open);
    assert.equal(stream.mime, mime);
    await handle(wc, close(stream.ticket));
  }
  fs.truncateSync(item.file, 16 * 1024 * 1024 + 1);
  assert.equal((await handle(wc, open)).error, 'size');
  item.file = write('mismatch.png', jpg);
  assert.equal((await handle(wc, open)).error, 'format');
  item.file = write('script.html', jpg);
  assert.equal((await handle(wc, open)).error, 'format');
  fs.unlinkSync(item.file);
  assert.deepEqual(await handle(wc, open), {error:'read'});
  item.file = '\\\\server\\share\\file.png';
  assert.equal((await handle(wc, open)).error, 'unsupported');
  assert.equal(wc.listenerCount('destroyed'), 0);
});

test('pending operations are cancelled on close, destruction and timeout; errors never include paths', async t => {
  const { select, item, wc } = fixture(t);
  let resume;
  const handle = createEngine({ discover: () => new Promise(resolve => { resume = resolve; }), select });
  const opening = handle(wc, open);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(await handle(wc, close()), {closed: true});
  assert.deepEqual(await opening, {error:'stale'});
  resume({});
  const pending = handle(wc, open);
  wc.emit('destroyed');
  assert.deepEqual(await pending, {error:'stale'});
  const timeout = createEngine({ discover: () => new Promise(() => {}), select, timeout: 15 });
  assert.deepEqual(await timeout(wc, open), {error:'timeout'});
  for (const reason of ['no-current','no-playlist','no-library','unsupported', item.file]) {
    const failing = createEngine({ discover: async () => ({}), select: async () => { throw new Error(reason); } });
    assert.deepEqual(await failing(wc, open), {error:reason === item.file ? 'read' : reason});
  }
  assert.equal(wc.listenerCount('destroyed'), 0);
});

test('idle and destroyed transfers release handles; playlist and library always reselect', async t => {
  const { discover, item, wc } = fixture(t);
  const handle = createEngine({ discover, select: async (_, opts) => {
    assert.equal(opts.previous, item.id);
    return item;
  }, timeout: 150 });
  for (const mode of ['playlist','library']) {
    wc.config = { ...open, mode, previous: item.id };
    const stream = await handle(wc, wc.config);
    assert(stream.ticket);
    if (mode === 'playlist') wc.emit('destroyed');
    else await new Promise(resolve => setTimeout(resolve, 200));
    assert.deepEqual(await handle(wc, read(stream.ticket)), {error:'stale'});
    assert.equal(wc.listenerCount('destroyed'), 0);
  }
});
