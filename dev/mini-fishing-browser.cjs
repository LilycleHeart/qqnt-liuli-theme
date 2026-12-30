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
  .mini-fishing-window-controls{height:100%;display:flex;justify-content:space-between;-webkit-app-region:drag}
  .mini-fishing-window-controls__group{height:100%;display:flex;align-items:center;-webkit-app-region:no-drag}
  .mini-fishing-window-controls__button{width:32px;height:24px;background:transparent;padding:0;border:none}
  .mini-fishing-shell__body{flex:1;min-height:0;overflow:hidden}
  .mini-fishing-empty{height:100%;padding:8px}
  .mini-fishing-empty__drop-zone{height:100%;display:flex;flex-direction:column;overflow:hidden;border:1px dashed gray}
  .mini-fishing-empty__content{flex:1;min-height:0;display:flex;flex-direction:column;align-items:center;
    overflow:hidden;padding:64px 36px 0;opacity:var(--mini-fishing-content-opacity,1)}
  .mini-fishing-empty__icon{flex:none;display:grid;place-items:center}
  .mini-fishing-empty__icon::after{content:"";width:65%;height:50%;background:repeating-linear-gradient(90deg,black 0 4px,white 4px 8px)}
  .mini-fishing-empty__title{flex:none;font:20px/28px sans-serif;margin-top:16px;text-align:center;white-space:nowrap}
  .mini-fishing-empty__divider{display:flex;justify-content:center;flex:none;margin-top:16px;line-height:22px}
  .mini-fishing-empty__entries{display:grid;place-content:start center;grid-template-columns:repeat(3,72px);
    width:100%;gap:8px;overflow-y:auto;margin-top:16px;padding-bottom:16px;min-height:0;flex:1}
  .mini-fishing-content-entry-card{width:72px;height:72px;border-radius:8px;padding:0;border:none}
  .mini-fishing-conversation{height:100%;background:#111;display:flex;flex-direction:column;justify-content:flex-end}
  .mini-fishing-composer{position:relative;min-height:96px}
  .mini-fishing-composer__editor{height:48px}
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
<div class="mini-fishing-inner"><div class="mini-fishing-shell__titlebar"><div class="mini-fishing-window-controls">
${[2,5].map(count => '<div class="mini-fishing-window-controls__group">' +
  '<button class="mini-fishing-window-controls__button"></button>'.repeat(count) + '</div>').join('')}
</div></div>
<div class="mini-fishing-shell__body">
<div class="mini-fishing-empty"><div class="mini-fishing-empty__drop-zone"><div class="mini-fishing-empty__content">
<i class="mini-fishing-empty__icon" style="width:100px;height:100px"></i>
<div class="mini-fishing-empty__title">拖拽QQ聊天到迷你窗<br>帮你守护隐私</div>
<div class="mini-fishing-empty__divider"><span class="mini-fishing-empty__divider-text">或添加以下内容</span></div>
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
    // Sample a stripe pattern both under the glass and in an exposed margin.
    const range = (x,y,length = 48) => {
      const row = Array.from({length},(_,i) => pixel(x+i,y)[0]);
      return Math.max(...row)-Math.min(...row);
    };
    const badge = document.querySelector('.mini-fishing-empty__icon')?.getBoundingClientRect();
    return { corner: pixel(16,16)[3], outside: pixel(3,80)[3], center: pixel(175,240),
      wall: range(60,85), editor: range(60,423),
      icon: badge && range(badge.x+25,badge.y+42,42) };
  }, png.toString('base64'));
}

const deviation = page => page.evaluate(() =>
  Number(document.querySelector('#liuli-wallpaper-tuning-defs feGaussianBlur')?.getAttribute('stdDeviation') || 0));

