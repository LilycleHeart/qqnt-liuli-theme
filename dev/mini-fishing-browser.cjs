'use strict';
// Local, synthetic QQ mini shell. Exercise the complete renderer and a second
// settings document sharing storage. No QQ login, chat data or user images.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');
const root = path.resolve(__dirname, '..');
const mini = `<!doctype html><meta charset="utf-8"><style>
  html,body,#app,.mini-fishing-page{margin:0;height:100%;background:transparent}
  *{box-sizing:border-box}
  .mini-fishing-content{height:100%;padding:15px}
  .mini-fishing-shell{height:100%;overflow:hidden;background:white;border:1px solid transparent}
  .mini-fishing-inner{height:100%;display:flex;flex-direction:column}
  .mini-fishing-shell__titlebar{height:32px;flex:none;opacity:var(--mini-fishing-content-opacity,1)}
  .mini-fishing-shell__body{flex:1;min-height:0;overflow:hidden}
  .mini-fishing-empty{height:100%;padding:8px}
  .mini-fishing-empty__drop-zone{height:100%;overflow:hidden;border:1px dashed gray}
  .mini-fishing-empty__content{height:100%;display:flex;flex-direction:column;align-items:center;overflow:hidden;padding:64px 36px 0}
  .mini-fishing-empty__icon{flex:none}
  .mini-fishing-empty__title{font:20px/28px sans-serif;margin-top:16px;text-align:center;white-space:nowrap}
  .mini-fishing-empty__divider{margin-top:16px;line-height:22px}
  .mini-fishing-empty__entries{display:grid;place-content:start center;grid-template-columns:repeat(3,72px);
    width:100%;gap:8px;overflow-y:auto;margin-top:16px;padding-bottom:16px;min-height:0;flex:1}
  .mini-fishing-content-entry-card{width:72px;height:72px;border-radius:8px;padding:0;border:none}
  .mini-fishing-conversation{height:100%;background:#111;display:flex;flex-direction:column;justify-content:flex-end}
  .mini-fishing-composer__footer{display:flex;align-items:center;padding:8px 12px;justify-content:space-between}
  .mini-fishing-composer__func-bar{display:flex;gap:6px}
  .mini-fishing-composer__func-bar button{width:30px;height:30px}
  .mini-fishing-composer__send{width:60px;height:28px;display:flex;align-items:center;justify-content:center;
    border-radius:16px;padding:0 12px;font-size:12px;background:transparent}
  .mini-fishing-composer__send--disabled{opacity:.3;pointer-events:none}
  *,*::before,*::after{animation:none!important;transition:none!important}
</style>
<body q-platform="win32" q-theme="dark" window-name="MiniFishingWindow" class="q-theme-tokens-dark">
<div id="app"><div class="mini-fishing-page"><div class="mini-fishing-content"><div class="mini-fishing-shell">
<div class="mini-fishing-inner"><div class="mini-fishing-shell__titlebar"></div><div class="mini-fishing-shell__body">
<div class="mini-fishing-empty"><div class="mini-fishing-empty__drop-zone"><div class="mini-fishing-empty__content">
<i class="mini-fishing-empty__icon" style="width:100px;height:100px"></i>
<div class="mini-fishing-empty__title">拖拽QQ聊天到迷你窗<br>帮你守护隐私</div><div class="mini-fishing-empty__divider">或添加以下内容</div>
<div class="mini-fishing-empty__entries">${['聊天','小说','自选股'].map(name =>
    '<button class="mini-fishing-content-entry-card"><span class="mini-fishing-content-entry-card__label">' + name + '</span></button>').join('')}
</div></div></div></div></div></div></div></div></div></div>`;
const settings = `<!doctype html><meta charset="utf-8"><style>
  html,body,#app,.setting-layout,.setting-main,.setting-main__content,.q-scroll-view{margin:0;height:100%}
  .setting-layout{display:flex}.setting-tab{width:160px}.setting-main{min-width:0;flex:1;position:relative}
  .setting-title{height:69px}.wrapper{height:calc(100% - 70px)}
</style><body q-platform="win32" q-theme="dark"><div id="app"><div class="setting-layout">
<aside class="setting-tab"><div class="nav-bar"><div class="nav-item nav-item-active"><span class="name">通用</span></div></div></aside>
<section class="setting-main"><div class="setting-title"><div class="icon-area"></div>通用</div>
<div class="wrapper layout-center"><div class="setting-main__content"><div class="q-scroll-view"></div></div></div>
</section></div></div>`;
const wallpaper = color => 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="100%" height="100%" fill="' + color + '"/></svg>');
const first = { src: wallpaper('#d52a41'), fit: 'cover' };
const second = { src: wallpaper('#0960de'), fit: 'contain', videoId: 'poster-only', kind: 'video' };

