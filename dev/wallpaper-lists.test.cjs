'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const source = fs.readFileSync(path.join(__dirname, '../renderer/wallpaper-lists.js'), 'utf8');
const local = 'local:' + '1'.repeat(64);
const we = 'we:' + 'f'.repeat(64);
const third = 'local:' + '2'.repeat(64);
const plain = value => JSON.parse(JSON.stringify(value));

function fixture() {
  const callbacks = new Set();
  const window = {
    addEventListener(event, fn) { assert.equal(event, 'storage'); callbacks.add(fn); },
    removeEventListener(event, fn) { assert.equal(event, 'storage'); callbacks.delete(fn); }
  };
  const storage = {
    raw: null, writes: 0,
    getItem() { return this.raw; },
    setItem(key, value) {
      assert.equal(key, window.LiuliWallpaperLists.KEY);
      this.writes++;
      this.raw = value;
    }
  };
  vm.runInNewContext(source, { crypto: webcrypto, window, localStorage: storage });
  const api = window.LiuliWallpaperLists;
  const send = key => { for (const callback of callbacks) callback({ key }); };
  return { api, storage, send, callbacks, read: () => plain(api.read()) };
}

test('mixed local and Workshop lists keep order, avoid duplicates and delete only the list', () => {
  const { api, read } = fixture();
  const first = api.create('  早晨  '), second = api.create('夜晚');
  assert(first && second && first !== second);
  assert(api.add(first, [local, we, third, we]));
  assert.equal(api.add(first, [local, we]), false);
  api.add(second, [third, local]);
  api.move(first, local, 2);
  assert.deepEqual(read().lists[0], { id: first, title: '早晨', items: [we, third, local] });
  api.move(first, local, 0);
  api.drop(first, [we]);
  api.rename(second, ' 日落 ');
  assert.deepEqual(read().lists, [
    { id: first, title: '早晨', items: [local, third] },
    { id: second, title: '日落', items: [third, local] }
  ]);
  api.favorite(local, true);
  api.customize(local, { title: '静态壁纸' });
  api.remove(first);
  assert.deepEqual(read(), { lists: [{ id: second, title: '日落', items: [third, local] }],
    favorites: [local], custom: { [local]: { title: '静态壁纸' } } });
});

test('favorite list is reorderable and forget removes only one key across all references', () => {
  const { api, read } = fixture();
  api.favorite(local, true);
  assert.equal(api.favorite(local, true), false);
  api.add('favorites', [we, third, local]);
  api.move('favorites', we, 0);
  assert.deepEqual(read().favorites, [we, local, third]);
  api.favorite(third, false);
  const ids = [api.create('本机'), api.create('订阅')];
  for (const id of ids) api.add(id, [third, we, local]);
  api.customize(we, { title: '离线的创意工坊壁纸', brightness: 130, blur: 18 });
  api.customize(third, { speed: 1.6 });
  api.forget(we);
  assert.deepEqual(read().lists.map(x => x.items), [[third, local], [third, local]]);
  assert.deepEqual(read().favorites, [local]);
  assert.deepEqual(read().custom, { [third]: { speed: 1.6 } });
  assert.equal(api.forget(we), false);
  assert.throws(() => api.remove('favorites'), /找不到/);
});

test('customization merges, validates as a unit and supports explicit crop and record reset', () => {
  const { api, read, storage } = fixture();
  const area = { x: .2, y: .1, w: .8, h: .75 };
  api.customize(we, { title: '  黄昏 ', fit: 'cover', area, brightness: 50, blur: 0, saturation: 0, speed: .5 });
  area.x = 4;
  assert.deepEqual(read().custom[we].area, { x: .2, y: .1, w: .8, h: .75 });
  api.customize(we, { area: null, speed: 2, brightness: 150, blur: 24, saturation: 200 });
  assert.deepEqual(read().custom[we], {
    title: '黄昏', fit: 'cover', area: null, speed: 2, brightness: 150, blur: 24, saturation: 200
  });
  const before = storage.raw;
  for (const invalid of [
    { brightness: 151 }, { blur: -1 }, { speed: 2.01 }, { speed: '1' }, { fit: 'tile' }, { title: '  ' },
    { area: { x: .1, y: 0, w: 1, h: 1 } }, { area: { x: 0, y: 0, w: 0, h: .5 } }, { fit: 'stretch', saturation: 10.5 },
    { file: 'C:\\private.png' }, { saturation: NaN }
  ]) {
    assert.throws(() => api.customize(we, invalid), /壁纸设置/);
    assert.equal(storage.raw, before);
  }
  api.customize(we, null);
  assert.deepEqual(read().custom, {});
});

test('title caching and batch removal use one atomic write and one notification per change', () => {
  const { api, read, storage } = fixture();
  const id = api.create('混合列表');
  api.add(id, [we, local, third]);
  api.add('favorites', [we, local, third]);
  api.customize(we, { brightness: 120 });
  api.customize(local, { title: '手动名称' });
  const count = storage.writes;
  let events = 0;
  api.subscribe(() => { events++; });
  assert(api.rememberTitles([[we, '原始项目'], [local, '不能覆盖'], [we, '重复'], [third, '保留']]));
  assert.equal(storage.writes, count + 1);
  assert.equal(events, 1);
  assert.deepEqual(read().custom[we], { title: '原始项目', brightness: 120 });
  assert.equal(read().custom[local].title, '手动名称');
  assert.equal(api.rememberTitles([[we, '旧名称']]), false);
  assert.throws(() => api.forgetMany([we, 'bad']), /无效/);
  assert(api.forgetMany([we, local, we]));
  assert.equal(storage.writes, count + 2);
  assert.equal(events, 2);
  assert.deepEqual(read(), { lists: [{ id, title: '混合列表', items: [third] }],
    favorites: [third], custom: { [third]: { title: '保留' } } });
});

