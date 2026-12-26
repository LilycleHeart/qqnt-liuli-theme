'use strict';

// Offline fixtures. A minimal image adapter records resize requests and
// prevents Node tests from needing Electron, Steam or the user's projects.
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs/promises');
const createEngine = require('../wallpaper-engine.cjs');
const { createDiscovery } = require('../we-discovery.cjs');

const list = { action: 'list', mode: 'library', monitor: 0 };
const request = { action: 'open', mode: 'library', monitor: 0, id: 'pick' };
const gif = Buffer.from('GIF89a\x20\x03\x58\x02\x00\x00\x00', 'binary');
const jpg = Buffer.from('ffd8ffc0000b080258032001011100ffd9', 'hex');
const mp4 = Buffer.from('000000186674797069736f6d00000200', 'hex');

function page() {
  return Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    async executeJavaScript(script) {
      assert.equal(script, "localStorage.getItem('liuli-dsh-wallpaper-engine')");
      return JSON.stringify(this.config);
    }
  });
}

async function fixture(t) {
  const tmp = await fs.realpath(os.tmpdir());
  const dir = await fs.mkdtemp(path.join(tmp, 'liuli-catalog-'));
  t.after(async () => {
    assert.equal(await fs.realpath(dir), dir);
    assert.equal(path.dirname(dir), tmp);
    assert.match(path.basename(dir), /^liuli-catalog-\w{6}$/);
    await fs.rm(dir, { recursive: true, force: true });
  });
  const workshop = path.join(dir, 'private-workshop');
  const info = { root: path.join(dir, 'engine'), workshopRoots: [workshop], playlist: [],
    playlists: [], monitorCount: 2, source: 'config' };
  const add = async (name, meta, files, root = workshop) => {
    const folder = path.join(root, name);
    await fs.mkdir(folder, { recursive: true });
    await fs.writeFile(path.join(folder, 'project.json'), JSON.stringify(meta));
    for (const [file, data] of Object.entries(files)) await fs.writeFile(path.join(folder, file), data);
    return folder;
  };
  const sizes = [];
  const image = { isEmpty: () => false, getSize: () => ({ width: 800, height: 600 }),
    resize(options) { sizes.push(options); return this; }, toJPEG: () => jpg };
  const nativeImage = { createFromBuffer: () => image, createThumbnailFromPath: async () => image };
  const discover = async () => info;
  return { info, workshop, add, nativeImage, sizes, image, discover, wc: page(), host: createEngine({ discover, nativeImage }) };
}

test('catalog exposes only bounded display metadata and authorizes thumbnails per window', async t => {
  const { add, wc, host, sizes } = await fixture(t);
  await add('1', { type: 'scene', file: 'sky.json', preview: 'img.gif', title: '海/Sea', private: 'secret' },
    { 'sky.pkg': 'opaque', 'img.gif': gif });
  await add('2', { preset: { enabled: true }, dependency: '1', preview: 'own.jpg', title: 'Preset' }, { 'own.jpg': jpg });
  await add('3', { type: 'video', file: 'movie.mp4', title: 'C:\\secret\\film.mp4' }, { 'movie.mp4': mp4 });
  await add('4', { type: 'web', file: 'index.htm', preview: 'p.jpg' }, { 'index.htm': 'not executed', 'p.jpg': jpg });
  await add('5', { type: 'application', file: 'x.exe', preview: 'p.jpg' }, { 'x.exe': 'MZ', 'p.jpg': jpg });
  const rows = await host(wc, list);
  assert.equal(rows.monitorCount, 2);
  assert.equal(rows.count, 4);
  assert.deepEqual(rows.items.map(x => x.kind).sort(), ['preset', 'scene', 'video', 'web']);
  assert(!/secret|private-workshop|project\.json|img\.gif|movie\.mp4/.test(JSON.stringify(rows)));
  for (const row of rows.items) {
    assert.deepEqual(Object.keys(row).sort(), ['hasPreview', 'key', 'kind', 'size', 'title', 'type', 'updated']);
    assert.match(row.key, /^[a-f0-9]{64}$/);
    assert(row.size > 0 && row.updated > 0);
    const thumb = { action: 'thumbnail', key: row.key };
    assert.deepEqual(await host(page(), thumb), { dataUrl: '' });
    const result = await host(wc, thumb);
    assert.equal(result.dataUrl, row.kind === 'video' ? '' : 'data:image/jpeg;base64,' + jpg.toString('base64'));
    if (row.kind === 'scene') assert.equal(row.title, '海/Sea');
  }
  assert.equal(sizes.length, 3);
  for (const size of sizes) assert.deepEqual(size, { width: 293, height: 220, quality: 'good' });
  assert.equal(wc.listenerCount('destroyed'), 0);
});

