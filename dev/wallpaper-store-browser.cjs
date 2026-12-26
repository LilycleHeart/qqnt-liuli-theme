'use strict';
// Native IndexedDB, browser image/video decoders, two independent settings windows.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');
const { webm } = require('./video-policy-browser.cjs');

async function verify(browser) {
  const context = await browser.newContext();
  const requests = [], errors = [];
  await context.route('**/*', route => {
    if (!route.request().url().startsWith('https://liuli.test/')) {
      requests.push(route.request().url());
      return route.abort();
    }
    return route.fulfill({ contentType: 'text/html', body: '<body data-liuli-scope="main"><div id="app"></div></body>' });
  });
  async function open() {
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('https://liuli.test/settings');
    for (const name of ['video-wallpaper', 'wallpaper-store']) {
      await page.addScriptTag({ path: path.join(__dirname, '../renderer', name + '.js') });
    }
    await page.evaluate(encoded => {
      window.store = window.LiuliWallpaperStore;
      const canvas = document.createElement('canvas');
      canvas.width = 640; canvas.height = 360;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#235abc';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      window.png = canvas.toDataURL();
      window.bytes = data => Uint8Array.from(atob(data.split(',').pop()), c => c.charCodeAt(0));
      window.source = new File([bytes(png)], '第一张.PNG', { type: 'image/png' });
      window.clip = new File([bytes(encoded)], '新视频.webm', { type: 'video/webm' });
      window.convert = mime => canvas.toDataURL(mime);
      window.fileReads = 0;
      const realGet = IDBObjectStore.prototype.get;
      IDBObjectStore.prototype.get = function (...args) {
        if (this.name === 'files') fileReads++;
        return realGet.apply(this, args);
      };
      const create = URL.createObjectURL, revoke = URL.revokeObjectURL;
      window.pendingURLs = new Set();
      URL.createObjectURL = file => {
        const url = create(file);
        pendingURLs.add(url);
        return url;
      };
      URL.revokeObjectURL = url => { pendingURLs.delete(url); revoke(url); };
    }, webm);
    return page;
  }
  const a = await open(), b = await open();
  const first = await Promise.all([a, b].map(p => p.evaluate(() => store.add(source))));
  assert.equal(first[0].id, first[1].id);
  assert.deepEqual(first.map(item => item.duplicate).sort(), [false, true]);
  assert.match(first[0].id, /^[a-f0-9]{64}$/);
  assert.equal(first[0].title, '第一张');
  assert.equal(first[0].type, 'image');
  assert.equal(await b.evaluate(async id => (await store.rename(id, '  收藏的蓝色  ')).title, first[0].id), '收藏的蓝色');
  const existing = await a.evaluate(() => store.captureCurrent({ src: png, name: 'new.png' }));
  assert(existing.duplicate && existing.title === '收藏的蓝色');
  assert.equal(existing.added, first[0].added);
  const resized = await a.evaluate(id => store.captureCurrent({
    mediaKey: 'local:' + id, src: convert('image/jpeg'), name: 'new.jpg'
  }), existing.id);
  assert(resized.duplicate && resized.id === existing.id);

  const { state, video } = await a.evaluate(async () => {
    const { id, poster } = await LiuliVideoWallpaper.importFile(clip);
    const state = { videoId: id, kind: 'video', src: poster, name: '海洋.webm' };
    await LiuliVideoWallpaper.apply(state);
    const video = await store.captureCurrent(state);
    return { state, video };
  });
  assert.equal(video.type, 'video');
  assert.equal(video.title, '海洋');
  assert.equal((await b.evaluate(() => store.add(clip))).duplicate, true);
  const listing = await b.evaluate(async () => {
    const rows = await store.list();
    const dims = await Promise.all(rows.map(async row => {
      const img = new Image();
      img.src = row.thumb;
      await img.decode();
      return [img.naturalWidth, img.naturalHeight];
    }));
    return { ids: rows.map(item => item.id), dims, lightweight: rows.every(row => !row.file && !row.duplicate), fileReads };
  });
  assert.deepEqual(listing.ids, [video.id, existing.id]);
  assert(listing.lightweight && !listing.fileReads);
  for (const [w, h] of listing.dims) assert(w > 0 && w <= 256 && h > 0 && h <= 160);
  const survives = await a.evaluate(async ([id, active]) => {
    const layer = document.querySelector('#liuli-video-wallpaper');
    const url = layer.src;
    const removed = await store.remove(id);
    const present = !!(await LiuliVideoWallpaper.readBlob(active));
    return { removed, present, unchanged: layer.isConnected && layer.src === url };
  }, [video.id, state.videoId]);
  assert.deepEqual(survives, { removed: true, present: true, unchanged: true });
  assert.equal(await b.evaluate(id => store.get(id), video.id), null);
  assert.equal(await b.evaluate(id => store.remove(id), video.id), false);
  await a.evaluate(async state => {
    await store.captureCurrent(state);
    LiuliVideoWallpaper.clear();
    await LiuliVideoWallpaper.remove(state.videoId);
  }, state);
  assert.equal(await a.evaluate(() => pendingURLs.size), 0);
  assert.equal(await b.evaluate(() => pendingURLs.size), 0);
  await a.close(); await b.close();

  const c = await open();
  const items = await c.evaluate(async () => {
    const all = await store.list();
    return Promise.all(all.map(async row => {
      const { file } = await store.get(row.id);
      const bytes = await file.arrayBuffer(), copied = await (row.type === 'image' ? source : clip).arrayBuffer();
      const ref = new Uint8Array(copied);
      return [row.title, file.type, file.size === row.size && new Uint8Array(bytes).every((b, i) => b === ref[i])];
    }));
  });
  assert.deepEqual(items, [['海洋', 'video/webm', true], ['收藏的蓝色', 'image/png', true]]);
  const limits = await c.evaluate(async id => {
    const invalid = [
      () => store.add(new File(['<svg/>'], 'image.svg', { type: 'image/svg+xml' })),
      () => store.add(new File(['<svg/>'], 'image.png', { type: 'image/png' })),
      () => store.add(new File([source], 'unsafe.js', { type: 'image/png' })),
      () => store.add(new File([source.slice(0, 20)], 'broken.png')),
      () => store.add(new File([clip.slice(0, 64)], 'broken.webm')),
      () => store.add(new File([source, ...Array(33).fill(new Blob([new Uint8Array(1024 ** 2)]))], 'huge.png')),
      () => store.add(new File([clip, ...Array(101).fill(new Blob([new Uint8Array(1024 ** 2)]))], 'huge.webm')),
      () => store.captureCurrent({ src: 'https://example.invalid/wallpaper.jpg' }),
      () => store.captureCurrent({ kind: 'video', videoId: 'missing' }),
      () => store.rename(id, ' '.repeat(4)), () => store.rename(id, 'x'.repeat(81))
    ];
    const failures = [];
    for (const test of invalid) {
      try { await test(); failures.push(''); } catch (e) { failures.push(e.message); }
    }
    const before = (await store.list()).length;
    const valid = await Promise.all(['image/jpeg', 'image/webp'].map(type => store.captureCurrent({ src: convert(type) })));
    const large = new File([source, new Uint8Array(5 * 1024 * 1024)], 'large.png');
    const chunked = await store.add(large);
    const duplicate = await store.add(new File([large], 'same.png'));
    return { failures, before, valid: valid.every(v => !v.duplicate), chunked: !chunked.duplicate && duplicate.duplicate,
      kept: (await store.list()).length, urls: pendingURLs.size, local: localStorage.length };
  }, first[0].id);
  assert(limits.failures.every(text => /[\u4e00-\u9fff]/.test(text)), JSON.stringify(limits));
  assert.equal(limits.before, 2);
  assert(limits.valid && limits.chunked);
  assert.equal(limits.kept, 5);
  assert.equal(limits.urls, 0);
  assert.equal(limits.local, 0);
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
  await context.close();
  console.log('PASS local library, duplicate races, capture, media validation, persistence, thumbnails and independent deletion');
}
(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.argv[3] || undefined });
  try { await verify(browser); } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
