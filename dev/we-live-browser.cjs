'use strict';
// Exercise the actual renderer with an animated local canvas. Neither the
// OS capture API nor any Wallpaper Engine project is opened by this fixture.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');

async function fixture(context, scope, errors) {
  const page = await context.newPage();
  page.setDefaultTimeout(11000);
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('https://we.test/');
  await page.evaluate(scope => {
    document.body.dataset.liuliScope = scope;
    const key = 'a'.repeat(64);
    const records = window.fixture = {
      requests:[], streams:[], constraints:[], action:'play', outcome:'ok',
      state:{ src:'saved-preview', fit:'cover', mediaKey:'we:'+key,
        weKind:'scene', weVersion:'b'.repeat(64), kind:'image' }
    };
    window.LiuliPlayback = {
      decision:() => ({ action:records.action, scroll:true }),
      setActive:v => { records.active = v; },
      subscribe() {}
    };
    window.LiuliHost = {
      async wallpaperEngine(data) {
        records.requests.push(data);
        if (data.action === 'live-open') {
          if (records.outcome === 'offline') return {error:'offline'};
          if (records.outcome === 'invalid') return {handle:'screen:0:0'};
          const auto = data.mode === 'auto';
          return {handle:4321, width:auto?960:1280, height:auto?540:720, fps:auto?24:30};
        }
        return {alive:data.action === 'live-keep'};
      }
    };
    navigator.mediaDevices.getUserMedia = async opts => {
      records.constraints.push(opts);
      if (records.outcome === 'denied') throw new DOMException('denied', 'NotAllowedError');
      const canvas = document.createElement('canvas');
      canvas.width = 128; canvas.height = 72;
      const ctx = canvas.getContext('2d');
      const stream = canvas.captureStream(24), track = stream.getVideoTracks()[0];
      const outcome = records.outcome;
      track.getSettings = () => ({deviceId:outcome === 'wrong' ? 'screen:0:0' : 'window:4321:0'});
      records.streams.push(track);
      const paint = t => {
        if (track.readyState !== 'live') return;
        ctx.fillStyle = outcome === 'black' ? '#000' : 'hsl(' + (t / 7) + ' 70% 45%)';
        ctx.fillRect(0,0,128,72);
        requestAnimationFrame(paint);
      };
      requestAnimationFrame(paint);
      if (outcome === 'late') await new Promise(resolve => { records.resume = resolve; });
      return stream;
    };
  }, scope);
  for (const script of ['we-live.js', 'video-wallpaper.js']) {
    await page.addScriptTag({ path:path.join(__dirname, '..', 'renderer', script) });
  }
  return page;
}