test('stable keys survive edits and fresh host creation, while deleted items never fall back to random', async t => {
  const { add, host, discover, info, wc } = await fixture(t);
  const folder = await add('1', { type: 'image', file: 'f.jpg', title: 'One' }, { 'f.jpg': jpg });
  await add('2', { type: 'image', file: 'f.jpg', title: 'Two' }, { 'f.jpg': jpg });
  const file = path.join(folder, 'f.jpg');
  info.current = file;
  const a = (await host(wc, list)).items.find(x => x.title === 'One');
  const pick = { ...request, projectKey: a.key };
  wc.config = request;
  assert.equal((await host(wc, pick)).error, 'stale');
  wc.config = pick;
  const first = await host(wc, pick);
  assert.equal(first.projectKey, a.key);
  assert.equal(first.kind, 'image');
  assert.equal(first.title, 'One');
  await host(wc, { action: 'close', id: pick.id, ticket: first.ticket });
  await fs.appendFile(file, 'update');
  const fresh = createEngine({ discover });
  const second = await fresh(wc, { ...pick, previous: first.selected });
  assert.equal(second.projectKey, first.projectKey);
  assert.notEqual(second.selected, first.selected);
  const read = await fresh(wc, { action: 'read', id: pick.id, ticket: second.ticket });
  assert(read.done);
  assert.deepEqual(Buffer.from(read.base64, 'base64'), await fs.readFile(file));
  await fresh(wc, { action: 'close', id: pick.id });
  wc.config = { ...request, mode: 'current' };
  const current = await fresh(wc, wc.config);
  assert.equal(current.projectKey, a.key);
  await fresh(wc, { action: 'close', id: pick.id });
  await fs.unlink(file);
  wc.config = pick;
  assert.equal((await host(wc, pick)).error, 'no-project');
  assert.deepEqual(await host(wc, { action: 'thumbnail', key: a.key }), { dataUrl: '' });
  assert.equal((await host(wc, { ...list, refresh: true })).count, 1);
});

test('named lists refresh, preserve stable ids on edit, and exclude network references', async () => {
  const root = 'C:\\Games\\wallpaper_engine', a = 'C:\\Games\\one.jpg', b = 'D:\\two.mp4';
  const lists = [{ name: 'Morning', items: [a, a, 'https://example.com/photo', '\\\\server\\dir\\a'] },
    { name: 'Night', items: [{ file: b }] }];
  let probes = 0;
  const discover = createDiscovery({ probe: async () => { probes++; return { root }; },
    stat: async file => ({ mtimeMs: 1, isDirectory: () => file === root, isFile: () => false }),
    read: async file => file.endsWith('config.json') ? JSON.stringify({ general: { playlists: lists } }) : '' });
  const first = await discover({ needCurrent: false });
  assert.equal(first.playlists.length, 2);
  assert.deepEqual(first.playlists[0].files, [a]);
  assert.match(first.playlists[0].id, /^[a-f0-9]{64}$/);
  lists[0].items.push(b);
  lists.reverse();
  assert.equal((await discover({ needCurrent: false })).playlists[0].name, 'Morning');
  const fresh = await discover({ needCurrent: false, refresh: true });
  assert.equal(probes, 2);
  assert.equal(fresh.playlists[1].id, first.playlists[0].id);
  assert.deepEqual(fresh.playlists[1].files, [a, b]);
});