test('read filters stale and untrusted entries, preserves cached names and returns detached records', () => {
  const { api, storage, read } = fixture();
  storage.raw = JSON.stringify({
    lists: [{ id: 'favorites', title: 'fake' }, null, { id: 'ok', title: '缓存', items: [we, null, we, 'x', third] },
      { id: 'ok', title: 'duplicate' }, { id: 'empty', title: ' ' }],
    favorites: [we.toUpperCase(), we, '../../../private', local, false],
    custom: { bogus: { speed: 1.5 }, [we]: { title: '订阅名称', src: 'file:///bad', speed: 6, fit: 'contain' } }
  });
  const detached = api.read();
  detached.favorites.length = 0;
  detached.custom[we].fit = 'stretch';
  assert.deepEqual(read(), { lists: [{ id: 'ok', title: '缓存', items: [we, third] }],
    favorites: [we, local], custom: { [we]: { title: '订阅名称', fit: 'contain' } } });
});

test('invalid requests and storage failures cannot partially overwrite a list', () => {
  const { api, storage, read } = fixture();
  const id = api.create('原列表');
  api.add(id, [local]);
  const before = storage.raw;
  for (const invalid of [
    () => api.create(''), () => api.rename(id, ' '), () => api.add(id, [we, 'bad']), () => api.drop(id, 'bad'),
    () => api.move(id, we, 0), () => api.move(id, local, 1.5), () => api.rename('none', 'X'),
    () => api.favorite(we, 'yes'), () => api.forget('local:/files')
  ]) assert.throws(invalid, /[\u4e00-\u9fa5]/);
  assert.equal(storage.raw, before);
  storage.raw = '{bad';
  assert.deepEqual(read(), { lists: [], favorites: [], custom: {} });
  assert.throws(() => api.create('保留失败记录'), /未覆盖/);
  assert.equal(storage.raw, '{bad');
  storage.raw = before;
  storage.setItem = () => { throw Error('quota'); };
  assert.throws(() => api.drop(id, [local]), /无法保存/);
  assert.equal(storage.raw, before);
  storage.getItem = () => { throw Error('restricted'); };
  assert.throws(() => api.favorite(local, true), /无法读取/);
});

test('subscriptions notify on successful changes and storage events, then release the listener', () => {
  const { api, storage, callbacks, send } = fixture();
  const items = [];
  const offA = api.subscribe(() => { throw Error('broken view'); });
  const offB = api.subscribe(snapshot => items.push(plain(snapshot.favorites)));
  assert.equal(callbacks.size, 1);
  api.favorite(we, true);
  api.favorite(we, true);
  api.favorite(local, true);
  send('liuli-layout');
  storage.raw = JSON.stringify({ favorites: [third] });
  send(api.KEY);
  offA();
  storage.raw = null;
  send(null);
  offB();
  api.favorite(we, true);
  assert.deepEqual(items, [[we], [we, local], [third], []]);
  assert.equal(callbacks.size, 0);
});

test('sequence wraps both directions, handles empty lists and ignores references to removed items', () => {
  const { api } = fixture();
  assert.deepEqual(plain(api.choose([])), { key: '', history: [], remaining: [] });
  assert.equal(api.choose([we], { current: we, direction: -1 }).key, we);
  const keys = [local, we, third];
  assert.equal(api.choose(keys).key, local);
  assert.equal(api.choose(keys, { current: third }).key, local);
  assert.equal(api.choose(keys, { current: local, direction: -1 }).key, third);
  assert.equal(api.choose(keys, { current: third, history: [local, 'removed'], direction: -1 }).key, local);
  assert.equal(api.choose([local, third], { current: we, history: ['removed'], direction: -1 }).key, third);
});

test('shuffle visits the complete bag once per cycle, without repeats at cycle boundaries', () => {
  const { api } = fixture();
  for (const length of [2, 3, 10, 35]) {
    const keys = Object.freeze(Array.from({ length }, (_, index) => 'key-' + index));
    for (const start of ['', keys[0]]) {
      for (const random of [() => 0, () => .999999, () => .5]) {
        let current = start, history = [], remaining = [], cycle = start ? [start] : [];
        for (let i = 0; i < length * 6; i++) {
          const next = api.choose(keys, { order: 'shuffle', current, history, remaining }, random);
          assert.notEqual(next.key, current);
          cycle.push(next.key);
          if (cycle.length === length) {
            assert.deepEqual(new Set(cycle), new Set(keys));
            cycle = [];
          }
          current = next.key;
          history = Object.freeze(next.history);
          remaining = Object.freeze(next.remaining);
        }
      }
    }
  }
});

test('shuffle backtracking returns through history, then replays forward despite list changes', () => {
  const { api } = fixture();
  const keys = [we, local, third];
  const back = api.choose(keys, { current: third, order: 'shuffle', direction: -1,
    remaining: ['stale', third], history: [we, 'gone', local] });
  assert.deepEqual(plain(back), { key: local, history: [we], remaining: [third] });
  const older = api.choose(keys, { ...back, current: back.key, order: 'shuffle', direction: -1 });
  assert.deepEqual(plain(older), { key: we, history: [], remaining: [local, third] });
  const forward = api.choose(keys, { ...older, current: older.key, order: 'shuffle' });
  assert.deepEqual(plain(forward), { key: local, history: [we], remaining: [third] });
});