async function run(browser) {
  const errors = [];
  const context = await browser.newContext();
  await context.route('**/*', route => {
    assert.equal(new URL(route.request().url()).hostname, 'we.test');
    return route.fulfill({ contentType:'text/html', body:'<!doctype html><body><div id="app"></div></body>' });
  });
  const main = await fixture(context, 'main', errors);
  const settings = await fixture(context, 'setting', errors);
  const play = () => main.waitForFunction(() =>
    document.body.hasAttribute('data-liuli-video-wallpaper') &&
    window.LiuliWeLive.status() === 'playing' &&
    document.getElementById('liuli-video-wallpaper')?.getVideoPlaybackQuality().totalVideoFrames > 1);
  const empty = () => main.waitForFunction(() => !document.querySelector('#liuli-video-layer') &&
    !document.body.hasAttribute('data-liuli-video-wallpaper') &&
    window.fixture.streams.every(t => t.readyState === 'ended'));
  const apply = page => page.evaluate(() => window.LiuliVideoWallpaper.apply(window.fixture.state));
  const choose = mode => settings.evaluate(m => window.LiuliWeLive.save(m), mode);

  await apply(main);
  await apply(settings);
  assert.equal(await main.evaluate(() => window.LiuliWeLive.mode()), 'preview');
  assert.equal(await main.evaluate(() => fixture.requests.length), 0);
  assert(await choose('auto'));
  await play();
  await settings.waitForFunction(() => window.LiuliWeLive.status() === 'playing');
  assert.equal(await settings.evaluate(() => fixture.requests.length), 0);
  const request = await main.evaluate(() => ({
    constraints:fixture.constraints[0], muted:document.querySelector('video').muted,
    attached:document.querySelector('#app').firstElementChild.id,
    same:fixture.state.src === 'saved-preview' && !localStorage.getItem('liuli-dsh-wallpaper')
  }));
  assert.deepEqual(request, {
    constraints:{audio:false,video:{ mandatory:{chromeMediaSource:'desktop',chromeMediaSourceId:'window:4321:0',
      maxWidth:960, maxHeight:540, maxFrameRate:24} } },
    muted:true, attached:'liuli-video-layer', same:true
  });
  await main.evaluate(() => window.LiuliVideoWallpaper.apply({...fixture.state,fit:'contain'}));
  assert.equal(await main.locator('video').evaluate(v => v.style.objectFit), 'contain');
  assert.equal(await main.evaluate(() => fixture.streams.length), 1);
  await choose('native');
  await main.waitForFunction(() => fixture.streams.length === 2);
  await play();
  assert.deepEqual(await main.evaluate(() => [fixture.streams[0].readyState,
    fixture.constraints.at(-1).video.mandatory.maxFrameRate, document.querySelectorAll('video').length]), ['ended',30,1]);

  await main.evaluate(() => { fixture.action='pause'; window.LiuliVideoWallpaper.syncPlayback(); });
  await empty();
  await main.evaluate(() => { fixture.action='play'; window.LiuliVideoWallpaper.syncPlayback(); });
  await play();
  await main.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await empty();
  await main.evaluate(() => window.dispatchEvent(new Event('pageshow')));
  await play();
  await main.emulateMedia({reducedMotion:'reduce'});
  await empty();
  await main.emulateMedia({reducedMotion:'no-preference'});
  await play();
  await main.evaluate(() => fixture.streams.at(-1).dispatchEvent(new Event('ended')));
  await empty();
  assert.equal(await main.evaluate(() => window.LiuliWeLive.status()), 'disconnected');

  for (const outcome of ['offline','invalid','denied','wrong','black']) {
    const before = await main.evaluate(x => {
      fixture.outcome=x;
      return fixture.constraints.length;
    }, outcome);
    await apply(main);
    await main.waitForFunction(outcome =>
      window.LiuliWeLive.status() === (outcome === 'offline' ? 'offline' : 'failed'), outcome);
    await empty();
    assert.equal(await main.evaluate(() => fixture.constraints.length),
      before + (['offline','invalid'].includes(outcome) ? 0 : 1));
  }
  await main.evaluate(() => { fixture.outcome='late'; fixture.state.weKind='web'; });
  await apply(main);
  await main.waitForFunction(() => !!fixture.resume);
  await main.evaluate(async () => {
    await window.LiuliVideoWallpaper.apply({src:'local',kind:'image'});
    fixture.resume();
  });
  await empty();
  await main.evaluate(() => { fixture.outcome='ok'; });
  await apply(main);
  await play();
  await choose('preview');
  await empty();
  await main.evaluate(() => window.LiuliVideoWallpaper.dispose());
  const logs = await main.evaluate(() => fixture.requests);
  const starts = logs.filter(q => q.action === 'live-open');
  const stops = logs.filter(q => q.action === 'live-stop');
  assert.equal(starts.length, stops.length);
  assert(starts.every(({id}) => stops.some(q => id === q.id)));
  assert.deepEqual(errors, []);
  await context.close();
  console.log('PASS native/auto/preview, window-only delivery, lifecycle, offline, denied, wrong, black, stale and stopped streams');
}

(async () => {
  const browser = await chromium.launch({headless:true, executablePath:process.argv[3] || undefined});
  try { await run(browser); } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
