'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const window = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../renderer/playback-policy.js'), 'utf8'), { window });
const { normalize, decide, normalizeApp, MAX_RULES } = window.LiuliPlaybackPolicy;
const evaluate = (config, sample) => structuredClone(decide(normalize(config), sample));
const play = { action: 'play', scroll: true, reason: 'none', rule: false };
const foreground = { external: true, app: 'GAME.EXE', sameMonitor: true };
const max = { ...foreground, maximized: true };
const full = { ...max, fullscreen: true };

test('loads without host services and restores invalid fields independently', () => {
  assert.deepEqual(Object.keys(window), ['LiuliPlaybackPolicy']);
  const defaults = { focus: 'play', maximized: 'monitor', fullscreen: 'pause',
    audio: 'play', sleep: 'stop', hidden: 'pause', scroll: true, rules: [] };
  for (const input of [null, undefined, 'bad', { audio: 'monitor', hidden: 'monitor', sleep: 'monitor',
    focus: 1, maximized: {}, fullscreen: 'resume', scroll: 'false', rules: {} }]) {
    assert.deepEqual(structuredClone(normalize(input)), defaults);
  }
  const input = Object.freeze({ hidden: 'stop', audio: 'pause', sleep: 'monitor', scroll: false, extra: 42 });
  assert.deepEqual(structuredClone(normalize(input)), { ...defaults, hidden: 'stop', audio: 'pause', scroll: false });
  assert.deepEqual(structuredClone(decide(null, null)), play);
  assert.deepEqual(evaluate(input, { external: '1', sleeping: 1, hidden: 'false' }), { ...play, scroll: false });
});

test('application names are exact Windows basenames with a bounded executable suffix', () => {
  for (const [input, expected] of [
    ['  My.Player-2_x64.EXE  ', 'my.player-2_x64.exe'], ['中文 游戏', '中文 游戏.exe'],
    ['msedge', 'msedge.exe'], ['auxiliary', 'auxiliary.exe'], ['Lpt10', 'lpt10.exe'],
    ['a'.repeat(251), 'a'.repeat(251) + '.exe']
  ]) {
    assert.equal(normalizeApp(input), expected);
    assert.equal(normalizeApp(expected), expected);
  }
  for (const bad of [undefined, null, 2, [], '', '    ', '.exe', '.', '..', 'name.', 'bad .exe',
    'CON', 'AUX.exe', 'NUL.file.exe', 'prn', 'COM1.EXE', 'lpt9', 'LPT².exe', 'CONOUT$.exe',
    'C:\\games\\abc.exe', '/usr/bin/app', '..\\app', 'bad:name', '*.exe', 'app?', 'app<file>',
    'app|other', '"name"', '\tapp', 'bad\nname', 'file\0.exe', 'file\u202eabc.exe',
    'x'.repeat(252), '😀'.repeat(126)]) assert.equal(normalizeApp(bad), '');
});

test('normalization keeps the first valid rule for each application and trigger, up to 32', () => {
  const base = Object.freeze({ app: 'Game', when: 'focus', action: 'play' });
  const raw = Object.freeze([null, 1, {}, { ...base, app: '../g' }, { ...base, when: 'sleep' },
    { ...base, when: 'audio', action: 'monitor' }, { ...base, action: 'bad' }, base,
    { ...base, app: 'game.EXE', action: 'stop' }, { ...base, when: 'fullscreen', action: 'monitor', extra: 1 },
    ...Array.from({ length: 50 }, (_, i) => ({ ...base, app: 'game-' + i }))]);
  const config = normalize({ rules: raw });
  assert.equal(MAX_RULES, 32);
  assert.equal(config.rules.length, MAX_RULES);
  assert.deepEqual(structuredClone(config.rules.slice(0, 2)), [
    { ...base, app: 'game.exe' }, { app: 'game.exe', when: 'fullscreen', action: 'monitor' }
  ]);
  assert.equal(config.rules.at(-1).app, 'game-29.exe');
  assert.deepEqual(structuredClone(normalize(config)), structuredClone(config));
});

