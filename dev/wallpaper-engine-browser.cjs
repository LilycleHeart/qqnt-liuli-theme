'use strict';
// Actual settings, wallpaper renderer and file transport. All media here is
// generated in a temporary directory. No Steam, QQ or internet is required.
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');
const createEngine = require('../wallpaper-engine.cjs');
const loadResources = require('../resources.cjs');
const prefs = 'liuli-dsh-wallpaper-engine';
const wallpaper = 'liuli-dsh-wallpaper';
const remote = 'liuli-dsh-remote-wallpaper';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const read = (page, key) => page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);

async function fixtureMedia(page, dir) {
  const samples = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 96; c.height = 54;
    const ctx = c.getContext('2d');
    function image(color) {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, c.width, c.height);
      return c.toDataURL('image/png').split(',')[1];
    }
    const red = image('red'), blue = image('blue'), green = image('green');
    const stream = c.captureStream(12);
    const recorder = new MediaRecorder(stream, {mimeType:'video/webm;codecs=vp8'});
    const parts = [];
    recorder.ondataavailable = e => parts.push(e.data);
    const recorded = new Promise(resolve => { recorder.onstop = resolve; });
    recorder.start();
    for (let i = 0; i < 6; i++) {
      image(i % 2 ? 'teal' : 'orange');
      await new Promise(resolve => setTimeout(resolve, 85));
    }
    recorder.stop();
    await recorded;
    stream.getTracks().forEach(t => t.stop());
    const movie = Array.from(new Uint8Array(await new Blob(parts).arrayBuffer()));
    return {red, blue, green, movie};
  });
  for (const name of ['red', 'blue', 'green'])
    await fs.writeFile(path.join(dir, name + '.png'), Buffer.from(samples[name], 'base64'));
  await fs.writeFile(path.join(dir, 'movie.webm'), Buffer.from(samples.movie));
  await fs.writeFile(path.join(dir, 'bad.mp4'), Buffer.from('00000018667479706d70343200000000', 'hex'));
  return samples;
}