test('named selection stays within the requested list and checks configuration again before opening', async t => {
  const { add, host, info, wc } = await fixture(t);
  const a = await add('1', { type: 'image', file: 'a.jpg', title: 'One' }, { 'a.jpg': jpg });
  const b = await add('2', { type: 'image', file: 'b.jpg', title: 'Two' }, { 'b.jpg': jpg });
  const playlistId = 'b'.repeat(64);
  info.playlist = [path.join(a, 'a.jpg')];
  info.playlists = [{ id: playlistId, name: 'Night', files: [path.join(b, 'b.jpg')] }];
  const follow = await host(wc, { ...list, mode: 'playlist', monitor: 1 });
  assert.equal(follow.items[0].title, 'One');
  assert.deepEqual(follow.playlists, [{ id: playlistId, title: 'Night', count: 1 }]);
  const fixed = await host(wc, { ...list, mode: 'playlist', monitor: 1, playlistId });
  assert.equal(fixed.items[0].title, 'Two');
  const pick = { ...request, monitor: 1, mode: 'playlist', playlistId, projectKey: fixed.items[0].key };
  wc.config = { ...pick, playlistId: '' };
  assert.equal((await host(wc, pick)).error, 'stale');
  wc.config = { ...pick, projectKey: follow.items[0].key };
  assert.equal((await host(wc, wc.config)).error, 'no-project');
  wc.config = pick;
  const opened = await host(wc, pick);
  assert.equal(opened.title, 'Two');
  await host(wc, { action: 'close', id: pick.id });
  info.playlists = [];
  assert.equal((await host(wc, pick)).error, 'no-playlist');
  wc.config = { ...request, projectKey: pick.projectKey };
  assert.equal((await host(wc, wc.config)).title, 'Two');
  await host(wc, { action: 'close', id: pick.id });
});

test('cancel, source switching and window destruction discard concurrent scans and thumbnail queues', async t => {
  const { add, info, wc, image } = await fixture(t);
  const waiters = [];
  const host = createEngine({ discover: () => new Promise(resolve => waiters.push(resolve)), timeout: 800 });
  const old = host(wc, { ...list, id: 'old' });
  const next = host(wc, { ...list, id: 'next' });
  assert.equal((await old).error, 'stale');
  assert.equal((await host(page(), { action: 'cancel', id: 'next' })).error, 'stale');
  assert.deepEqual(await host(wc, { action: 'cancel', id: 'next' }), { closed: true });
  assert.equal((await next).error, 'stale');
  for (const resolve of waiters) resolve(info);
  assert.equal(wc.listenerCount('destroyed'), 0);
  await add('1', { type: 'image', file: 'img.gif' }, { 'img.gif': gif });
  const hold = [];
  const slow = createEngine({ discover: async () => info,
    nativeImage: { createThumbnailFromPath: () => new Promise(resolve => hold.push(resolve)) } });
  const { key } = (await slow(wc, list)).items[0];
  const calls = Array.from({ length: 16 }, (_, i) => slow(wc, { action: 'thumbnail', key, id: 't' + i }));
  assert.equal(wc.listenerCount('destroyed'), 1);
  const start = Date.now();
  while (hold.length < 3 && Date.now() - start < 1200) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(hold.length, 3);
  wc.emit('destroyed');
  assert((await Promise.all(calls)).every(v => v.error === 'stale'));
  for (const release of hold) release(image);
  assert.equal(wc.listenerCount('destroyed'), 0);
  const timeout = createEngine({ discover: () => new Promise(() => {}), timeout: 10 });
  assert.equal((await timeout(wc, list)).error, 'timeout');
});

test('invalid requests and oversized or replaced thumbnails never reach a decoder', async t => {
  const { wc, add, host, sizes } = await fixture(t);
  for (const q of [{ ...list, monitor: -1 }, { ...list, mode: 'current' }, { ...list, refresh: 'yes' },
    { ...list, playlistId: 'a'.repeat(64) }, { ...request, projectKey: '../project.json' },
    { action: 'thumbnail', key: 'file:///C:/temp/preview.jpg' }])
    assert.equal((await host(wc, q)).error, 'invalid');
  const huge = Buffer.from('89504e470d0a1a0a0000000d49484452ffffffffffffffff', 'hex');
  await add('1', { type: 'image', file: 'x.png', title: 'Huge' }, { 'x.png': huge });
  const dir = await add('2', { type: 'image', file: 'x.jpg' }, { 'x.jpg': jpg });
  const items = (await host(wc, list)).items;
  await fs.unlink(path.join(dir, 'x.jpg'));
  await fs.link(path.join(dir, 'project.json'), path.join(dir, 'x.jpg'));
  for (const row of items) assert.deepEqual(await host(wc, { action: 'thumbnail', key: row.key }), { dataUrl: '' });
  assert.equal(sizes.length, 0);
});