async function checkForeground(page, empty) {
  const shell = page.locator('.mini-fishing-shell');
  await shell.evaluate(n => {
    n.style.setProperty('--ll-mini-image', 'repeating-linear-gradient(90deg, black 0 4px, white 4px 8px)');
    n.style.setProperty('--mini-fishing-content-opacity', '0.97');
  });
  const chat = await paint(page);
  assert(chat.wall < 12 && chat.editor < 12, JSON.stringify(chat));
  const editor = page.locator('.mini-fishing-composer__editor');
  assert(await editor.evaluate(n => {
    const r = n.getBoundingClientRect();
    return getComputedStyle(n).filter === 'none' && getComputedStyle(n).backdropFilter === 'none' &&
      getComputedStyle(n, '::before').content === 'none' &&
      n.contains(document.elementFromPoint(r.x + 30, r.y + 24));
  }), 'the editor stays unfiltered, unobstructed and interactive');
  const content = page.locator('.mini-fishing-shell__body');
  const composer = await content.evaluate((n, html) => {
    const prev = n.innerHTML;
    n.innerHTML = html;
    return prev;
  }, empty);
  const sample = await paint(page);
  assert(sample.wall < 12 && sample.icon > 200, 'blur only the wallpaper, keep the foreground sharp');
  assert(await page.evaluate(() => {
    const css = q => getComputedStyle(document.querySelector(q));
    return css('.mini-fishing-shell__titlebar').opacity === '0.97' &&
      css('.mini-fishing-empty__content').opacity === '0.97' &&
      css('.mini-fishing-window-controls__group').opacity === '1' &&
      ['.mini-fishing-window-controls__group', '.mini-fishing-empty__icon', '.mini-fishing-empty__title',
        '.mini-fishing-empty__divider-text', '.mini-fishing-content-entry-card'].every(q => {
        const s = css(q);
        return s.backdropFilter === 'none' && s.boxShadow === 'none' &&
          (q.endsWith('card') || s.backgroundColor === 'rgba(0, 0, 0, 0)');
      });
  }), 'no extra button plates or double-applied opacity');
  for (const [width,height] of [[350,510],[320,480],[300,380],[300,340],[280,320],[480,600]]) {
    await page.setViewportSize({width,height});
    const {cards,overflow} = await cardMetrics(page);
    assert(overflow === 0 && cards.length === 3 && cards.every(b => b.gap >= -0.1 && b.reachable && b.text && b.height === 72),
      JSON.stringify({width,height,cards,overflow}));
    assert(await page.locator('.mini-fishing-window-controls').evaluate(n => {
      const [a,b] = [...n.children].map(g => g.getBoundingClientRect());
      return b.left-a.right >= 24 && [...n.querySelectorAll('button')].every(x => {
        const r = x.getBoundingClientRect();
        return r.width >= 24 && r.height >= 24 && x.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      });
    }), 'titlebar lost its drag gap or a button at ' + width);
  }
  await page.setViewportSize({width:350,height:510});
  await shell.evaluate(n => {
    n.style.removeProperty('--ll-mini-image');
    n.style.removeProperty('--mini-fishing-content-opacity');
  });
  await content.evaluate((n, html) => { n.innerHTML = html; }, composer);
}

