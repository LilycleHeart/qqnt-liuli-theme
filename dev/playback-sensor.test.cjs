'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { setTimeout: delay } = require('node:timers/promises');
const createSensor = require('../playback-sensor.cjs');

function fixture(config = {}) {
  const children = [], samples = [], errors = [];
  const sensor = createSensor({
    platform: 'win32', retries: [], ...config,
    onSample: value => samples.push(value), onError: error => errors.push(error.message),
    launch(exe, args, opts) {
      const child = Object.assign(new EventEmitter(), {
        exe, args, opts, sent: [], stdin: new PassThrough(), stdout: new PassThrough(),
        sample(data, rev = this.sent.at(-1).revision) {
          this.stdout.write(JSON.stringify({ ...data, revision: rev }) + '\r\n');
        },
        kill() { this.signalCode = 'SIGTERM'; this.emit('exit', null, this.signalCode); }
      });
      child.stdin.on('data', b => child.sent.push(JSON.parse(b.toString())));
      child.stdin.on('end', () => { child.exitCode = 0; child.emit('exit', 0); });
      children.push(child);
      return child;
    }
  });
  return { ...sensor, children, samples, errors };
}

test('starts on demand, uses a fixed program, reuses the helper and closes its pipe', () => {
  const f = fixture();
  f.update({ apps: ['sample.exe'] });
  assert.equal(f.children.length, 0);
  const apps = [' 测试 - 1.2.EXE ', 'x.y.exe', 'X.Y.EXE', 'C:\\path.exe', '../p.exe', 'test',
    'line\nbreak.exe', 'A'.repeat(252) + '.exe', '$(test).exe'];
  f.update({ window: true, apps });
  const c = f.children[0];
  assert.equal(c.opts.windowsHide, true);
  assert.equal(c.opts.shell, false);
  assert.match(c.exe, /\\WindowsPowerShell\\v1.0\\powershell.exe$/i);
  assert(!c.args.join(' ').includes('$(test).exe'));
  assert.deepEqual(c.sent[0].apps, ['$(test).exe', 'x.y.exe', '测试 - 1.2.exe']);
  assert.equal(c.sent[0].owner, process.pid);
  f.update({ window: true, apps: apps.reverse() });
  assert.equal(c.sent.length, 1);
  f.update({ audio: true, display: true });
  assert.equal(c.sent.length, 2);
  assert.equal(c.sent[1].window, false);
  assert.equal(f.children.length, 1);
  f.update({});
  assert.equal(c.stdin.writableEnded, true);
  f.update({ display: true });
  assert.equal(f.children.length, 2);
  f.dispose();
  f.update({ audio: true });
  assert.equal(f.children.length, 2);
  assert.equal(f.children[1].stdin.writableEnded, true);
});

test('bounded foreground geometry, matched apps, other audio, display state and stale revisions', () => {
  const f = fixture();
  f.update({ window: true, audio: true, display: true, apps: ['demo.exe', '浏览器.exe'] });
  const c = f.children[0];
  const reading = { external: true, maximized: true, fullscreen: false, app: 1,
    monitor: [-2560, -120, 2560, 1440], audioApps: [1, 0, 1, 100, -1, 'secret.exe'],
    audioAvailable: true, displayAvailable: true, otherAudio: true, sleeping: true, revision: 1 };
  const line = JSON.stringify(reading);
  c.stdout.write(line.slice(0, 8));
  assert.equal(f.samples.length, 0);
  c.stdout.write(line.slice(8) + '\r\n');
  assert.deepEqual(f.samples[0], {
    available: true, external: true, maximized: true, fullscreen: false, app: '浏览器.exe',
    monitor: { x: -2560, y: -120, width: 2560, height: 1440 },
    audio: true, audioApps: ['浏览器.exe', 'demo.exe'], otherAudio: true,
    audioAvailable: true, displayAvailable: true, sleeping: true
  });
  f.update({ audio: true, display: true, apps: ['changed.exe'] });
  c.sample(reading, 1);
  assert.equal(f.samples.length, 1);
  c.sample({ ...reading, audioApps: [], audioAvailable: false, displayAvailable: false, otherAudio: false });
  assert.deepEqual(f.samples[1], {
    available: true, external: false, maximized: false, fullscreen: false, app: '', monitor: null,
    audio: false, audioApps: [], otherAudio: false, audioAvailable: false, displayAvailable: false, sleeping: true
  });
  f.update({ window: true, apps: ['name.exe'] });
  c.sample({ ...reading, monitor: [0, 0, -3, 50], app: 'private.exe' });
  assert.equal(f.samples[2].monitor, null);
  assert.equal(f.samples[2].app, '');
  assert.equal(f.samples[2].audio, false);
  assert.equal(f.samples[2].sleeping, false);
  f.dispose();
  c.sample(reading);
  assert.equal(f.samples.length, 3);
});

test('unknown processes are never exposed, and aggregate audio stays active without a matching rule', () => {
  const f = fixture();
  f.update({ window: true, audio: true });
  f.children[0].sample({ external: true, app: 'other.exe', otherAudio: true,
    audioApps: ['other.exe', 7, {}, null], audioAvailable: true });
  const s = f.samples[0];
  assert.equal(s.app, '');
  assert.equal(s.audio, true);
  assert.equal(s.otherAudio, true);
  assert.deepEqual(s.audioApps, []);
  f.dispose();
});

test('unsupported hosts never start PowerShell, and launch failures omit system error details', () => {
  const f = fixture({ platform: 'linux' });
  f.update({ audio: true });
  f.update({ audio: true });
  assert.equal(f.children.length, 0);
  assert.deepEqual(f.errors, ['playback-sensor-unsupported']);
  const reports = [];
  const sensor = createSensor({ platform: 'win32', retries: [], onError: e => reports.push(e.message),
    launch: () => { throw Error('arbitrary local details'); } });
  sensor.update({ window: true });
  assert.deepEqual(reports, ['playback-sensor-launch']);
});

test('faults retry a bounded number of times, discard old samples, and cancel on teardown', async () => {
  const f = fixture({ retries: [1, 1] });
  f.update({ window: true });
  const a = f.children[0];
  a.stdout.write('invalid response\n');
  assert.equal(a.stdin.writableEnded, true);
  await delay(15);
  assert.equal(f.children.length, 2);
  a.sample({ external: true });
  assert.equal(f.samples.length, 0);
  f.children[1].stdin.emit('error', Error('EPIPE'));
  await delay(15);
  assert.equal(f.children.length, 3);
  f.children[2].stdout.write('x'.repeat(65537));
  await delay(15);
  assert.equal(f.children.length, 3);
  assert.deepEqual(f.errors, ['playback-sensor-output', 'playback-sensor-unavailable', 'playback-sensor-output']);
  f.dispose();
  const g = fixture({ retries: [1] });
  g.update({ window: true });
  g.children[0].kill();
  g.dispose();
  await delay(15);
  assert.equal(g.children.length, 1);
});

test('startup deadlines also cover unacknowledged configuration changes', async () => {
  const f = fixture({ timeoutMs: 8 });
  f.update({ window: true });
  f.children[0].sample({ external: false });
  await delay(20);
  assert.deepEqual(f.errors, []);
  f.update({ display: true });
  await delay(20);
  assert.deepEqual(f.errors, ['playback-sensor-timeout']);
  assert.equal(f.children[0].stdin.writableEnded, true);
  f.dispose();
});
