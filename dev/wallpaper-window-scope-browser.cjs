'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const source = read('renderer/index.js');
const slice = (start, end) => {
  const from = source.indexOf(start), to = source.indexOf(end, from);
  assert(from >= 0 && to > from, start);
  return source.slice(from, to);
};
const css = [...slice('  const FILES = [', '  const STYLE_ID').matchAll(/'([^']+\.css)'/g)]
  .map(([, file]) => 'assets/' + file).filter(file => fs.existsSync(path.join(root, file))).map(read).join('\n');
const runtime = `(() => {
  const WALLPAPER_STYLE_ID = 'liuli-wallpaper-style';
  const getImageRatio = () => 1;
  let llWpLast;
  ${slice('  function isMiniFishingWindow(', '  function installRouteScope(')}
  ${slice('  const STABLE_BODY_ATTRS = [', '  let rawThemeCss = ')}
  ${slice('  function normalizeAreaToRatio(', '  let llWpLast = ')}
  ${slice('  function llDecodeImage(', '  async function readImageFile(')}
  window.render = (attrs, state) => {
    for (const attr of [...document.body.attributes]) document.body.removeAttribute(attr.name);
    for (const [name, value] of Object.entries(attrs)) document.body.setAttribute(name, value);
    document.querySelector('#theme').textContent = compileActiveThemeCss(${JSON.stringify(css)});
    renderWallpaper(state);
    return ['#theme', '#liuli-wallpaper-style'].map(selector => document.querySelector(selector).textContent);
  };
})();`;
const fixture = `<!doctype html><style id="theme"></style><style>
  html,body{margin:0!important;background:transparent!important}
  #app{position:relative;width:280px;height:110px;background:transparent!important;--ll-wallpaper-dim:0}
  .paint{margin-left:64px;width:210px;font:bold 22px/36px sans-serif;color:#ed13af}
  .paint-main{position:relative;z-index:1}
  .sample-avatar{position:absolute;z-index:2;top:20px;left:10px;width:34px;height:34px;background:#09e371}
  *,*::before,*::after{animation:none!important;transition:none!important}
</style><div id="app"><div class="sample-avatar"></div><div id="msg" class="paint"><div>Fixture title</div><div>Fixture body</div></div></div>`;
const pattern = (left, right) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="280" height="110"><path fill="${left}" d="M0 0h140v110H0z"/><path fill="${right}" d="M140 0h140v110H140z"/></svg>`);
const src = pattern('#198cc4', '#2549db');
const alternate = pattern('#e8b031', '#107c48');
const output = process.argv[4];
// ffmpeg -f lavfi -i color=0x07d2e2:s=32x32:r=8:d=0.5 -c:v libvpx -an fixture.webm
const clip = `GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAJJEU2bdLpNu4tT
q4QVSalmU6yBoU27i1OrhBZUrmtTrIHYTbuMU6uEElTDZ1OsggElTbuMU6uEHFO7a1OsggIz7AEA
AAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA
AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsirXsYMPQkBNgI1MYXZm
NjIuMTIuMTAxV0GNTGF2ZjYyLjEyLjEwMUSJiEB/QAAAAAAAFlSua8iuAQAAAAAAAD/XgQFzxYgn
f3X+cU9r9JyBACK1nIN1bmSIgQCGhVZfVlA4g4EBI+ODhAdzWUDgkLCBILqBIJqBAlWwhFW5gQES
VMNn/HNzoGPAgGfImkWjh0VOQ09ERVJEh41MYXZmNjIuMTIuMTAxc3PWY8CLY8WIJ391/nFPa/Rn
yKFFo4dFTkNPREVSRIeUTGF2YzYyLjI4LjEwMSBsaWJ2cHhnyKFFo4hEVVJBVElPTkSHkzAwOjAw
OjAwLjUwMDAwMDAwMAAfQ7Z1QIfngQCjvYEAAIAQAwCdASogACAAAEcIhYWIhYSIAgICdaoD+AP6
AghZDL0A/vKIf/4kB9WOv/iQv/63Vqs5ZD/1rMCjlYEAfQCxAQAFEKwAGAAYWC/0AAhwAKOVgQD6
ALEBAAUQrAAYABhYL/QACHAAo5WBAXcAsQEABRCsABgAGFgv9AAIcAAcU7trkbuPs4EAt4r3gQHx
ggGm8IED`.replace(/\s/g, '');

async function installVideo(page) {
  // An intercepted local origin enables the production IndexedDB video store.
  await page.route('http://localhost/liuli-wallpaper-fixture', route => route.fulfill({ contentType: 'text/html', body: fixture }));
  await page.goto('http://localhost/liuli-wallpaper-fixture');
  await page.addScriptTag({ content: runtime });
  await page.addScriptTag({ content: read('renderer/video-wallpaper.js') });
  return page.evaluate(async clip => {
    const bytes = Uint8Array.from(atob(clip), char => char.charCodeAt(0));
    const { id } = await window.LiuliVideoWallpaper.importFile(new Blob([bytes], { type: 'video/webm' }));
    return id;
  }, clip);
}

(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.argv[3] ? { executablePath: process.argv[3] } : {}) });
  try {
    const [main, popup, decoder] = await Promise.all(Array.from({ length: 3 }, () => browser.newPage({ viewport: { width: 300, height: 130 } })));
    await Promise.all([main.setContent(fixture), popup.setContent(fixture)]);
    await main.addScriptTag({ content: runtime });
    const pixels = async (page, label) => {
      const png = await page.screenshot({ omitBackground: true });
      if (output) {
        fs.mkdirSync(output, { recursive: true });
        fs.writeFileSync(path.join(output, label + '.png'), png);
      }
      return decoder.evaluate(async data => {
        const image = new Image();
        image.src = 'data:image/png;base64,' + data;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width; canvas.height = image.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(image, 0, 0);
        const ink = y => {
          const bytes = ctx.getImageData(64, y, 210, 36).data;
          let count = 0;
          for (let i = 0; i < bytes.length; i += 4)
            if (bytes[i] > 200 && bytes[i + 1] < 60 && bytes[i + 2] > 130 && bytes[i + 3] === 255) count++;
          return count;
        };
        const at = (x, y) => [...ctx.getImageData(x, y, 1, 1).data];
        return { title: ink(0), body: ink(36), avatar: at(20, 25), wallpaper: at(225, 95), left: at(45, 95), outside: at(290, 120) };
      }, png.toString('base64'));
    };
    const rendered = (attrs, state = { src }) => main.evaluate(([attrs, state]) => window.render(attrs, state), [attrs, state]);
    const z = page => page.locator('#app').evaluate(el => getComputedStyle(el, '::before').zIndex);
    const content = page => page.locator('#app').evaluate(el => [getComputedStyle(el, '::before').content, getComputedStyle(el, '::after').content]);
    const visible = (sample, label) => {
      assert(sample.title > 100 && sample.body > 100, `${label}: title/body ink pixels ${sample.title}/${sample.body}`);
      assert.deepEqual(sample.avatar, [9, 227, 113, 255], label + ' avatar');
    };

    const copyStyles = styles => popup.locator('#theme').evaluate((el, styles) => {
      el.textContent = styles[0];
      document.getElementById('copied-wallpaper')?.remove();
      const layer = document.createElement('style');
      layer.id = 'copied-wallpaper'; layer.textContent = styles[1];
      el.after(layer);
    }, styles);
    const setHost = color => popup.evaluate(color => {
      document.documentElement.style.setProperty('background', color, 'important');
    }, color);
    await main.locator('#msg').evaluate(el => el.classList.add('paint-main'));
    for (const dark of [false, true]) {
      const mainAttrs = { 'data-liuli-scope': 'main', ...(dark ? { 'data-liuli-dark': '1', class: 'q-theme-tokens-dark' } : {}) };
      const styles = await rendered(mainAttrs, { src, ...(dark ? { kind: 'video', videoId: 'synthetic-poster' } : {}) });
      const mainPaint = await pixels(main, dark ? 'main-video-poster' : 'main-static');
      visible(mainPaint, 'main');
      assert.deepEqual(mainPaint.wallpaper, [37, 73, 219, 255]);
      assert.equal(await z(main), '0');
      // Model copied CSS only. This does not assert how QQ transfers styles.
      assert.equal(popup.url(), 'about:blank');
      for (const host of ['transparent', 'white']) {
        await setHost(host);
        for (const [name, image, left, right] of [
          ['first', src, [25, 140, 196, 255], [37, 73, 219, 255]],
          ['repeat', alternate, [232, 176, 49, 255], [16, 124, 72, 255]]
        ]) {
          await copyStyles(name === 'first' ? styles : await rendered(mainAttrs, { src: image }));
          const label = `notice-${dark ? 'dark' : 'light'}-${host}-${name}`;
          const notice = await pixels(popup, label);
          visible(notice, label);
          assert.deepEqual(notice.left, left, label + ' left wallpaper pattern');
          assert.deepEqual(notice.wallpaper, right, label + ' right wallpaper pattern');
          assert.deepEqual(notice.outside, host === 'white' ? [255,255,255,255] : [0,0,0,0], label + ' host');
        }
        // The same blank document can be reused with different content or no wallpaper.
        await popup.locator('#msg').evaluate(node => node.id = 'unrelated');
        assert.deepEqual((await pixels(popup, 'unrelated-' + host)).wallpaper, host === 'white' ? [255,255,255,255] : [0,0,0,0]);
        await popup.locator('#unrelated').evaluate(node => node.id = 'msg');
        await copyStyles(await rendered(mainAttrs, null));
        const fallback = await pixels(popup, 'notice-cleared-' + host);
        visible(fallback, 'no wallpaper');
        assert.deepEqual(fallback.wallpaper, host === 'white' ? [255,255,255,255] : [0,0,0,0]);
      }
    }
    await setHost('transparent');
    await copyStyles(await rendered({ 'data-liuli-scope': 'aux', 'data-hash': '#/chat' }));
    const copiedAux = await pixels(popup, 'notice-from-aux');
    visible(copiedAux, 'notice from auxiliary CSS');
    assert.deepEqual(copiedAux.wallpaper, [37, 73, 219, 255]);
    // Preserve the wallpaper scrim even when the copied notification has no
    // theme marker of its own. Both halves should be darkened, not flattened.
    await popup.locator('#app').evaluate(el => {
      el.style.setProperty('--ll-wallpaper-dim', '0.5');
      el.style.setProperty('--ll-veil-rgb', '0,0,0');
    });
    const dimmed = await pixels(popup, 'notice-scrim');
    visible(dimmed, 'dimmed notification');
    for (const [actual, original] of [[dimmed.left, copiedAux.left], [dimmed.wallpaper, copiedAux.wallpaper]]) {
      assert(actual.slice(0, 3).every((value, i) => Math.abs(value - original[i] / 2) <= 1), 'Wallpaper scrim lost');
      assert.equal(actual[3], 255);
    }
    await popup.locator('#app').evaluate(el => el.style.cssText = '');
    for (const hash of ['#/av', '#/mini-fishing', '#/toast-msg', '#/tray-notification']) {
      await popup.locator('body').evaluate((el, hash) => el.dataset.hash = hash, hash);
      assert.equal((await pixels(popup, 'excluded-' + hash.slice(2))).wallpaper[3], 0, hash);
    }
    await popup.locator('body').evaluate(el => delete el.dataset.hash);
    await main.locator('#msg').evaluate(el => el.classList.remove('paint-main'));
    for (const [scope, hash] of [['aux', '#/chat'], ['setting', '#/setting']]) {
      await rendered({ 'data-liuli-scope': scope, 'data-hash': hash });
      assert.equal(await z(main), '-2', scope);
      visible(await pixels(main, scope), scope);
    }
    for (const [hash, additional] of [['#/toast-msg', {}], ['#/tray-notification', {}],
      ['#/mini-fishing', { 'window-name': 'MiniFishingWindow' }], ['#/av', { 'data-liuli-av': '1' }]]) {
      await rendered({ 'data-liuli-scope': 'aux', 'data-hash': hash, ...additional });
      assert.deepEqual(await content(main), ['none', 'none'], hash);
    }
    await rendered({ 'data-liuli-scope': 'main' }, null);
    assert.equal((await pixels(main, 'main-cleared')).wallpaper[3], 0);
    await main.locator('#msg').evaluate(el => el.classList.add('paint-main'));
    await rendered({ 'data-liuli-scope': 'main' });
    const reused = await pixels(main, 'main-reused');
    visible(reused, 'reused main');
    assert.deepEqual(reused.wallpaper, [37, 73, 219, 255]);
    const videoId = await installVideo(main);
    await main.locator('#msg').evaluate(el => el.classList.add('paint-main'));
    const video = { kind: 'video', videoId, src };
    await rendered({ 'data-liuli-scope': 'main' }, video);
    await main.locator('body[data-liuli-video-wallpaper]').waitFor({ state: 'attached' });
    const videoPaint = await pixels(main, 'main-playing-video');
    visible(videoPaint, 'main playing video');
    const [red, green, blue, alpha] = videoPaint.wallpaper;
    assert(red < 100 && green > 160 && blue > 180 && alpha === 255,
      `Expected a cyan video frame after the theme scrim, got ${videoPaint.wallpaper}`);
    await main.locator('#msg').evaluate(el => el.classList.remove('paint-main'));
    await rendered({ 'data-liuli-scope': 'aux', 'data-hash': '#/chat' }, video);
    assert.equal(await main.locator('#liuli-video-layer').count(), 0);
    assert.deepEqual((await pixels(main, 'aux-video-poster')).wallpaper, [37, 73, 219, 255]);
    await rendered({ 'data-liuli-scope': 'aux', 'data-hash': '#/mini-fishing' }, video);
    assert.equal(await main.locator('#liuli-video-layer').count(), 0);
    assert.equal((await pixels(main, 'mini-video-transparent')).wallpaper[3], 0);
    console.log('PASS notification title, body and avatar paint; static/video playback and poster, main/aux/settings/transparent and reused window');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
