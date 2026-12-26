'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const source = fs.readFileSync(path.join(__dirname, '../renderer/wallpaper-catalog.js'), 'utf8');
const list = { mode: 'library', monitor: 0 };
const key = i => i.toString(16).padStart(64, '0');
const jpeg = 'data:image/jpeg;base64,/9j/2Q==';
const common = (n = 1) => ({ items: Array.from({ length: n }, (_, i) => ({
  key: key(i), title: 'Wallpaper ' + i, kind: 'scene', type: 'preview', updated: i, size: 20, hasPreview: true
})), monitorCount: 2, playlists: [{ id: key(45), title: 'Favourites', count: 2 }] });
function create(host) {
  const window = { LiuliHost: { wallpaperEngine: host } };
  vm.runInNewContext(source, { window, crypto: webcrypto });
  return window.LiuliWallpaperCatalog.create();
}
const tick = () => new Promise(resolve => setImmediate(resolve));

test('catalog forwards source options and returns only normalized fields, without privileged paths', async () => {
  let request;
  const data = common(2);
  data.items[0].file = 'not exposed';
  data.items[1].hasPreview = false;
  data.items.push({ ...data.items[0], key: 'not-an-id' }, data.items[0]);
  data.playlists[0].files = ['not exposed'];
  const catalog = create(args => { request = args; return data; });
  const rows = await catalog.list({ mode: 'playlist', monitor: 1, playlistId: key(45), refresh: true });
  assert.equal(request.action, 'list');
  assert.equal(request.monitor, 1);
  assert.equal(request.playlistId, key(45));
  assert.equal(request.refresh, true);
  assert.match(request.id, /^[a-zA-Z0-9_-]{1,128}$/);
  assert.equal(rows.count, 2);
  assert.equal(rows.items.length, 2);
  assert.deepEqual(structuredClone(rows.playlists), common().playlists);
  assert.equal(rows.monitorCount, 2);
  assert(!JSON.stringify(rows).includes('not exposed'));
  for (const input of ['', key(90), key(1), 'bad/file']) assert.equal(await catalog.thumbnail(input), '');
  assert.equal(request.action, 'list');
  await assert.rejects(catalog.list({ mode: 'library', monitor: -2 }), /显示器/);
  await assert.rejects(catalog.list({ mode: 'playlist', playlistId: 'unsafe' }), /来源/);
});

test('thumbnail queue caps work at three, shares pending requests and observes revisions', async () => {
  const jobs = new Map();
  let submitted = 0, max = 0, revision = 1;
  const catalog = create(({ action, key: asset }) => {
    if (action === 'list') {
      const rows = common(24);
      rows.items[0].updated = revision;
      return rows;
    }
    submitted++;
    return new Promise(resolve => {
      jobs.set(asset, () => { jobs.delete(asset); resolve({ dataUrl: jpeg }); });
      max = Math.max(max, jobs.size);
    });
  });
  const rows = await catalog.list(list);
  const batch = rows.items.map(row => catalog.thumbnail(row.key));
  batch.push(catalog.thumbnail(key(3)), catalog.thumbnail(key(1)));
  assert.equal(jobs.size, 3);
  while (jobs.size) {
    [...jobs.values()].forEach(finish => finish());
    await tick();
  }
  assert((await Promise.all(batch)).every(value => value === jpeg));
  assert.equal(max, 3);
  assert.equal(submitted, 24);
  assert.equal(await catalog.thumbnail(key(0)), jpeg);
  revision++;
  await catalog.list(list);
  const newer = catalog.thumbnail(key(0));
  assert.equal(submitted, 25);
  jobs.get(key(0))();
  assert.equal(await newer, jpeg);
});

test('cancel settles local promises, releases only started jobs and rejects stale list replies', async () => {
  const calls = [], lists = [];
  const catalog = create(args => {
    calls.push(args);
    if (args.action === 'list') return new Promise(resolve => lists.push(resolve));
    if (args.action === 'thumbnail') return new Promise(() => {});
  });
  const old = catalog.list(list);
  const next = catalog.list({ ...list, monitor: 1 });
  await assert.rejects(old, { name: 'AbortError' });
  assert.equal(calls[1].action, 'cancel');
  assert.equal(calls[0].id, calls[1].id);
  lists[1](common(9));
  const rows = await next;
  lists[0](common());
  await tick();
  const batch = rows.items.map(row => catalog.thumbnail(row.key));
  catalog.cancel();
  assert((await Promise.all(batch)).every(url => url === ''));
  const ids = calls.filter(x => x.action === 'thumbnail').map(x => x.id);
  assert.equal(ids.length, 3);
  assert.deepEqual(calls.filter(x => x.action === 'cancel').slice(1).map(x => x.id), ids);
  const retry = catalog.list(list);
  lists[2](common());
  assert.equal((await retry).count, 1);
  const pending = catalog.list(list);
  catalog.dispose();
  await assert.rejects(pending, { name: 'AbortError' });
  const length = calls.length;
  await assert.rejects(catalog.list(list), { name: 'AbortError' });
  assert.equal(await catalog.thumbnail(key(0)), '');
  catalog.dispose();
  assert.equal(calls.length, length);
});

test('LRU respects lookup order, refresh invalidates cached tiles, failures leave placeholders', async () => {
  const calls = [];
  const catalog = create(({ action, key: asset }) => {
    if (action === 'list') return common(104);
    calls.push(asset);
    if (asset === key(98)) throw new Error('private path');
    if (asset === key(99)) return { dataUrl: 'data:image/svg+xml,<svg/>' };
    if (asset === key(100)) return { dataUrl: 'data:image/jpeg;base64,' + 'a'.repeat(256 * 1024) };
    return { dataUrl: jpeg };
  });
  await catalog.list(list);
  for (let i = 0; i < 96; i++) assert.equal(await catalog.thumbnail(key(i)), jpeg);
  await catalog.thumbnail(key(0));
  await catalog.thumbnail(key(96));
  await catalog.thumbnail(key(0));
  assert.equal(calls.length, 97);
  await catalog.thumbnail(key(1));
  assert.equal(calls.length, 98);
  await catalog.list({ ...list, refresh: true });
  await catalog.thumbnail(key(0));
  assert.equal(calls.length, 99);
  for (const index of [98, 99, 100]) assert.equal(await catalog.thumbnail(key(index)), '');
});

test('catalog errors are translated without exposing host exceptions', async () => {
  for (const host of [() => { throw Error('private path'); }, () => Promise.reject(Error('private path')),
    () => ({ error: 'timeout' }), () => ({ error: 'no-playlist' }), () => ({ error: 'private path' }), () => null]) {
    await assert.rejects(create(host).list(list), e => /[\u4e00-\u9fff]/.test(e.message) && !e.message.includes('private'));
  }
});
