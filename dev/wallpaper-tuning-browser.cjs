'use strict';
// Local Chromium fixtures. No QQ, network, user wallpaper or real settings.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');
const read = name => fs.readFileSync(path.resolve(__dirname, '..', name), 'utf8');

async function run(browser) {
  const page = await browser.newPage({ viewport: { width: 720, height: 750 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(3500);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const css = ['panel', 'settings-page', 'wallpaper-ui', 'wallpaper-tuning'].map(f => read('assets/' + f + '.css')).join('\n');
  await page.setContent('<!doctype html><html lang="zh"><head><style>' + css +
    'html,body{margin:0;font:14px "Microsoft YaHei UI",sans-serif}body{--ll-on-glass:#212638;--ll-on-glass-rgb:33,38,56;' +
    '--ll-app-bg:#fafbff;--ll-brand:#285ca8;--ll-on-brand:white;--ll-brand-rgb:40,92,168;--ll-shadow-rgb:10,18,32;' +
    '--ll-danger:#aa3929;--ll-wallpaper-dim:.12;--ll-radius-sm:9px;--ll-veil-rgb:30,50,90}' +
    'body[data-liuli-dark="1"]{--ll-app-bg:#1f2a33;--ll-on-glass:#e6f3fa;--ll-on-glass-rgb:230,243,250;' +
    '--ll-brand:#8fcef7;--ll-on-brand:#173144;--ll-brand-rgb:143,206,247}' +
    '#app{isolation:isolate;position:relative;box-sizing:border-box;min-height:100vh;background:blue;padding-top:16px}' +
    '#app::before{content:"";z-index:-1;position:absolute;inset:0;background:linear-gradient(90deg,red 50%,white 50%)}' +
    'body[data-demo] #app::before{background:linear-gradient(130deg,#547793,#a7bbc6)}' +
    '.liuli-wp-effect{background:radial-gradient(circle at 66% 40%,#fff2c2 0 8%,transparent 9%),linear-gradient(147deg,#384360,#ef9961)}' +
    '</style></head><body data-liuli-scope="main"><div id="app"><main class="setting-main"><div class="q-scroll-view"><div class="liuli-embedded">' +
    '<section class="liuli-tabpage liuli-wallpapers is-active"><section class="liuli-wall-card liuli-wall-current">' +
    '<div class="liuli-wall-picture"><div class="liuli-wp-preview-host"><div class="liuli-wp-stage2"><div class="liuli-wp-effect"></div>' +
    '</div></div></div><div class="liuli-wall-controls"><span class="liuli-wall-kind">当前壁纸</span>' +
    '<span class="liuli-wp-filename">暖色余晖</span></div></section></section></div></div></main></div></body></html>');
  await page.addScriptTag({ content: read('renderer/wallpaper-ui.js') });
  await page.addScriptTag({ content: read('renderer/wallpaper-tuning.js') });
  await page.evaluate(() => {
    window.writes = [];
    window.state = {};
    window.allowed = true;
    window.mounted = LiuliWallpaperTuning.mount(document.querySelector('.liuli-wall-current'), {
      read: () => ({ ...state }),
      apply(patch) {
        if (!allowed) return false;
        writes.push(patch);
        state = { ...state, ...patch };
        LiuliWallpaperTuning.applyVisual(state);
        mounted.refresh();
        return true;
      }
    });
    window.change = next => {
      state = next;
      LiuliWallpaperTuning.applyVisual(state);
      mounted.refresh();
    };
  });
  const panel = page.locator('.liuli-wall-tuning');
  const summary = panel.locator('summary');
  const button = name => panel.getByRole('button', { name, exact: true });
  const range = name => panel.getByRole('slider', { name, exact: true });
  const number = name => panel.getByRole('spinbutton', { name: name + '数值', exact: true });
  const filter = () => page.evaluate(() => getComputedStyle(document.getElementById('app'), '::before').filter);
  const image = { kind: 'image', src: 'a', mediaKey: 'local:a' };
  assert(await panel.isHidden());
  await page.evaluate(media => change(media), image);
  assert.equal(await panel.evaluate(el => el.open), false);
  await summary.click();
  assert.equal(await panel.getByRole('slider').count(), 3);
  assert.equal(await filter(), 'none');
  await range('亮度').press('ArrowRight');
  assert.equal(await number('亮度').inputValue(), '101');
  assert.equal(await filter(), 'brightness(1.01)');
  assert.equal(await page.locator('.liuli-wp-effect').evaluate(el => getComputedStyle(el).filter), await filter());
  assert.equal(await page.locator('#app').evaluate(el => getComputedStyle(el).filter), 'none');
  await number('饱和度').fill('70');
  assert.equal(await range('饱和度').inputValue(), '70');
  await button('看原图').click();
  assert.equal(await filter(), 'none');
  await button('看效果').click();
  assert.match(await filter(), /saturate\(0.7\)/);
  await button('重置亮度').click();
  assert.equal(await filter(), 'saturate(0.7)');
  await button('重置全部').click();
  assert.equal(await filter(), 'none');
  await range('模糊').press('End');
  assert.equal(await number('模糊').inputValue(), '24');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 720);
  const shot = await page.screenshot({ clip: { x: 0, y: 0, width: 720, height: 4 } });
  const pixels = await page.evaluate(async png => {
    const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + png)).blob());
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    return [0, 360, 719].map(x => [...ctx.getImageData(x, 0, 1, 1).data]);
  }, shot.toString('base64'));
  assert(pixels[0][0] > 245 && pixels[0][2] < 10, 'no blue backdrop leaks at blurred top-left edge');
  assert(pixels[2].every(n => n > 245), 'white edge remains white');
  assert(pixels[1][1] > 60 && pixels[1][1] < 196, 'center is actually blurred');
  await button('取消').click();
  assert.equal(await filter(), 'none');
  assert.deepEqual(await page.evaluate(() => writes), []);
  assert.equal(await page.locator('#liuli-wallpaper-tuning-defs').count(), 0);

  await summary.click();
  await range('亮度').press('Home');
  await page.evaluate(() => { allowed = false; });
  await button('保存').click();
  assert(await panel.getByRole('status').isVisible());
  assert(await panel.evaluate(el => el.open));
  await page.evaluate(() => { allowed = true; });
  await button('保存').click();
  assert.deepEqual(await page.evaluate(() => writes), [{ brightness: 50, saturation: 100, blur: 0 }]);
  assert.equal(await filter(), 'brightness(0.5)');
  await summary.click();
  await range('亮度').press('End');
  await page.evaluate(() => LiuliWallpaperTuning.applyVisual(state));
  assert.equal(await filter(), 'brightness(1.5)', 'a normal wallpaper refresh keeps the live preview');
  await page.evaluate(() => { document.querySelector('.liuli-tabpage').hidden = true; });
  await page.waitForFunction(() => !document.querySelector('.liuli-wall-tuning').open);
  assert.equal(await filter(), 'brightness(0.5)', 'leaving a tab drops its draft');
  await page.evaluate(() => { document.querySelector('.liuli-tabpage').hidden = false; });
  // No event loop turn between opening the editor and leaving the tab.
  await panel.evaluate(el => {
    el.open = true;
    el.closest('.liuli-tabpage').hidden = true;
  });
  await page.waitForFunction(() => !document.querySelector('.liuli-wall-tuning').open);
  await page.evaluate(() => { document.querySelector('.liuli-tabpage').hidden = false; });
  await summary.click();
  await range('亮度').press('End');
  await range('亮度').press('Escape');
  assert.equal(await filter(), 'brightness(0.5)');

  await page.evaluate(() => {
    change({ kind: 'video', src: 'poster', videoId: 'movie' });
    const v = document.createElement('video');
    v.id = 'liuli-video-wallpaper';
    v.hidden = true;
    document.getElementById('app').append(v);
    document.body.setAttribute('data-liuli-video-wallpaper', '');
    document.body.setAttribute('data-demo', '');
  });
  await summary.click();
  assert.equal(await panel.getByRole('slider').count(), 4);
  await number('播放速度').fill('1.25');
  await number('亮度').fill('114');
  await number('饱和度').fill('82');
  await number('模糊').fill('2');
  assert.match(await page.locator('video').evaluate(el => getComputedStyle(el).filter), /brightness\(1.14\)/);
  assert.equal(await filter(), 'none');
  for (const width of [260, 310, 360, 435, 512, 633, 720, 980]) {
    await page.setViewportSize({ width, height: 820 });
    await page.evaluate(dark => { document.body.dataset.liuliDark = dark; }, width % 3 ? '0' : '1');
    const metric = await panel.evaluate(el => ({
      clips: [...el.querySelectorAll('input,button,.liuli-tune-row,summary')].filter(x => x.scrollWidth > x.clientWidth + 2).length,
      total: el.scrollWidth - el.clientWidth,
      minSlider: Math.min(...[...el.querySelectorAll('[type=range]')].map(x => x.offsetWidth))
    }));
    assert(metric.clips === 0 && metric.total <= 1 && metric.minSlider > 50, width + ': ' + JSON.stringify(metric));
    if (process.argv[4]) {
      fs.mkdirSync(process.argv[4], { recursive: true });
      await page.locator('.liuli-wall-current').screenshot({ path: path.join(process.argv[4], 'video-' + width + '.png') });
    }
  }
  await button('保存').click();
  assert.deepEqual(await page.evaluate(() => writes.at(-1)), { brightness: 114, saturation: 82, blur: 2, speed: 1.25 });
  await summary.click();
  await range('模糊').press('End');
  await page.evaluate(media => {
    document.body.removeAttribute('data-liuli-video-wallpaper');
    change(media);
  }, image);
  assert.equal(await filter(), 'none');
  assert(!(await panel.evaluate(el => el.open)));
  await summary.click();
  await range('亮度').press('End');
  await page.evaluate(() => {
    state = { src: 'different', kind: 'image' };
    document.querySelector('.liuli-wall-tuning .liuli-btn--primary').click();
  });
  assert.equal(await page.evaluate(() => writes.length), 2, 'never save a stale draft into another item');
  assert.deepEqual(errors, []);
  console.log('PASS wallpaper tuning, image/video preview, alpha edges, keyboard, persistence and narrow layouts');
}
(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.argv[3] || undefined });
  try { await run(browser); } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