async function run(browser, dir) {
  const { assets, source } = await loadResources(path.resolve(__dirname, '..'));
  const boot = '(() => {const bootstrap=' + JSON.stringify({
    assets, info:{host:'native', versions:{}}, token:'[test]', wallpaper:''
  }) + ';\n' + source + '\n})();';
  const context = await browser.newContext({viewport:{width:840,height:860}});
  context.setDefaultTimeout(7500);
  const errors = [], requests = [], choices = [];
  const origin = 'https://fixture.test';
  await context.route('**/*', route => {
    if (!route.request().url().startsWith(origin + '/')) {
      errors.push('unexpected network');
      return route.abort();
    }
    return route.fulfill({contentType:'text/html',body:'<!doctype html><body q-platform="win32" q-theme="light"><div id="app"></div></body>'});
  });
  let sourceKind = 'scene', resume, data;
  const handle = createEngine({
    discover: async ({monitor}) => ({
      running:true, current:'fixture', source:monitor ? 'config' : 'api', monitorCount:2,
      playlist:['a','b','c']
    }),
    async select(info, options) {
      choices.push(options);
      if (sourceKind === 'empty') throw new Error('no-playlist');
      if (sourceKind === 'hold') await new Promise(resolve => { resume = resolve; });
      const video = ['movie', 'bad'].includes(sourceKind);
      return {id:sourceKind, type:video ? 'video' : sourceKind === 'scene' ? 'preview' : 'image',
        file:path.join(dir, ({movie:'movie.webm', bad:'bad.mp4', scene:'red.png'})[sourceKind] || 'blue.png'),
        preview:video ? path.join(dir, 'green.png') : '', count:options.mode === 'current' ? 1 : 3};
    }
  });
  async function open(hash) {
    const page = await context.newPage();
    const wc = Object.assign(new EventEmitter(), {
      isDestroyed: () => page.isClosed(), executeJavaScript: script => page.evaluate(script)
    });
    page.on('close', () => wc.emit('destroyed'));
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', message => {
      if (!message.text().startsWith('[test]')) return;
      const packet = JSON.parse(message.text().slice('[test]'.length));
      if (!['wallpaperEngine','remoteWallpaper'].includes(packet.method)) return;
      requests.push({hash,method:packet.method, ...packet.argument});
      const result = packet.method === 'wallpaperEngine'
        ? handle(wc, packet.argument) : Promise.resolve({type:'image/png',base64:data.blue});
      result.then(value => {
        if (!page.isClosed()) return page.evaluate(([id, reply]) => window.LiuliHost.reply(id, reply, null), [packet.id, value]);
      }).catch(e => { if (!page.isClosed()) errors.push(e.message); });
    });
    await page.goto(origin + '/' + hash);
    await page.evaluate(boot);
    await page.evaluate(() => window.SnowLoraLiuli.ready);
    return page;
  }
  const main = await open('#/main/message'), second = await open('#/main/contacts');
  const settings = await open('#/setting/settings/common');
  data = await fixtureMedia(settings, dir);
  await settings.evaluate(async () => {
    // Place the settings inside #app's stacking context, as in the real client.
    const app = document.getElementById('app');
    app.innerHTML = '<main class="setting-layout"><section class="setting-main"><div class="setting-main__content"></div></section></main>';
    for (const el of [app, ...app.querySelectorAll('*')]) el.style.height = '100vh';
    const view = document.createElement('div');
    view.className = 'q-scroll-view scroll-view--show-scrollbar';
    app.querySelector('.setting-main__content').appendChild(view);
    await window.__liuliRenderSettings(view);
  });
  await settings.getByRole('tab', {name:'壁纸'}).click();
  const block = settings.locator('.liuli-we');
  const detect = block.getByRole('button', {name:'检测小红车'});
  const action = block.locator('.liuli-btn--primary');
  const screen = block.getByLabel('小红车显示器');
  const sourceMenu = block.getByLabel('小红车壁纸来源');
  const interval = block.getByRole('spinbutton');
  const auto = block.getByRole('checkbox');
  const status = text => block.getByRole('status').filter({hasText:text}).waitFor();
  const changed = async prev => settings.waitForFunction(([key, old]) =>
    JSON.parse(localStorage.getItem(key) || '{}').selected !== old, [prefs, prev]);
  const expire = () => settings.evaluate(key => {
    const cfg = JSON.parse(localStorage.getItem(key));
    cfg.lastAttempt -= cfg.minutes * 60000 + 1000;
    localStorage.setItem(key, JSON.stringify(cfg));
  }, prefs);
  assert.equal(requests.length, 0, 'No scan or transfer before opting in');
  await detect.click();
  await status('播放列表 3 项');
  assert.equal(await screen.locator('option').count(), 2);
  assert.equal(await auto.isChecked(), false);
  for (const width of [390,560,840]) {
    await settings.setViewportSize({width, height:860});
    assert(await block.evaluate(element => element.scrollWidth <= element.clientWidth + 1),
      'Wallpaper Engine controls overflow at ' + width);
    if (process.argv[4]) {
      await fs.mkdir(process.argv[4], {recursive:true});
      await block.screenshot({path:path.join(process.argv[4], 'engine-' + width + '.png'),animations:'disabled'});
    }
  }
  await settings.evaluate(k => localStorage.setItem(k, JSON.stringify({fit:'contain'})),wallpaper);
  await action.click();
  await status('项目预览图');
  await status('官方接口');
  const scene = await read(settings, wallpaper);
  assert.equal(scene.fit,'contain');
  assert(scene.name.includes('预览图'));
  await main.waitForFunction(src => document.getElementById('liuli-wallpaper-style').textContent.includes(src), scene.src);
  assert(!JSON.stringify(requests).includes(dir));
  assert(!JSON.stringify(await read(settings,prefs)).includes(dir));
  console.log('PASS opt-in detection, multiple displays, scene preview, fit and cross-window apply');
  sourceKind = 'movie';
  await screen.selectOption('1');
  await action.click();
  await status('已应用 · 视频');
  await status('本地配置');
  const movie = await read(settings,wallpaper);
  assert.equal(movie.kind,'video');
  assert(movie.videoId);
  await main.locator('#liuli-video-wallpaper').waitFor({state:'attached'});
  assert(await main.locator('#liuli-video-wallpaper').evaluate(v => v.muted && v.loop));
  sourceKind = 'bad';
  await action.click();
  await status('项目预览图');
  assert(requests.some(r => r.action === 'preview'));
  assert.equal((await read(settings,wallpaper)).kind, 'image');
  assert.notEqual((await read(settings,wallpaper)).src,scene.src);
  await main.locator('#liuli-video-wallpaper').waitFor({state:'detached'});
  console.log('PASS real silent video import, IndexedDB playback and decoder fallback');
  await sourceMenu.selectOption('playlist');
  sourceKind = 'empty';
  const last = await read(settings,wallpaper);
  await action.click();
  await status('没有可用的播放列表');
  assert.deepEqual(await read(settings,wallpaper),last);
  await interval.fill('0');
  await action.click();
  await status('整数分钟');
  sourceKind = 'blue';
  await interval.fill('5');
  await auto.check();
  await status('已应用 · 图片');
  assert.equal((await read(settings,prefs)).minutes, 5);
  assert.equal((await read(settings,prefs)).auto,true);
  const count = choices.length;
  sourceKind = 'scene';
  await expire();
  await changed('blue');
  await sleep(160);
  assert.equal(choices.length,count+1);
  assert.equal(choices.at(-1).previous,'blue');
  assert.equal(choices.at(-1).mode,'playlist');
  await sourceMenu.selectOption('library');
  await status('3 项可选');
  assert.equal(await screen.isVisible(),false);
  assert.equal(choices.at(-1).mode,'library');
  await sourceMenu.selectOption('current');
  await status('已应用');
  await expire();
  await status('壁纸未变化');
  console.log('PASS failure retains wallpaper, bounded intervals, one owner, no repeats and unchanged detection');
  const network=settings.locator('.liuli-remote-wp');
  await network.getByRole('textbox').fill('https://fixture.test/example');
  await network.getByRole('checkbox').check();
  await network.getByRole('status').filter({hasText:'已更换'}).waitFor();
  assert.equal((await read(settings,prefs)).auto,false);
  sourceKind = 'hold';
  await action.click();
  for (let i=0; i<80 && !resume; i++) await sleep(25);
  assert(resume);
  assert.equal((await read(settings,remote)).auto,false);
  await settings.locator('input[type=file]').first().setInputFiles({
    name:'local.png',mimeType:'image/png',buffer:Buffer.from(data.green,'base64')
  });
  await settings.waitForFunction(k => JSON.parse(localStorage.getItem(k)).name === 'local.png',wallpaper);
  resume();
  await sleep(100);
  assert.equal((await read(settings,wallpaper)).name,'local.png');
  assert.equal((await read(settings,prefs)).auto,false);
  assert.equal(await second.evaluate(() => !!window.LiuliWallpaperEngine),true);
  assert.deepEqual(errors,[]);
  console.log('PASS URL source / Wallpaper Engine mutual exclusion and late-reply cancellation');
  await context.close();
}

(async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'liuli-we-fixture-'));
  const browser = await chromium.launch({headless:true, executablePath:process.argv[3] || undefined});
  try { await run(browser, dir); }
  finally {
    await browser.close();
    for (const file of ['red.png','blue.png','green.png','movie.webm','bad.mp4'])
      await fs.unlink(path.join(dir,file)).catch(() => {});
    await fs.rmdir(dir);
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
