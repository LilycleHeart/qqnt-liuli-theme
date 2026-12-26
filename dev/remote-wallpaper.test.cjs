'use strict';
// Fully offline: simulate QQ's scoped bridge and a chain of DNS/HTTP replies.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { Readable } = require('node:stream');
const create = require('../remote-wallpaper.cjs');
const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+VSs8AAAAASUVORK5CYII=', 'base64');
const ok = { type: 'image/png', body: image };
const address = 'https://wallpapers.example.com/random?private-key=do-not-log';
const sender = (url, id = 'current') => Object.assign(new EventEmitter(), {
  async executeJavaScript(js) {
    assert.equal(js, "localStorage.getItem('liuli-dsh-remote-wallpaper')");
    return JSON.stringify({ id, url });
  },
  isDestroyed: () => false
});
function fixture(sequence = [], extra = {}) {
  const requests = [], lookups = [];
  const fetch = create({
    async resolve(name) {
      lookups.push(name);
      return [{ address: '93.184.216.34', family: 4 }];
    },
    request(url, options, cb) {
      const reply = sequence[requests.length];
      requests.push({ url, options });
      if (reply) {
        const data = reply.chunks || [reply.body || Buffer.alloc(0)];
        const response = Readable.from(data);
        response.headers = { 'content-type': reply.type || '', ...reply.headers };
        response.statusCode = reply.code || 200;
        queueMicrotask(() => cb(response));
      }
      return new EventEmitter();
    }, ...extra
  });
  return { fetch, requests, lookups, run: url => fetch(sender(url || address), { id: 'current' }) };
}

test('direct image uses verified DNS, no cookies, redirects or QQ session', async () => {
  const f = fixture([ok]);
  assert.deepEqual(await f.run(), { type: 'image/png', base64: image.toString('base64') });
  const [{ url, options }] = f.requests;
  assert.equal(url.href, address);
  assert.equal(options.agent, false);
  assert.deepEqual(Object.keys(options.headers), ['Accept', 'Cache-Control']);
  assert.deepEqual(f.lookups, ['wallpapers.example.com']);
  options.lookup(url.hostname, {}, (err, ip, family) => {
    assert.equal(err, null);
    assert.equal(ip, '93.184.216.34');
    assert.equal(family, 4);
  });
});

test('relative redirects and a JSON image reference validate every hop and do not forward the old query', async () => {
  const f = fixture([
    { code: 302, headers: { location: './latest' } },
    { type: 'application/json; charset=utf-8', body: Buffer.from('{"data":{"url":"https://cdn.example.com/one.png"}}') }, ok
  ]);
  assert.equal((await f.run()).type, 'image/png');
  assert.deepEqual(f.lookups, ['wallpapers.example.com', 'wallpapers.example.com', 'cdn.example.com']);
  assert.deepEqual(f.requests.slice(1).map(r => r.url.search), ['', '']);
});

test('non-HTTPS, private, mapped, reserved and mixed DNS addresses are never requested', async () => {
  const f = fixture();
  for (const url of ['http://example.com', 'file:///x', 'https://a:b@example.com', 'https://example.com:8080/',
    'https://localhost', 'https://service.lan', 'https://127.0.0.1', 'https://2130706433', 'https://10.2.0.1',
    'https://169.254.169.254', 'https://192.168.0.1', 'https://172.16.0.1', 'https://[::1]', 'https://[::ffff:7f00:1]',
    'https://[fc00::64]', 'https://[2001:db8::1]', 'https://[2002:7f00:1::]']) {
    assert.equal((await f.run(url)).error, 'address', url);
  }
  assert.equal(f.requests.length, 0);
  const privateDns = fixture([], { resolve: async () => [
    { address: '93.184.216.34', family: 4 }, { address: '127.0.0.2', family: 4 }
  ] });
  assert.equal((await privateDns.run()).error, 'address');
  assert.equal(privateDns.requests.length, 0);
  for (const unsafe of [
    { code: 301, headers: { location: 'https://10.0.0.1' } },
    { type: 'application/json', body: Buffer.from('{"url":"https://[::1]/"}') }
  ]) {
    const redirect = fixture([unsafe]);
    assert.equal((await redirect.run()).error, 'address');
    assert.equal(redirect.requests.length, 1);
  }
});

test('bound redirects, actual and declared size, and reject markup or mismatched types', async () => {
  const redirect = fixture(Array(5).fill({ code: 307, headers: { location: '/next' } }));
  assert.equal((await redirect.run()).error, 'redirect');
  assert.equal(redirect.requests.length, 5);
  for (const [item, error] of [
    [{ headers: { 'content-length': '999999999' } }, 'size'],
    [{ chunks: [Buffer.alloc(8 * 1024 * 1024), image] }, 'size'],
    [{ type: 'application/json', body: Buffer.alloc(65537) }, 'size'],
    [{ type: 'image/png', body: Buffer.from('<svg><script/></svg>') }, 'format'],
    [{ type: 'image/webp', body: image }, 'format'], [{ code: 404 }, 'network']
  ]) assert.deepEqual(await fixture([item]).run(), { error });
  const bad = fixture([], { resolve: async () => { throw new Error(address); } });
  assert.deepEqual(await bad.run(), { error: 'network' });
});

test('stale, duplicate, cancellation, destroyed window and deadline paths clean up', async () => {
  const f = fixture([], { timeout: 1000 });
  const wc = sender(address);
  assert.equal(await f.fetch(wc, { id: 'old' }), null);
  const pending = f.fetch(wc, { id: 'current' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(await f.fetch(wc, { id: 'current' }), null);
  await f.fetch(wc, { id: 'current', cancel: true });
  assert.deepEqual(await pending, { error: 'timeout' });
  assert.equal(f.requests.length, 1);
  assert(f.requests[0].options.signal.aborted);
  assert.equal(wc.listenerCount('destroyed'), 0);
  const next = f.fetch(wc, { id: 'current' });
  await new Promise(resolve => setImmediate(resolve));
  wc.emit('destroyed');
  assert.deepEqual(await next, { error: 'timeout' });
  const stalled = fixture([], { timeout: 10, resolve: () => new Promise(() => {}) });
  assert.deepEqual(await stalled.run(), { error: 'timeout' });
});
