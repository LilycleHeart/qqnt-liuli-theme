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
const { webm } = require('./video-policy-browser.cjs');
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
    return {red, blue, green};
  });
  for (const name of ['red', 'blue', 'green'])
    await fs.writeFile(path.join(dir, name + '.png'), Buffer.from(samples[name], 'base64'));
  // Keep actual decoding, independent of whether a background canvas
  // produced any frames during test setup.
  await fs.writeFile(path.join(dir, 'movie.webm'), Buffer.from(webm,'base64'));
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
      const project = sourceKind === 'scene' ?
        {id:'a'.repeat(64),projectKey:'b'.repeat(64),title:'Example',kind:'scene'} : {id:sourceKind};
      return {...project, type:video ? 'video' : sourceKind === 'scene' ? 'preview' : 'image',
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
  const pane = settings.getByRole('tabpanel', {name:'壁纸'});
  const current = pane.getByRole('region', {name:'当前壁纸'});
  const detect = block.getByRole('button', {name:'检测小红车'});
  const action = block.locator('.liuli-btn--primary');
  const screen = block.getByRole('radiogroup', {name:'小红车显示器'});
  const rendering = block.getByRole('radiogroup', {name:'网页与场景动态渲染'});
  const renderMode = name => rendering.getByRole('radio',{name,exact:true});
  const sourceMenu = block.getByRole('radiogroup', {name:'小红车壁纸来源'});
  const choice = name => sourceMenu.getByRole('radio', {name,exact:true});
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
  assert.equal(await renderMode('静态预览').getAttribute('aria-checked'), 'true');
  assert(await current.getByText('尚未设置壁纸').isVisible());
  assert(!(await settings.locator('.liuli-remote-wp').evaluate(el => el.open)));
  await detect.click();
  await status('播放列表 3 项');
  assert.equal(await screen.getByRole('radio').count(), 2);
  assert.equal(await choice('当前桌面').getAttribute('aria-checked'), 'true');
  await choice('当前桌面').press('ArrowRight');
  assert.equal(await choice('播放列表').getAttribute('aria-checked'),'true');
  await choice('播放列表').press('Home');
  assert.equal(await choice('当前桌面').getAttribute('aria-checked'),'true');
  await block.getByRole('button', {name:'增加间隔'}).click();
  assert.equal(await interval.inputValue(), '5');
  await block.getByRole('button', {name:'减少间隔'}).click();
  assert.equal(await interval.inputValue(), '1');
  assert(await block.getByRole('button', {name:'减少间隔'}).isDisabled());
  assert.equal(await auto.isChecked(), false);
  for (const width of [320,390,465,510,560,640,840,1024]) {
    await settings.setViewportSize({width, height:860});
    const overflow = await pane.evaluate(root => [root,...root.querySelectorAll(
      '.liuli-wall-card,.liuli-we-modes,.liuli-we-modes button,.liuli-we-render,.liuli-we-render button,.liuli-wall-heading,.liuli-wall-row,.liuli-wall-footer,.liuli-wall-controls'
    )].filter(node => node.scrollWidth > node.clientWidth+1).map(node => node.className));
    assert.deepEqual(overflow, [], 'Wallpaper controls overflow at ' + width + ': ' + overflow.join(','));
    const note = await block.locator('.liuli-we-render-note').evaluate(el => ({
      width:el.clientWidth, row:el.parentElement.clientWidth,
      lines:el.clientHeight / parseFloat(getComputedStyle(el).lineHeight)
    }));
    assert(note.width >= note.row - 2 && note.lines < 2.2, 'Rendering help must span the card at ' + width);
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
  assert.equal(scene.weVersion,'a'.repeat(64));
  assert.equal(scene.weKind,'scene');
  assert.equal(scene.mediaKey,'we:'+'b'.repeat(64));
  assert(scene.name.includes('预览图'));
  await main.waitForFunction(src => document.getElementById('liuli-wallpaper-style').textContent.includes(src), scene.src);
  assert(!JSON.stringify(requests).includes(dir));
  assert(!JSON.stringify(await read(settings,prefs)).includes(dir));
  assert(!requests.some(r => r.action === 'live-open'));
  await renderMode('静态预览').press('ArrowRight');
  assert.equal(await renderMode('自动选择').getAttribute('aria-checked'), 'true');
  await block.getByText(/已恢复预览图/).waitFor();
  assert(requests.some(r => r.action === 'live-open' && r.hash === '#/main/message'));
  assert(!requests.some(r => r.action === 'live-open' && r.hash.startsWith('#/setting')));
  assert.equal((await read(settings,wallpaper)).src,scene.src);
  await renderMode('原生动态').click();
  await main.waitForFunction(() => window.LiuliWeLive.mode() === 'native');
  await renderMode('静态预览').click();
  await main.waitForFunction(() => window.LiuliWeLive.mode() === 'preview');
  console.log('PASS opt-in detection, multiple displays, scene preview, fit and cross-window apply');
  sourceKind = 'movie';
  await screen.getByRole('radio',{name:'显示器 2'}).click();
  await action.click();
  await status('已应用 · 视频');
  await status('本地配置');
  const movie = await read(settings,wallpaper);
  assert.equal(movie.kind,'video');
  assert(movie.videoId);
  assert(await current.getByRole('button',{name:'裁剪壁纸'}).isDisabled());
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
  await choice('播放列表').click();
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
  assert.equal((await read(settings,wallpaper)).weVersion,undefined,'Random draws must not start projects');
  await choice('本地壁纸库').click();
  await status('3 项可选');
  assert.equal(await screen.isVisible(),false);
  assert.equal(choices.at(-1).mode,'library');
  await choice('当前桌面').click();
  await status('已应用');
  await expire();
  await status('壁纸未变化');
  console.log('PASS failure retains wallpaper, bounded intervals, one owner, no repeats and unchanged detection');
  const network=settings.locator('.liuli-remote-wp');
  await network.locator('summary').click();
  await network.getByRole('textbox').fill('https://fixture.test/example');
  await network.getByRole('checkbox').check();
  await network.getByRole('status').filter({hasText:'已更换'}).waitFor();
  assert.equal((await read(settings,prefs)).auto,false);
  const savedBeforeCancel = await read(settings,wallpaper);
  sourceKind = 'hold';
  await action.click();
  for (let i=0; i<80 && !resume; i++) await sleep(25);
  assert(resume);
  assert(await block.getByRole('progressbar').isVisible());
  await block.getByRole('button', {name:'取消读取'}).click();
  resume();
  resume = null;
  await status('已取消');
  assert.deepEqual(await read(settings,wallpaper),savedBeforeCancel);
  await sleep(80);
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
  await current.getByRole('button',{name:'放大预览'}).click();
  await settings.keyboard.press('Escape');
  assert(await current.getByRole('button',{name:'放大预览'}).isVisible());
  await current.getByRole('button',{name:'填充',exact:true}).click();
  await current.getByRole('button',{name:'裁剪壁纸'}).click();
  await settings.keyboard.press('Minus');
  await settings.keyboard.press('ArrowRight');
  await settings.keyboard.press('Enter');
  const cropped = await read(settings,wallpaper);
  assert(cropped.area && cropped.area.w > 0 && cropped.area.h < 1);
  await current.getByRole('button',{name:'编辑选区'}).click();
  await settings.keyboard.press('Minus');
  await settings.keyboard.press('Escape');
  assert.deepEqual((await read(settings,wallpaper)).area,cropped.area);
  await current.getByRole('button',{name:'清除选区'}).click();
  assert.equal((await read(settings,wallpaper)).area, null);
  await current.getByRole('button',{name:'移除壁纸'}).click();
  assert.equal(await read(settings,wallpaper),null);
  assert(await current.getByText('尚未设置壁纸').isVisible());
  const longName = '用户自定义尺寸的壁纸'.repeat(12) + '.png';
  const drop = await current.locator('.liuli-wall-picture').evaluate((node, [base64,name]) => {
    const files = new DataTransfer();
    files.items.add(new File([Uint8Array.from(atob(base64), c => c.charCodeAt(0))],name,{type:'image/png'}));
    const send = type => node.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:files}));
    send('dragover');
    const hovering = node.classList.contains('is-dropping');
    send('drop');
    return [hovering,node.classList.contains('is-dropping')];
  }, [data.blue,longName]);
  assert.deepEqual(drop,[true,false]);
  await settings.waitForFunction(([k,name]) => JSON.parse(localStorage.getItem(k)||'{}').name === name,[wallpaper,longName]);
  for (const width of [320,385,485,550,720]) {
    await settings.setViewportSize({width,height:820});
    const metrics = await current.evaluate(node => {
      const name = node.querySelector('.liuli-wp-filename');
      // The mini wallpaper toggle shares the fit row's styling. Each group
      // must have one selection, regardless of its position in this card.
      return [node.scrollWidth <= node.clientWidth + 1,name.scrollWidth > name.clientWidth,
        getComputedStyle(name).textOverflow,
        node.querySelectorAll('[aria-label="壁纸适应模式"] [aria-pressed=true]').length,
        node.querySelectorAll('[data-liuli-setting="miniWindowWallpaper"] [aria-pressed=true]').length];
    });
    assert.deepEqual(metrics,[true,true,'ellipsis',1,1], 'Long filenames must not push controls offscreen at ' + width);
  }
  console.log('PASS responsive controls, cancellation, preview, keyboard crop, restore and removal');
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
