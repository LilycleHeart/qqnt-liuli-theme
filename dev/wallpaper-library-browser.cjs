'use strict';
// Production renderer with real files, video playback and IndexedDB.
// Only the Wallpaper Engine host and remote image server are fixtures.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');
const loadResources = require('../resources.cjs');
const { webm } = require('./video-policy-browser.cjs');
const root = path.resolve(__dirname, '..');
const token = '[library-test]';
const project = 'a'.repeat(64), other = 'b'.repeat(64);
const wall = 'liuli-dsh-wallpaper', rotation = 'liuli-wallpaper-rotation';

async function verify(browser) {
  const { assets, source } = await loadResources(root);
  const boot = '(() => {const bootstrap = ' + JSON.stringify({ token, assets, wallpaper: '', info: { host: 'native', versions: {} } }) +
    ';\n' + source + '\n})();';
  const context = await browser.newContext({ viewport: { width: 924, height: 920 } });
  context.setDefaultTimeout(6500);
  const errors = [], requests = [];
  const url = 'https://liuli.test/renderer/index.html';
  await context.route('**/*', route => {
    if (!route.request().url().startsWith(url)) {
      errors.push('unexpected request ' + route.request().url().slice(0, 40));
      return route.abort();
    }
    return route.fulfill({ contentType: 'text/html',
      body: '<!DOCTYPE html><style>*{box-sizing:border-box}body{margin:0}html,body,#app,.setting-layout,.setting-main,' +
        '.setting-main__content,.q-scroll-view{height:100%}</style><body q-platform="win32" q-theme="light"><div id="app"></div></body>' });
  });
  let data;
  const answer = args => {
    requests.push(args);
    const key = args.projectKey || other;
    if (args.action === 'list') return { items: [project, other].map((key, i) => ({
      key, kind: 'image', type: 'image', title: i ? '海风' : '青川', size: data.forest.length, hasPreview: true
    })), playlists: [], monitorCount: 2 };
    if (args.action === 'thumbnail') return { dataUrl: 'data:image/jpeg;base64,' + data.forest };
    if (args.action === 'open') return { ticket: key, projectKey: key, selected: key,
      size: Buffer.from(data.forest, 'base64').length, type: 'image', mime: 'image/jpeg',
      count: 2, title: key === project ? '青川' : '海风', source: 'config', monitorCount: 2 };
    if (args.action === 'read') return { done: true, base64: data.forest };
    if (args.action === 'close' || args.action === 'cancel') return { closed: true };
    throw Error('unexpected media action ' + args.action);
  };
  async function open(route) {
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', async message => {
      if (!message.text().startsWith(token)) return;
      try {
        const req = JSON.parse(message.text().slice(token.length));
        if (!['wallpaperEngine', 'remoteWallpaper'].includes(req.method)) return;
        const value = req.method === 'wallpaperEngine' ? answer(req.argument) : { type: 'image/png', base64: data.blue };
        await page.evaluate(([id, reply]) => window.LiuliHost.reply(id, reply, null), [req.id, value]);
      } catch (e) { if (!page.isClosed()) errors.push(e.message); }
    });
    await page.goto(url + route);
    await page.evaluate(boot);
    await page.evaluate(() => window.SnowLoraLiuli.ready);
    if (route.startsWith('#/setting')) {
      await page.evaluate(async () => {
        document.querySelector('#app').innerHTML = '<main class="setting-layout"><section class="setting-main">' +
          '<div class="setting-main__content"><div class="q-scroll-view scroll-view--show-scrollbar"></div></div></section></main>';
        await window.__liuliRenderSettings(document.querySelector('.setting-main__content .q-scroll-view'));
      });
      await page.getByRole('tab', { name: '壁纸', exact: true }).click();
      await page.locator('.liuli-library > summary').click();
    }
    return page;
  }
  const main = await open('#/main/message');
  data = await main.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 320; canvas.height = 200;
    const ctx = canvas.getContext('2d');
    function paint(color, type = 'image/png') {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      return canvas.toDataURL(type).split(',')[1];
    }
    return { lake: paint('#447d92'), blue: paint('#5273df'), forest: paint('#237456', 'image/jpeg') };
  });
  const openSettings = () => open('#/setting/settings/common');
  let page = await openSettings();
  const lib = () => page.locator('.liuli-library');
  const button = (root, name) => root.getByRole('button', { name, exact: true });
  const tile = title => button(lib(), '预览 ' + title);
  const tab = name => lib().locator('button[data-shelf=' + name + ']').click();
  const modal = () => lib().getByRole('dialog');
  const pressModal = name => button(modal(), name).click();
  const checkLayout = async stage => {
    for (const width of [320, 390, 560, 690, 924]) {
      await page.setViewportSize({ width, height: 920 });
      const clipped = await lib().evaluate(async root => {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const selectors = [
          '.liuli-shelf-nav', '.liuli-shelf-tabs', '.liuli-shelf-tools', '.liuli-shelf-grid', '.liuli-shelf-sub',
          '.liuli-shelf-pages', '.liuli-shelf-dialog', '.liuli-shelf-btn', '.liuli-rotation', '.liuli-rotation-head',
          '.liuli-rotation-selectors', '.liuli-play-item', '.liuli-wall-timing'
        ];
        return [root, ...root.querySelectorAll(selectors.join(','))]
          .filter(node => node.clientWidth && node.scrollWidth > node.clientWidth + 1)
          .map(node => node.className);
      });
      assert.deepEqual(clipped, [], stage + ' at ' + width);
    }
  };
  const at = key => page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
  const getLists = () => page.evaluate(() => LiuliWallpaperLists.read());
  const preview = async name => {
    await tile(name).click();
    await modal().getByRole('heading', { name: '壁纸预览' }).waitFor();
    await modal().locator('.liuli-shelf-preview :is(img, video)').waitFor();
  };
  const applied = async key => {
    await page.waitForFunction(([wall, key, rotation]) => {
      const state = JSON.parse(localStorage.getItem(wall));
      return state?.mediaKey === key && JSON.parse(localStorage.getItem(rotation))?.status !== 'busy';
    }, [wall, key, rotation]);
    await main.waitForFunction(([wall, key]) => {
      const state = JSON.parse(localStorage.getItem(wall));
      return state?.mediaKey === key && document.querySelector('#liuli-wallpaper-style').textContent.includes(state.src);
    }, [wall, key]);
  };
  const file = (name, source, mimeType = 'image/png') => ({ name, mimeType, buffer: Buffer.from(source, 'base64') });
  assert.equal(await lib().locator('input[type=file][webkitdirectory]').count(),1);
  await lib().getByLabel('批量导入本地壁纸').setInputFiles([
    file('湖面.png', data.lake), file('蓝天.png', data.blue), file('浪花.webm', webm, 'video/webm'), file('重复.png', data.lake)
  ]);
  await lib().locator('.liuli-shelf-message').filter({ hasText: '已跳过 1 项重复壁纸' }).waitFor();
  assert.equal(await lib().locator('.liuli-media-item').count(), 3);
  assert.equal(requests.length, 0, 'a local import must not enumerate Steam');
  await checkLayout('local library');
  const ids = await page.evaluate(async () => Object.fromEntries((await LiuliWallpaperStore.list()).map(x => [x.title, 'local:' + x.id])));
  await preview('湖面');
  await checkLayout('preview dialog');
  assert.equal(await at(wall), null, 'previewing does not apply');
  await pressModal('收藏');
  await pressModal('设为壁纸');
  await applied(ids['湖面']);
  assert.deepEqual((await getLists()).favorites, [ids['湖面']]);
  await tab('favorites');
  await tile('湖面').waitFor();
  console.log('PASS batch import, duplicate detection, real thumbnails, preview, favorite and main-window wallpaper');

  await preview('湖面');
  await pressModal('加入列表');
  await pressModal('新建播放列表');
  await modal().getByRole('textbox').fill('混合轮换');
  await pressModal('保存');
  await tile('湖面').waitFor();
  const list = (await getLists()).lists[0];
  assert.deepEqual(list.items, [ids['湖面']]);
  await tab('engine');
  await preview('青川');
  await pressModal('加入列表');
  await modal().getByRole('button', { name: /混合轮换/ }).click();
  await tab('sets');
  await tile('青川').waitFor();
  assert.deepEqual((await getLists()).lists[0].items, [ids['湖面'], 'we:' + project]);
  await checkLayout('mixed playlist');
  await tile('青川').press('Alt+ArrowLeft');
  assert.deepEqual((await getLists()).lists[0].items, ['we:' + project, ids['湖面']]);
  await button(lib(), '播放此列表').click();
  await applied('we:' + project);
  assert.equal(requests.filter(q => q.action === 'open').at(-1).projectKey, project);
  assert.equal((await at(rotation)).source, list.id);
  await button(lib(), '下一张').click();
  await applied(ids['湖面']);
  await button(lib(), '上一张').click();
  await applied('we:' + project);
  assert.equal((await at(wall)).name, '青川');
  console.log('PASS custom list creation, reordering, previous/next and explicit Wallpaper Engine project selection');

  const auto = () => lib().getByRole('checkbox', { name: '定时轮换自定义列表' });
  await auto().check();
  await applied(ids['湖面']);
  assert.equal((await at(rotation)).auto, true);
  await page.locator('.liuli-we .liuli-btn--primary').click();
  await applied('we:' + other);
  assert.equal((await at(rotation)).auto, false);
  await auto().check();
  await applied('we:' + project);
  const remote = page.locator('.liuli-remote-wp');
  await remote.locator('summary').click();
  await remote.getByRole('textbox').fill('https://fixture.test/local.png');
  await remote.getByRole('checkbox').check();
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.name === '网络壁纸', wall);
  assert.equal((await at(rotation)).auto, false);
  await auto().check();
  await applied(ids['湖面']);
  assert.equal(await remote.getByRole('checkbox').isChecked(), false);
  await auto().uncheck();
  console.log('PASS mutual exclusion of custom, network and Wallpaper Engine rotations');

  await page.close();
  page = await openSettings();
  await tile('浪花').waitFor();
  assert.equal(await lib().locator('.liuli-media-item').count(), 3);
  assert.deepEqual((await getLists()).lists[0].items, ['we:' + project, ids['湖面']]);
  assert.deepEqual((await getLists()).favorites, [ids['湖面']]);
  assert.equal((await at(rotation)).auto, false);
  await preview('湖面');
  await pressModal('移除副本');
  await pressModal('移除副本');
  await tile('湖面').waitFor({ state: 'detached' });
  assert.deepEqual((await getLists()).lists[0].items, ['we:' + project]);
  assert.deepEqual((await getLists()).favorites, []);
  await applied(ids['湖面']);
  await preview('浪花');
  const previewVideo=modal().locator('.liuli-shelf-preview video');
  await previewVideo.waitFor();
  assert(await previewVideo.evaluate(v=>v.controls && v.muted && v.loop));
  await pressModal('设为壁纸');
  await applied(ids['浪花']);
  const video = main.locator('#liuli-video-wallpaper');
  await video.waitFor({ state: 'attached' });
  await main.waitForFunction(() => document.querySelector('#liuli-video-wallpaper')?.readyState >= 2);
  const current = await at(wall);
  await preview('浪花');
  await pressModal('移除副本');
  await pressModal('移除副本');
  await tile('浪花').waitFor({ state: 'detached' });
  await applied(ids['浪花']);
  assert.equal((await at(wall)).videoId, current.videoId);
  assert.equal(await main.evaluate(async id => !!await LiuliVideoWallpaper.readBlob(id), current.videoId), true);
  assert.equal(await video.count(), 1);
  await main.close();
  const reopened = await open('#/main/message');
  await reopened.waitForFunction(() => document.querySelector('#liuli-video-wallpaper')?.readyState >= 2);
  assert.equal(await reopened.locator('#liuli-video-wallpaper').count(), 1);
  assert.deepEqual(errors, []);
  await context.close();
  console.log('PASS reopened settings, current image/video independence and reference cleanup');
}
(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.argv[3] || undefined });
  try { await verify(browser); } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
