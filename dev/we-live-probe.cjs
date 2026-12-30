'use strict';

// Windows-only smoke test. Requires an already-running Wallpaper Engine 2.8+
// and a visible QQ main window with ll-cdp. No monitor capture, no user
// projects, no audio, no persistence of frames or identifying information.
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createDiscovery } = require('../we-discovery.cjs');
const { openPopout } = require('../we-live.cjs');

const html = '<!doctype html><meta charset="utf-8">' +
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">' +
  '<style>html,body{margin:0;overflow:hidden;background:#12335c}' +
  'body:before{content:"";position:absolute;height:100%;width:20%;background:#f79429;' +
  'animation:sweep 1.5s linear infinite alternate}@keyframes sweep{from{left:0}to{left:80%}}</style><body></body>';

async function rpc(route, payload) {
  const response = await fetch('http://127.0.0.1:9333/' + route, {
    redirect:'error', signal:AbortSignal.timeout(15500),
    ...(payload && { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload) })
  });
  if (!response.ok) throw Error('ll-cdp unavailable');
  const data = await response.json();
  if (data.ok === false) throw Error('ll-cdp request failed');
  return data;
}

// Runs in QQ. Keep the video off-DOM and sample just the known test stream.
async function measure(handle) {
  if (document.hidden || !/^#\/main(?:[/?]|$)/.test(location.hash) ||
      !Number.isSafeInteger(handle) || handle < 1 || handle > 0xffffffff) return null;
  const device = 'window:' + handle + ':0';
  const before = document.hasFocus();
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  const canvas = document.createElement('canvas');
  canvas.width = 64; canvas.height = 36;
  const ctx = canvas.getContext('2d', {willReadFrequently:true});
  let stream, timer, callback, stopped = false;
  let frames = 0, changes = 0, lit = 0, pattern = 0, last, first, previous;
  function tick(now) {
    first ??= now;
    last = now;
    frames++;
    ctx.drawImage(video, 0, 0, 64, 36);
    const bytes = ctx.getImageData(0, 0, 64, 36).data;
    let orange = 0, blue = 0, sum = 0, delta = 0;
    for (let i=0; i<bytes.length; i+=4) {
      const r = bytes[i], g = bytes[i+1], b = bytes[i+2];
      if (r > 215 && g > 110 && g < 185 && b < 75) orange++;
      if (r < 40 && g < 80 && b > 63) blue++;
      sum += r + g + b;
      if (previous) delta += Math.abs(r-previous[i]) + Math.abs(g-previous[i+1]) + Math.abs(b-previous[i+2]);
    }
    if (orange > 200 && blue > 1200) pattern++;
    if (sum > bytes.length * 1.5) lit++;
    if (delta > 300) changes++;
    previous = bytes;
    callback = video.requestVideoFrameCallback(tick);
  }
  try {
    const capture = navigator.mediaDevices.getUserMedia({audio:false, video:{mandatory:{
      chromeMediaSource:'desktop', chromeMediaSourceId:device, maxWidth:960, maxHeight:540, maxFrameRate:24
    }}}).then(s => {
      if (stopped) s.getTracks().forEach(track => track.stop());
      return s;
    });
    stream = await Promise.race([capture, new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error('Stream timeout')), 5000);
    })]);
    const track = stream.getVideoTracks()[0];
    if (stream.getTracks().length !== 1 || track?.getSettings().deviceId !== device) return null;
    video.srcObject = stream;
    callback = video.requestVideoFrameCallback(tick);
    video.play().catch(() => {});
    await new Promise(resolve => setTimeout(resolve, 5000));
    return { frames, changes, lit, pattern, spanMs:Math.round(last-first),
      size:[video.videoWidth, video.videoHeight], live:track.readyState === 'live',
      stableFocus:document.hasFocus() === before && !document.hidden };
  } finally {
    stopped = true;
    clearTimeout(timer);
    if (callback != null) video.cancelVideoFrameCallback(callback);
    video.pause();
    video.srcObject = null;
    stream?.getTracks().forEach(track => track.stop());
  }
}

async function check(target, root, kind, project) {
  const manifest = await fs.readFile(project);
  const manifestHash = createHash('sha256').update(manifest).digest('hex');
  const entry = JSON.parse(manifest.toString('utf8').replace(/^\uFEFF/, ''));
  assert(entry.type === kind && entry.file === (kind === 'web' ? 'index.html' : 'scene.json'));
  const player = openPopout({ root, project, manifestHash, width:960, height:540 });
  const pulse = setInterval(player.keep, 3000);
  let video, closed;
  try {
    const handle = await player.ready;
    assert(handle, 'No verified off-screen window');
    video = (await rpc('eval', {target, code:'(' + measure.toString() + ')(' + handle + ')', timeout:12500})).value;
  } finally {
    clearInterval(pulse);
    closed = await player.stop();
  }
  console.log(JSON.stringify({ kind, video, closed }));
  assert(closed && video?.stableFocus && video.live, 'Window or stream changed');
  assert(video.spanMs > 2500 && video.lit > 20 && video.changes > 10, 'Insufficient moving frames');
  if (kind === 'web') assert(video.pattern > 20, 'Wrong test pattern');
}

async function main() {
  if (process.platform !== 'win32' || process.argv.length !== 3 || process.argv[2] !== '--qq')
    throw Error('Run on Windows with --qq to test the two fixed examples');
  const discover = createDiscovery();
  const before = await discover();
  assert(before.running && before.currentFiles.length, 'Start Wallpaper Engine first');
  const targets = (await rpc('targets')).targets.filter(t => t.visible &&
    /^app:\/\/\.\/renderer\/index\.html(?:\?[^#]*)?#\/main(?:[/?]|$)/.test(t.url));
  assert(targets.length === 1, 'Show one QQ main window');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'liuli-we-test-'));
  const manifest = path.join(dir, 'project.json');
  const page = path.join(dir, 'index.html');
  try {
    await fs.writeFile(page, html, {flag:'wx'});
    await fs.writeFile(manifest, JSON.stringify({type:'web', title:'Liuli motion test', file:'index.html',
      general:{properties:{}}}), {flag:'wx'});
    await check(targets[0].id, before.root, 'scene',
      path.join(before.root, 'projects', 'defaultprojects', 'shimmering_particles', 'project.json'));
    await check(targets[0].id, before.root, 'web', manifest);
  } finally {
    await Promise.all([manifest,page].map(file => fs.rm(file, {force:true})));
    await fs.rmdir(dir);
    const after = await discover({refresh:true});
    const unchanged = JSON.stringify(before.currentFiles) === JSON.stringify(after.currentFiles);
    console.log(JSON.stringify({ desktopUnchanged:unchanged, monitors:before.currentFiles.length }));
    assert(unchanged, 'Desktop selection changed during test');
  }
}

main().catch(error => {
  console.error(error.code || error.message);
  process.exitCode = 1;
});