// QQ opens a same-origin empty document and mounts the two native rows later.
// Only the opener runs the plugin. Recreate its stylesheet copy and rail geometry.
async function openPanel(page, name = 'MiniFishingOverlayWindow/default') {
  // Playwright can report close before the opener drops the named window.
  // Opening it in that gap reuses a dying WindowProxy and emits no popup.
  await page.waitForFunction(() => !window.fixturePopup || window.fixturePopup.closed);
  const popupEvent = page.waitForEvent('popup');
  const create = page.evaluate(name => {
    const w = window.open('about:blank', name, 'width=320,height=480');
    if (!w || w.closed) throw new Error('Popup creation failed');
    window.fixturePopup = w;
    const doc = w.document;
    const style = doc.createElement('style');
    style.textContent = `
      * {box-sizing:border-box}
      .mini-fishing-aux-overlay__panel{position:absolute;left:66px;top:31px;width:240px;padding:16px 12px}
      .mini-fishing-aux-overlay__slider-row{display:flex;align-items:center;gap:12px;height:20px}
      .mini-fishing-aux-overlay__slider-row + label{margin-top:16px}
      .mini-fishing-aux-overlay__slider-label{flex:0 0 70px;font:14px/20px sans-serif}
      .mini-fishing-slider{flex:1;display:flex;align-items:center;height:20px}
      .mini-fishing-slider__rail{position:relative;width:100%;height:16px}
      .mini-fishing-slider__track{background:var(--brand_standard);height:4px}
      .mini-fishing-slider__thumb{position:absolute;top:50%;transform:translate(-50%,-50%)}
    `;
    doc.head.append(style);
    for (const sheet of document.querySelectorAll('style[id^="liuli-"]')) doc.head.append(sheet.cloneNode(true));
    w.setTimeout(() => {
      const native = doc.createElement('section');
      native.className = 'mini-fishing-aux-overlay__panel';
      native.innerHTML = ['内容透明度', '背景透明度'].map(text =>
        '<label class="mini-fishing-aux-overlay__slider-row"><span class="mini-fishing-aux-overlay__slider-label">' +
        text + '</span><div class="mini-fishing-slider"><div class="mini-fishing-slider__rail">' +
        '<div class="mini-fishing-slider__track" style="width:100%"></div>' +
        '<span class="mini-fishing-slider__mark"></span>'.repeat(5) +
        '<div class="mini-fishing-slider__thumb" role="slider" aria-label="' + text + '" style="left:100%"></div>' +
        '</div></div></label>').join('');
      doc.body.appendChild(native);
      w.nativeClicks = 0;
      for (const row of native.children) row.addEventListener('click', () => ++w.nativeClicks);
    }, 10);
  }, name);
  const [popup] = await Promise.all([popupEvent, create]);
  await popup.locator('.mini-fishing-aux-overlay__slider-row').first().waitFor();
  return popup;
}