test('only the most specific foreground condition applies, and same-screen actions require a confirmed match', () => {
  assert.deepEqual(evaluate({}, foreground), play);
  assert.deepEqual(evaluate({}, max), { ...play, action: 'pause', reason: 'maximized' });
  assert.deepEqual(evaluate({}, { ...max, sameMonitor: false }), play);
  assert.deepEqual(evaluate({}, { ...full, sameMonitor: false }), { ...play, action: 'pause', reason: 'fullscreen' });
  assert.deepEqual(evaluate({ focus: 'stop', maximized: 'stop', fullscreen: 'play' }, full), play);
  assert.deepEqual(evaluate({ focus: 'stop', maximized: 'play' }, max), play);
  assert.deepEqual(evaluate({}, { ...full, external: false }), play);
  for (const [key, sample] of [['focus', foreground], ['maximized', max], ['fullscreen', full]]) {
    assert.equal(evaluate({ [key]: 'monitor' }, sample).action, 'pause');
    for (const sameMonitor of [false, null, undefined, 1]) {
      assert.deepEqual(evaluate({ [key]: 'monitor' }, { ...sample, sameMonitor }), play);
    }
  }
});

test('application overrides prefer exact conditions, then focus, without crossing application boundaries', () => {
  const game = { app: 'game', when: 'focus', action: 'play' };
  const special = { ...game, when: 'fullscreen', action: 'monitor' };
  for (const rules of [[game, special], [special, game]]) {
    const config = { focus: 'pause', maximized: 'pause', fullscreen: 'stop', rules };
    assert.deepEqual(evaluate(config, foreground), play);
    assert.deepEqual(evaluate(config, max), play);
    assert.deepEqual(evaluate(config, full), { ...play, action: 'pause', reason: 'fullscreen', rule: true });
    assert.deepEqual(evaluate(config, { ...full, sameMonitor: false }), play);
    assert.deepEqual(evaluate(config, { ...full, app: 'othergame.exe' }),
      { ...play, action: 'stop', reason: 'fullscreen' });
  }
});

test('a named audio exception never masks another session, or inherits a foreground override', () => {
  const exception = { app: 'player', when: 'audio', action: 'play' };
  const config = { audio: 'pause', rules: [exception, { ...exception, app: 'game', when: 'focus' },
    { ...exception, app: 'recorder', action: 'stop' }] };
  const sample = { audio: true, audioApps: ['PLAYER.EXE'] };
  const pause = { ...play, action: 'pause', reason: 'audio' };
  assert.deepEqual(evaluate(config, sample), play);
  assert.deepEqual(evaluate(config, { ...sample, otherAudio: true }), pause);
  assert.deepEqual(evaluate(config, { ...sample, audioApps: ['player', 'game'] }), pause);
  assert.deepEqual(evaluate(config, { audio: true }), pause);
  assert.deepEqual(evaluate(config, { ...sample, audio: false, audioApps: ['recorder'] }), play);
  assert.deepEqual(evaluate(config, { ...sample, audioApps: ['recorder', 'player'], otherAudio: true }),
    { ...pause, action: 'stop', rule: true });
});

test('independent conditions choose the strictest action with a stable tie-break and preserve scroll preference', () => {
  const sample = { ...full, audio: true, hidden: true, sleeping: true };
  const actions = ['play', 'pause', 'stop'];
  const keys = ['sleep', 'hidden', 'fullscreen', 'audio'];
  for (let i = 0; i < 81; i++) {
    const input = { scroll: false };
    const weights = keys.map((key, k) => Math.floor(i / 3 ** k) % 3);
    keys.forEach((key, k) => { input[key] = actions[weights[k]]; });
    const rank = Math.max(...weights);
    assert.deepEqual(evaluate(input, sample), { action: actions[rank], scroll: false,
      reason: rank ? keys[weights.indexOf(rank)] : 'none', rule: false });
  }
});
