'use strict';

// No desktop, processes, registry or disks are touched in these fixtures.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createDiscovery } = require('../we-discovery.cjs');
const windows = require('node:path').win32;

const steam = 'C:\\Program Files (x86)\\Steam';
const library = 'D:\\Games\\Steam Library';
const workshop = windows.join(library, 'steamapps\\workshop\\content\\431960');
const root = windows.join(library, 'steamapps\\common\\wallpaper_engine');
const image = windows.join(workshop, '11\\a b.png');
const video = windows.join(workshop, '12\\movie.mp4');
const live = windows.join(workshop, '13\\scene.pkg');
const missing = windows.join(workshop, '14\\deleted.pkg');
const configFile = windows.join(root, 'config.json');
const list = [image, video, live];
const entries = {
  Monitor1: { file: video, playlist: { items: [live, { file: image }] } },
  Monitor0: { file: image, playlist: { items: [image, video, image.toUpperCase(), missing, 'https://example.com', live] } },
  MonitorStale: { file: missing },
  MonitorOld: { file: null }
};
const profile = selectedwallpapers => ({
  general: {
    wallpaperconfig: { selectedwallpapers },
    wallpaperconfigrecent: [{ selectedwallpapers: entries }],
    wallpaperconfigscreensaver: { selectedwallpapers: entries }
  }
});

function fixture({ running = true, current = live, fail = false, settings = { user: profile(entries) } } = {}) {
  const probes = [], accesses = [];
  const files = new Set([...list, configFile]);
  const folders = new Set([root, workshop]);
  let epoch = 0, mtime = 1;
  const discovery = createDiscovery({
    defaultSteam: steam,
    now: () => epoch,
    async probe(monitor) {
      probes.push(monitor);
      if (fail) throw new Error('unavailable');
      return { steam, running, root: running ? root : '', current };
    },
    async stat(file) {
      accesses.push(file);
      if (!files.has(file) && !folders.has(file)) throw new Error('missing');
      return { isFile: () => files.has(file), isDirectory: () => folders.has(file), mtimeMs: mtime };
    },
    async read(file) {
      accesses.push(file);
      if (file === configFile) return typeof settings === 'string' ? settings : JSON.stringify(settings);
      if (file === windows.join(steam, 'steamapps\\libraryfolders.vdf'))
        return '"libraryfolders"\n{\n "0"\n {\n "path"  "D:\\\\Games\\\\Steam Library"\n }\n "1" "D:/Games/Steam Library"\n}';
      return '';
    }
  });
  return { discovery, probes, accesses, tick() { epoch += 10001; }, changed() { mtime++; } };
}

test('verified API result takes precedence over stale config, without replacing the playlist', async () => {
  const f = fixture();
  const found = await f.discovery();
  assert.equal(found.running, true);
  assert.equal(found.root, root);
  assert.equal(found.source, 'api');
  assert.equal(found.current, live);
  assert.deepEqual(found.currentFiles, [live, video]);
  assert.equal(found.monitorCount, 2);
  assert.deepEqual(found.playlist, list);
  assert.deepEqual(found.workshopRoots, [workshop]);
});

test('a duplicated primary reply does not replace the other display or its own playlist', async () => {
  const f = fixture();
  const first = await f.discovery({ monitor: 0 });
  const second = await f.discovery({ monitor: 1 });
  assert.equal(first.source, 'api');
  assert.equal(first.current, live);
  assert.equal(second.source, 'config');
  assert.equal(second.current, video);
  assert.deepEqual(second.playlist, [live, image]);
  assert.deepEqual(f.probes, [0, 1]);
  const cold = fixture({ current: image });
  assert.equal((await cold.discovery({monitor:1})).current, video);
  assert.deepEqual(cold.probes, [1, 0]);
  const actual = fixture({ current: video });
  assert.equal((await actual.discovery({monitor:1})).source, 'api');
  assert.deepEqual(actual.probes, [1]);
});

test('empty output, a removed project, or a stopped engine use the selected monitor in current config', async () => {
  for (const variant of [{ current: '' }, { current: missing }, { running: false }, { fail: true }]) {
    const f = fixture(variant);
    const found = await f.discovery({ monitor: 1 });
    assert.equal(found.source, 'config');
    assert.equal(found.current, video);
    assert.deepEqual(found.playlist, [live, image]);
    assert.equal(found.monitorCount, 2);
    assert.deepEqual(found.currentFiles, [image, video]);
    assert.equal(found.running, !variant.fail && variant.running !== false);
    assert.deepEqual(f.probes, [1]);
    assert.equal(found.root, root);
    assert.deepEqual(found.workshopRoots, [workshop]);
  }
});

test('existing absolute paths and escaped local file URLs are allowed; network, ADS and invalid slots are ignored', async () => {
  const asUrl = 'file:///D:/Games/Steam%20Library/steamapps/workshop/content/431960/11/a%20b.png';
  const invalid = ['file://server/private/share.gif', '\\\\server\\share\\preview.png', 'C:relative.jpg',
    'C:\\hello.jpg:stream', 'file:///%zz', 'http://example.com/foo', '//server/foo', null, {}];
  const f = fixture({ current: '', settings: { own: profile({
    Monitor0: { file: asUrl, playlist: { items: [...invalid, asUrl, video] } },
    Monitor1: { file: 'file://server/share/private.png' }
  }) } });
  const found = await f.discovery();
  assert.deepEqual(found.currentFiles, [image]);
  assert.deepEqual(found.playlist, [image, video]);
  assert.equal(f.accesses.some(p => p.startsWith('\\\\') || /:stream|server|relative|example\.com/.test(p)), false);
});

test('recent history and screensavers do not produce a current wallpaper', async () => {
  for (const settings of [{ own: profile({}) }, {}, '{partial']) {
    const f = fixture({ settings, current: '' });
    const found = await f.discovery();
    assert.equal(found.source, 'none');
    assert.equal(found.current, '');
    assert.deepEqual(found.currentFiles, []);
    assert.deepEqual(found.playlist, []);
  }
  const { discovery } = fixture({ current: '' });
  assert.equal((await discovery({ monitor: 2 })).current, '');
  for (const monitor of [null, '0', -1, 1.2, 64, NaN])
    await assert.rejects(discovery({ monitor }), /monitor/);
});

test('library-only scans skip the API; concurrent requests coalesce and cache expiry follows config changes', async () => {
  const f = fixture();
  const idle = await f.discovery({ needCurrent: false });
  assert.equal(idle.current, image);
  assert.equal(idle.source, 'config');
  await Promise.all([f.discovery(), f.discovery()]);
  await f.discovery({ needCurrent: false });
  assert.deepEqual(f.probes, [null, 0]);
  f.changed();
  await f.discovery();
  f.tick();
  await f.discovery();
  await f.discovery({ monitor: 1 });
  assert.deepEqual(f.probes, [null, 0, 0, 0, 1]);
});