async function checkPanel(page, settings, toggle) {
  const unrelated = await openPanel(page, 'OtherPopup');
  assert.equal(await unrelated.locator('.liuli-mini-wall').count(), 0);
  await unrelated.close();
  const popup = await openPanel(page);
  const sw = popup.getByRole('switch', {name:'跟随聊天壁纸'});
  const input = popup.getByRole('slider', {name:'壁纸模糊度'});
  await sw.waitFor();
  assert(await sw.isChecked() && await input.isEnabled());
  assert.equal(await input.inputValue(), '8');
  const checkOrder = async () => assert.deepEqual(await popup.evaluate(() => {
    const r = document.querySelector('section').getBoundingClientRect();
    const rails = [...document.querySelectorAll('.mini-fishing-slider__rail')].map(n => {
      const b = n.getBoundingClientRect();
      return [b.left, b.width, b.y + b.height / 2];
    });
    const toggle = document.querySelector('.liuli-mini-toggle input').getBoundingClientRect();
    const order = [...document.querySelectorAll('.liuli-mini-wall input')].map(n => n.type);
    return [r.width, r.height, ...rails, toggle.y + toggle.height / 2, order];
  }), [240,160,[160,134,57],[160,134,93],[160,134,129],165,['range','checkbox']]);
  await checkOrder();
  for (const name of ['内容透明度','背景透明度']) await popup.getByRole('slider', { name }).click();
  assert.equal(await popup.evaluate(() => window.nativeClicks), 2);
  const settingsValue = () => settings.locator('[data-liuli-setting=miniWindowWallpaper] [aria-pressed=true]').textContent();
  await sw.click();
  await settings.waitForFunction(() => !window.__liuliSettingsCache.miniWindowWallpaper);
  assert.equal(await settingsValue(), '关闭');
  assert(await input.isDisabled());
  await checkOrder();
  assert.equal(await deviation(page), 0);
  await toggle(true);
  assert(await sw.isChecked() && await input.isEnabled());
  assert.equal(await deviation(page), 8);
  await input.press('Home');
  assert.equal(await deviation(page), 0);
  assert.equal(await page.locator('.mini-fishing-shell').evaluate(n => getComputedStyle(n,'::before').filter),'none');
  await input.press('ArrowRight');
  assert.equal(await deviation(page), 1);
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('liuli-dsh-settings')).miniWindowBlur);
  const rail = await popup.locator('.liuli-mini-blur .mini-fishing-slider__rail').boundingBox();
  const y = rail.y + rail.height/2;
  await popup.mouse.move(rail.x, y);
  await popup.mouse.down();
  await popup.mouse.move(rail.x+rail.width, y, {steps:8});
  assert.equal(await deviation(page), 24);
  assert.equal(await saved(), 1, 'drag is a local preview until released');
  assert.equal(await input.getAttribute('aria-valuetext'), '24 px');
  assert(await popup.locator('.liuli-mini-blur output').evaluate(n => {
    const r = n.getBoundingClientRect(), panel = n.closest('section').getBoundingClientRect();
    return r.width > 0 && r.right < panel.right && r.left > panel.left;
  }), 'the maximum readout stays inside the panel');
  await popup.mouse.move(rail.x+rail.width/2, y, {steps:4});
  await popup.mouse.up();
  assert.equal(await saved(), 12);
  assert.equal(await deviation(page), 12);
  assert.equal(await popup.locator('.liuli-mini-blur .mini-fishing-slider__mark--active').count(), 3);
  assert.equal(await popup.locator('.liuli-mini-blur .mini-fishing-slider__thumb').evaluate(n=>n.style.left), '50%');
  await sw.click();
  await sw.click();
  assert.equal(await saved(), 12);
  assert.equal(await deviation(page), 12);
  await popup.evaluate(() => {
    const n = document.querySelector('section');
    n.replaceWith(n.cloneNode(true));
  });
  await input.waitFor();
  assert.equal(await input.inputValue(), '12');
  assert.equal(await popup.locator('.liuli-mini-wall').count(), 1);
  await checkOrder();
  await popup.close();
  const again = await openPanel(page);
  assert.equal(await again.getByRole('slider', {name:'壁纸模糊度'}).inputValue(), '12');
  assert(await again.getByRole('switch').isChecked());
  await again.locator('.liuli-mini-blur input').evaluate(n => {
    n.value = '4';
    n.dispatchEvent(new Event('input', { bubbles:true }));
  });
  assert.equal(await deviation(page),4);
  await again.close();
  await page.waitForFunction(() =>
    document.querySelector('#liuli-wallpaper-tuning-defs feGaussianBlur')?.getAttribute('stdDeviation') === '12');
  assert.deepEqual(await page.evaluate(() => {
    const cfg = window.__liuliSettingsCache;
    return [cfg.blur, cfg.miniWindowBlur, JSON.parse(localStorage.getItem('liuli-dsh-wallpaper')).blur ?? null];
  }), [10, 12, null]);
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
    await context.route('**/*', r => {
      const url = r.request().url();
      if (!url.startsWith('https://liuli.test/')) return r.abort();
      const body = url.includes('settings.html') ? settings : url.includes('chat.html')
        ? '<!doctype html><body q-theme="dark"><div id="app"></div></body>' : mini;
      return r.fulfill({contentType:'text/html', body});
    });
    const boot = async (page, fromPool = false) => {
      await page.evaluate('(()=>{window.originalOpen=window.open;const bootstrap=' + JSON.stringify(bootstrap) + ';\n' +
        source + (fromPool ? '\nhistory.replaceState(null,"","#/mini-fishing");' : '') + '\n})()');
      await page.evaluate(() => window.SnowLoraLiuli.ready);
    };
    const [page, panel, popup] = await Promise.all([context.newPage(),context.newPage(),context.newPage()]);
    await page.setViewportSize({ width:350, height:510 });
    await page.goto('https://liuli.test/index.html#/mini-fishing');
    assert.equal((await cardMetrics(page)).cards[0].gap,-2);
    await page.evaluate(w => {
      localStorage.setItem('liuli-dsh-settings', JSON.stringify({colorSource:'custom',customColor:'#ca4573',chatStyle:'tim',
        dimDark:0,dimLight:0,blur:10,opacity:0.3}));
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
    const empty = await page.locator('.mini-fishing-shell__body').evaluate(n => {
      const html = n.innerHTML;
      n.innerHTML = '<div class="mini-fishing-conversation"><div class="mini-fishing-composer">' +
        '<div class="mini-fishing-composer__editor" contenteditable="true"></div><div class="mini-fishing-composer__footer">' +
        '<div class="mini-fishing-composer__func-bar">' + '<button></button>'.repeat(4) +
        '</div><div class="mini-fishing-composer__send mini-fishing-composer__send--disabled"><span>发送</span></div></div></div></div>';
      return html;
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
    assert.deepEqual(disabled.slice(0,3),['none','0.3','rgba(0, 0, 0, 0)']);
    assert(disabled[4]);
    await send.evaluate(n => n.classList.remove('mini-fishing-composer__send--disabled'));
    const active = await state();
    assert(active[0] !== 'none' && active[4] && active[2] === disabled[2] && active[1] === '1');
    const accent = await popupPalette(page, popup);
    await panel.setViewportSize({width:900,height:780});
    await panel.goto('https://liuli.test/settings.html#/setting/settings/common');
    await boot(panel);
    const chat = await context.newPage();
    await chat.goto('https://liuli.test/chat.html#/chat');
    await boot(chat);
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
    await checkForeground(page, empty);
    await checkPanel(page, panel, toggle);
    assert.equal(await deviation(chat),0, 'mini changes leave the chat wallpaper sharp');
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
    assert.equal((await state())[2],active[2]);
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
    assert.equal(await deviation(page),12, 'chat tuning must not replace mini blur');
    await chat.waitForFunction(() => document.querySelector('#liuli-wallpaper-tuning-defs feGaussianBlur')?.getAttribute('stdDeviation') === '2');
    await page.setViewportSize({width:480,height:460});
    await page.waitForFunction(old => getComputedStyle(document.querySelector('.mini-fishing-shell'),'::before').backgroundSize !== old, crop.size);
    await replace(null);
    await page.waitForFunction(() => !document.body.dataset.liuliMiniWallpaper);
    assert(!(await layer()).image && !(await layer()).saved);
    await replace({...first,fit:'stretch'});
    await page.waitForFunction(() => document.body.dataset.liuliMiniWallpaper === '1');
    assert((await layer()).size.endsWith('100% 100%'));
    // QQ can promote a pool document with replaceState while injection is
    // still pending. No hashchange or host route event reaches the renderer.
    await page.goto('https://liuli.test/pool.html#/loading');
    await boot(page, true);
    assert((await layer()).image,'setting restored after reload');
    assert.equal(await deviation(page),12);
    await page.evaluate(() => delete document.body.dataset.liuliMiniShell);
    await page.waitForFunction(() => document.body.dataset.liuliMiniShell === '1');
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
      assert.equal(await page.evaluate(() => window.open !== window.originalOpen), expected, route);
    }
    const reused = await openPanel(page);
    assert.equal(await reused.getByRole('slider', {name:'壁纸模糊度'}).inputValue(), '12');
    await reused.close();
    await toggle(false);
    assert(!(await layer()).image && !(await layer()).saved);
    assert.equal(await page.locator('.mini-fishing-empty__title').evaluate(n => getComputedStyle(n).backdropFilter),
      'none', 'turning off the wallpaper should restore the original empty state');
    assert.deepEqual(errors,[]);
    console.log('PASS mini native controls, opacity popup, drag, keyboard, blur pixels, palette, settings sync, alpha, crop, poster and route reuse');
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode=1; });