async function cardMetrics(page) {
  return page.evaluate(() => {
    const grid = document.querySelector('.mini-fishing-empty__entries');
    const box = grid.getBoundingClientRect();
    return { overflow: grid.scrollWidth - grid.clientWidth, cards: [...grid.children].map(card => {
      const r = card.getBoundingClientRect();
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return { gap: Math.min(r.x - box.x, box.right - r.right, r.top - box.top, box.bottom - r.bottom),
        width: r.width, height: r.height, reachable: card.contains(hit), text: card.scrollWidth <= card.clientWidth };
    }) };
  });
}
async function paint(page) {
  const png = await page.screenshot({ omitBackground: true, scale: 'css' });
  return page.evaluate(async data => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + data;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width; canvas.height = image.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const pixel = (x,y) => [...ctx.getImageData(x,y,1,1).data];
    return { corner: pixel(16,16)[3], outside: pixel(3,80)[3], center: pixel(175,240) };
  }, png.toString('base64'));
}

// As in QQ, a plain, unnamed auxiliary document gets copies of the parent's
// stylesheets. The page's inline CSS variables and scripts are absent.
async function popupPalette(page, popup) {
  const styles = await page.evaluate(() => [...document.querySelectorAll('style[id^="liuli-"]')].map(s => s.textContent).join('\n'));
  assert(!styles.includes(first.src) && !styles.includes(second.src));
  await popup.setContent(`<style>
    .mini-fishing-slider__track{background:var(--brand_standard)}
    .mini-fishing-slider__mark--active{background:linear-gradient(var(--brand_standard),transparent)}
    .mini-fishing-slider__thumb{background:#002846;width:8px;height:20px}
    ${styles}</style><body class="q-theme-tokens-dark"><section class="mini-fishing-aux-overlay__panel">
    <span class="mini-fishing-aux-overlay__slider-label">内容透明度</span>
    <div class="mini-fishing-slider"><div class="mini-fishing-slider__rail">
    <div class="mini-fishing-slider__track"></div><i class="mini-fishing-slider__mark--active"></i>
    <div class="mini-fishing-slider__thumb"></div></div></div></section>`);
  const expected = await page.evaluate(() => ['--ll-brand', '--ll-popup-bg', '--ll-on-glass'].map(key => {
    const el = document.createElement('i');
    document.body.append(el);
    el.style.color = 'var(' + key + ')';
    const c = getComputedStyle(el).color;
    el.remove();
    return c;
  }));
  const actual = await popup.evaluate(() => {
    const css = q => getComputedStyle(document.querySelector('.mini-fishing-' + q));
    return [css('slider__track').backgroundColor, css('aux-overlay__panel').backgroundColor,
      css('aux-overlay__slider-label').color, css('slider__thumb').borderTopColor,
      css('slider__mark--active').backgroundImage, css('slider__thumb').borderRadius];
  });
  assert.deepEqual(actual.slice(0,4), [...expected, expected[0]]);
  assert(actual[4].includes(expected[0]));
  assert.equal(actual[5], '50%');
  return expected[0];
}
async function main() {
  const { source, assets, version } = await require('../resources.cjs')(root);
  const bootstrap = { assets, wallpaper: '', token: '[fixture]', info: { host: 'native', themeVersion: version, versions: {} } };
  const browser = await chromium.launch({ headless: true, executablePath: process.argv[3] || undefined });
  const errors = [];
  try {
    const context = await browser.newContext({ deviceScaleFactor: 1.5, reducedMotion: 'reduce' });
    context.setDefaultTimeout(5000);
    context.on('page', p => p.on('pageerror', error => errors.push(error.message)));
    await context.route('**/*', r => r.request().url().startsWith('https://liuli.test/')
      ? r.fulfill({contentType:'text/html', body: r.request().url().includes('settings.html') ? settings : mini}) : r.abort());
    const boot = async page => {
      await page.evaluate('(()=>{const bootstrap=' + JSON.stringify(bootstrap) + ';\n' + source + '\n})()');
      await page.evaluate(() => window.SnowLoraLiuli.ready);
    };
    const [page, panel, popup] = await Promise.all([context.newPage(),context.newPage(),context.newPage()]);
    await page.setViewportSize({ width:350, height:510 });
    await page.goto('https://liuli.test/index.html#/mini-fishing');
    assert.equal((await cardMetrics(page)).cards[0].gap,-2);
    await page.evaluate(w => {
      localStorage.setItem('liuli-dsh-settings', JSON.stringify({colorSource:'custom',customColor:'#ca4573',chatStyle:'tim',dimDark:0}));
      localStorage.setItem('liuli-dsh-wallpaper', JSON.stringify(w));
    }, first);
    await boot(page);
    const layer = () => page.evaluate(() => {
      const s = getComputedStyle(document.querySelector('.mini-fishing-shell'),'::before');
      return { image: s.backgroundImage !== 'none', size: s.backgroundSize, filter: s.filter,
        bodyPaint: getComputedStyle(document.querySelector('#app'),'::before').backgroundImage !== 'none',
        movie: !!document.querySelector('#liuli-video-layer, #liuli-video-wallpaper'),
        saved: !!document.documentElement.style.getPropertyValue('--ll-mini-image') };
    });
    assert.equal((await layer()).image, false);
    for (const [width,height] of [[350,510],[320,480],[300,380],[480,600]]) {
      await page.setViewportSize({width,height});
      const {cards,overflow} = await cardMetrics(page);
      assert.equal(overflow, 0);
      assert(cards.length === 3 && cards.every(b => b.gap >= -0.1 && b.reachable && b.text && b.height === 72 && b.width >= 54),
        JSON.stringify({width,height,cards}));
    }
    await page.setViewportSize({width:350,height:510});
    await page.locator('.mini-fishing-shell__body').evaluate(n => {
      n.innerHTML = '<div class="mini-fishing-conversation"><div class="mini-fishing-composer__footer">' +
        '<div class="mini-fishing-composer__func-bar">' + '<button></button>'.repeat(4) +
        '</div><div class="mini-fishing-composer__send mini-fishing-composer__send--disabled"><span>发送</span></div></div></div>';
    });
    const send = page.locator('.mini-fishing-composer__send');
    const state = () => send.evaluate(n => {
      const s = getComputedStyle(n), r = n.getBoundingClientRect(), f = n.previousElementSibling.getBoundingClientRect();
      return [s.pointerEvents, s.opacity, s.backgroundColor, s.color, f.right <= r.left && r.right < innerWidth - 15 &&
        r.bottom < innerHeight - 15 && n.scrollWidth <= n.clientWidth];
    });
    const opacity = v => page.evaluate(v => document.documentElement.style.setProperty('--mini-fishing-background-opacity', String(v)),v);
    await opacity(0);
    const disabled = await state();
    assert.deepEqual(disabled.slice(0,2),['none','1']);
    assert(disabled[4] && disabled[2] !== 'rgba(0, 0, 0, 0)' && disabled[3] !== disabled[2]);
    await send.evaluate(n => n.classList.remove('mini-fishing-composer__send--disabled'));
    const active = await state();
    assert(active[0] !== 'none' && active[4] && active[2] !== disabled[2] && active[3] !== active[2]);
    const accent = await popupPalette(page, popup);
    assert.equal(active[2], accent);
    await panel.setViewportSize({width:900,height:780});
    await panel.goto('https://liuli.test/settings.html#/setting/settings/common');
    await boot(panel);
    await panel.locator('.liuli-settings-nav').click();
    await panel.locator('.liuli-find-open').click();
    await panel.locator('.liuli-find-input').fill('迷你窗');
    await panel.keyboard.press('Enter');
    const row = panel.locator('[data-liuli-setting=miniWindowWallpaper]');
    await row.waitFor({state:'visible'});
    assert.equal(await row.locator('[aria-pressed=true]').textContent(),'关闭');
    for (const width of [900,590,480]) {
      await panel.setViewportSize({width,height:720});
      assert(await row.evaluate(n => n.scrollWidth <= n.clientWidth && [...n.querySelectorAll('button')].every(b =>
        b.getBoundingClientRect().right <= n.getBoundingClientRect().right + 1 && b.clientWidth >= b.scrollWidth)), 'setting fit ' + width);
    }
    const toggle = async on => {
      await row.locator('[data-setting-value="'+on+'"]').click();
      await page.waitForFunction(value => !!document.body.dataset.liuliMiniWallpaper === value,on);
      assert.equal(await row.locator('[aria-pressed=true]').textContent(),on?'开启':'关闭');
    };
    await toggle(true);
    assert.deepEqual(await page.evaluate(() => [window.__liuliSettingsCache.chatStyle, document.body.dataset.liuliChatStyle]),['tim','tim']);
    assert((await layer()).image && !(await layer()).bodyPaint);
    assert.equal((await paint(page)).center[3], 0, 'zero opacity must not paint the image or any opaque shell');
    await opacity(0.5);
    assert(Math.abs((await paint(page)).center[3]-128)<=1);
    await opacity(1);
    const pixels = await paint(page);
    assert.equal(pixels.corner,0);
    assert.equal(pixels.outside,0);
    assert(pixels.center[0]>170 && pixels.center[2]<100 && pixels.center[3]===255,JSON.stringify(pixels));
    await panel.evaluate(() => {
      const cfg = JSON.parse(localStorage.getItem('liuli-dsh-settings'));
      localStorage.setItem('liuli-dsh-settings',JSON.stringify({...cfg, customColor:'#07862e'}));
    });
    await page.waitForFunction(() => document.body.dataset.liuliSource === '#07862e');
    const green = await popupPalette(page,popup);
    assert.notEqual(green,accent);
    await panel.evaluate(() => localStorage.setItem('liuli-dsh-mode','light'));
    await page.waitForFunction(() => document.body.dataset.liuliDark === '0');
    const light = await popupPalette(page,popup);
    assert.notEqual(light,green);
    assert.equal((await state())[2],light);
    await panel.evaluate(() => localStorage.removeItem('liuli-dsh-mode'));
    await page.waitForFunction(() => document.body.dataset.liuliDark === '1');
    assert.equal(await popupPalette(page,popup),green);
    const replace = w => panel.evaluate(w => w ? localStorage.setItem('liuli-dsh-wallpaper',JSON.stringify(w))
      : localStorage.removeItem('liuli-dsh-wallpaper'), w);
    await replace(second);
    await page.waitForFunction(() => document.documentElement.style.getPropertyValue('--ll-mini-size') === 'contain');
    assert.equal((await layer()).movie,false);
    assert((await paint(page)).center[2] > 180);
    await replace({ ...first, brightness:80, saturation:70, blur:2, area:{x:.3,y:.2,w:.35,h:.45} });
    await page.waitForFunction(() => document.documentElement.style.getPropertyValue('--ll-mini-size').includes('%'));
    const crop = await layer();
    assert(crop.filter.includes('brightness') && crop.filter.includes('saturate') && crop.filter.includes('liuli-wallpaper-soften'));
    await page.setViewportSize({width:480,height:460});
    await page.waitForFunction(old => getComputedStyle(document.querySelector('.mini-fishing-shell'),'::before').backgroundSize !== old, crop.size);
    await replace(null);
    await page.waitForFunction(() => !document.body.dataset.liuliMiniWallpaper);
    assert(!(await layer()).image && !(await layer()).saved);
    await replace({...first,fit:'stretch'});
    await page.waitForFunction(() => document.body.dataset.liuliMiniWallpaper === '1');
    assert((await layer()).size.endsWith('100% 100%'));
    await page.reload();
    await boot(page);
    assert((await layer()).image,'setting restored after reload');
    for (const [route, name] of [['#/mini-fishing','MiniFishingOpacityWindow'], ['#/toast-msg',''], ['#/tray-notification',''],
      ['#/mini-fishing/other',''], ['#/av','MiniFishingWindow'], ['#/blank','MiniFishingWindow'], ['#/mini-fishing','MiniFishingWindow']]) {
      await page.evaluate(([route, name]) => {
        history.replaceState(null,'',route);
        document.body.setAttribute('window-name', name);
        window.dispatchEvent(new Event('liuli-route'));
      },[route,name]);
      const expected = route === '#/mini-fishing' && name === 'MiniFishingWindow';
      const info = await layer();
      assert.equal(info.image,expected,route);
      assert.equal(info.saved,expected,route);
      assert(!info.bodyPaint,route);
    }
    await toggle(false);
    assert(!(await layer()).image && !(await layer()).saved);
    assert.deepEqual(errors,[]);
    console.log('PASS mini cards, composer, popup palette, settings search/sync, alpha, crop, tuning, poster and route reuse');
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode=1; });
