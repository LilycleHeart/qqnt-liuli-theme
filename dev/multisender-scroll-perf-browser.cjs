'use strict';
// node dev/multisender-scroll-perf-browser.cjs [playwright module] [Chromium exe] [baseline directory] [rounds]
// For A/B, save renderer/{index,avatar-compact}.js to a temporary baseline directory before editing.
// Without a baseline the script runs the Chromium regression and prints the current measurements.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');
const root = path.resolve(__dirname, '..');
const baseline = process.argv[4];
const rounds = Number(process.argv[5] || 7);
assert(Number.isInteger(rounds) && rounds > 0);
const read = (file, dir = root) => fs.readFileSync(path.join(dir, file), 'utf8');
const nativeCss = read('dev/fixtures/qq-native-message-layout.css');
const current = read('renderer/index.js');
const inventory = current.slice(current.indexOf('  const FILES = ['), current.indexOf('  const STYLE_ID'));
const themeCss = [...inventory.matchAll(/'([^']+\.css)'/g)].map(([, name]) => 'assets/' + name)
  .filter(file => fs.existsSync(path.join(root, file))).map(file => read(file)).join('\n');

const fixture = `<!doctype html><style>
body{margin:0;font:14px Arial,sans-serif;--avatar_size_2:32px;--font_size_1:12px;--font_size_2:14px;
--line_height_1:16px;--line_height_2:20px;--ll-on-glass:#ddd;--ll-on-glass-2:#998877;--ll-chat-bg:#222;--ll-chat-fg:#ddd;
--ll-acrylic:50,44,29;--ll-shadow-rgb:0,0,0;--ll-success:#40e287;--ll-danger:#fd584b;--ll-brand:#afe;--ll-brand-rgb:170,255,238}
.chat-msg-area{width:720px}#ml-root{height:270px;overflow:auto}.avatar-span img{display:block;width:32px;height:32px}
*,*::before,*::after{animation:none!important;transition:none!important}
</style><style>${nativeCss}</style><style id="theme"></style>
<body data-liuli-chat-style="tg" data-liuli-avatar-position="bottom">
<div id="app"><div class="chat-msg-area"><div id="ml-root"><div class="ml-list"></div></div></div></div>`;

function instrument() {
  let bucket;
  let metrics = {};
  const add = (key, value = 1) => { metrics[key] = (metrics[key] || 0) + value; };
  const timed = (key, callback) => (...args) => {
    const start = performance.now();
    try { return callback(...args); } finally { add(key, performance.now() - start); }
  };
  const moved = new WeakMap();
  const insert = Node.prototype.insertBefore;
  Node.prototype.insertBefore = function (node, sibling) {
    if (node.classList?.contains('user-name')) {
      moved.set(node, [node.parentNode, this]);
      add('senderMoves');
    }
    return insert.call(this, node, sibling);
  };
  const senderEcho = record => {
    if (record.type !== 'childList' || record.addedNodes.length + record.removedNodes.length !== 1) return false;
    const added = record.addedNodes.length;
    const node = added ? record.addedNodes[0] : record.removedNodes[0];
    return moved.get(node)?.[added ? 1 : 0] === record.target;
  };
  for (const type of ['MutationObserver', 'ResizeObserver', 'IntersectionObserver']) {
    const Native = window[type];
    window[type] = class extends Native {
      constructor(callback, ...options) {
        const owner = bucket || (type === 'IntersectionObserver' ? 'avatar' : null);
        if (owner) {
          const run = timed(owner + type + 'Ms', callback);
          super((records, observer) => {
            if (type === 'MutationObserver') {
              const echoes = records.filter(senderEcho).length;
              add(owner + 'EchoRecords', echoes);
              if (echoes === records.length) add(owner + 'EchoOnlyCallbacks');
            }
            run(records, observer);
          }, ...options);
        } else {
          super(callback, ...options);
        }
      }
    };
  }
  const raf = window.requestAnimationFrame;
  window.requestAnimationFrame = callback => raf(callback.name === 'flush' ? timed('pageFrameMs', callback) : callback);
  window.bench = {
    add, timed,
    owner(value) { bucket = value; },
    reset() { metrics = {}; },
    metrics() { return { ...metrics }; }
  };
}

async function loadRuntime(page, dir) {
  const source = read('renderer/index.js', dir);
  const cut = (start, end) => {
    const a = source.indexOf(start), b = source.indexOf(end, a + start.length);
    assert(a >= 0 && b > a, start);
    return source.slice(a, b);
  };
  const avatar = read('renderer/avatar-compact.js', dir);
  const startLoad = avatar.indexOf('  function onLoad(e) {'), endLoad = avatar.indexOf('\n  }', startLoad);
  const load = avatar.slice(startLoad, endLoad);
  assert(load.includes('dirty.add(row);'));
  const measuredAvatar = (avatar.slice(0, startLoad) +
    load.replace('  function onLoad(e) {', "  const onLoad = bench.timed('avatarLoadMs', function (e) {")
      .replace('    dirty.add(row);', `    bench.add('allImageLoadsDirty');
    if (e.target.closest('.avatar-span')) bench.add('avatarLoadDirty');
    dirty.add(row);`) +
    '\n  });' + avatar.slice(endLoad + '\n  }'.length));
  await page.addScriptTag({ content: `(${instrument})(); bench.owner('avatar');` });
  await page.addScriptTag({ content: measuredAvatar });
  await page.addScriptTag({ content: `(() => {
    const motion = { reduced: true, play() {} };
    const llModeCfg = { chatStyle: 'tg', bubbleMaxWidth: 100 };
    const llMsgSeen = { chat: 'fixture', max: 100n };
    const LL_MD_KEY = 'md';
    const llChatKey = () => 'fixture';
    let refreshInputGeometry;
    const noop = () => {};
    const ensureHoverEntries = noop, llWatchContactList = noop, llApplyPinGroups = noop;
    const mountSettingsEntry = noop, llLayoutPass = noop, keepWindowControlsVisible = noop, mountInputBar = noop;
    const markQuoteRoots = noop, llMarkdownPass = noop, llAtPass = noop;
    const llGroupRecentPass = noop, llGroupMembersPass = noop, llMembersArrived = noop;
    window.LiuliQQ = { messageRecord: element => {
      const row = element.closest('.ml-item');
      return { chatType: 2, peerUid: 'fixture', senderUid: row.dataset.sender, msgId: row.id, msgTime: Number(row.id.slice(1)) };
    }};
    ${cut('  const GLASS = [', '  async function loadText(')}
    ${cut('  const STABLE_BODY_ATTRS = [', '  let rawThemeCss = ')}
    ${cut('  function syncBubbleWidth(', '  function applySettings(')}
    ${cut('  function isImageOnlyContent(', '  function llNorm(')}
    ${cut('  const messageTranscriptVisibility', '  var llMsgSeen = ')}
    ${cut('  function llMsgId(el) {', '  let llEnterPeer = ')}
    ${cut('  function installPageObserver() {', '  function installRevealTracker() {')}
    document.getElementById('theme').textContent = compileActiveThemeCss(${JSON.stringify(themeCss)});
    bench.owner('page');
    installPageObserver();
    bench.owner(null);
    bench.colorStats = () => llColorRepair.stats;
  })();` });
}

async function scrollFixture({ multi, checkVisual }) {
  const list = document.querySelector('.ml-list');
  const scroller = document.querySelector('#ml-root');
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
  const idle = async () => { await new Promise(resolve => setTimeout(resolve, 220)); await frame(); };
  const gif = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  const make = (i, row, forceName = false) => {
    const sender = multi ? i : 0;
    const skin = i % 13 === 2;
    row.className = 'ml-item';
    row.id = 'm' + i;
    row.dataset.sender = sender;
    const badgeClass = ['q-tag q-tag--blue group-member-label', 'q-tag q-tag--orange', 'user-label', 'q-tag q-tag--purple'][i % 4];
    const name = multi || i === 0 || forceName ? `<div class="user-name">
      <div class="${badgeClass}"><img class="badge-img" width="10" height="10" alt=""><span class="level">LV 6</span><span class="title">Admin</span></div>
      <span class="text-ellipsis" style="color:rgb(21,209,115)!important">Sender ${sender}</span><span class="send-time">18:57</span></div>` : '';
    row.innerHTML = `<div class="message"><div class="message-native"><div class="message-container message-container--mix-or-markdown">
      <span class="avatar-span" aria-label="Sender ${sender}"><span class="message-container__avatar avatar"><img width="32" height="32" alt=""></span></span>${name}
      <div class="message-content__wrapper"><div class="msg-content-container container--others ${skin ? 'container--personalization' : ''}">${skin ? '<div class="personalization-bubble"></div>' : ''}<div class="message-content"><span class="text-element">Message ${i}</span></div></div></div></div></div></div>`;
    return row;
  };
  const imageLoads = (rows, wave) => Promise.all(rows.flatMap((row, index) => [...row.querySelectorAll('img')]
    .filter(img => multi || img.classList.contains('badge-img') || index === rows.length - 1).map((img, i) =>
    new Promise((resolve, reject) => {
      img.addEventListener('load', () => {
        bench.add(img.classList.contains('badge-img') ? 'badgeLoads' : 'avatarLoads');
        resolve();
      }, { once: true });
      img.addEventListener('error', reject, { once: true });
      img.src = gif + '#' + wave + '-' + row.id + '-' + i;
    }))));
  const rect = el => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return [x, y, width, height];
  };
  const cssEffect = el => {
    const { backdropFilter, filter, boxShadow } = getComputedStyle(el);
    return [backdropFilter, filter, boxShadow];
  };
  const snapshot = (row, compute = false) => {
    const host = row.querySelector('.message-container'), name = row.querySelector('.user-name');
    const bubble = row.querySelector('.msg-content-container'), badge = name?.querySelector('.q-tag, .group-member-label, .user-label');
    const nick = name?.querySelector('.text-ellipsis'), time = name?.querySelector('.send-time');
    return {
      id: row.id, group: host.dataset.liuliG, named: bubble.hasAttribute('data-liuli-named'),
      inside: name?.parentElement === bubble, outside: name?.parentElement === host,
      nickText: nick?.textContent, skin: name?.hasAttribute('data-liuli-skin-name'),
      badge: name?.hasAttribute('data-liuli-name-badge'), time: name?.hasAttribute('data-liuli-name-time'),
      track: host.hasAttribute('data-ll-compact-host'),
      ...(compute && {
        nickColor: nick && getComputedStyle(nick).color, inlineColor: nick?.style.color,
        layout: [bubble, name, badge, nick, time].filter(Boolean).map(rect),
        effects: [bubble, row.querySelector('.message-container__avatar'), row.querySelector('.avatar-span img'),
          badge, badge?.querySelector('.level'), badge?.querySelector('.title'), badge?.querySelector('img')].map(el => el && cssEffect(el))
      })
    };
  };
  const slots = [];
  await frame(); await frame();
  bench.reset();
  const before = { ...__liuliAvatarCompactTrack.stats };
  const snapshots = [];
  let scrollColorReads = 0;
  for (let wave = 0; wave < 6; wave++) {
    const colorReadsBefore = bench.colorStats().reads, start = performance.now();
    scroller.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 70 }));
    const incoming = [];
    for (let i = wave * 10; i < (wave + 1) * 10; i++) {
      const slot = i % 15;
      const reused = slots[slot];
      const row = make(i, reused || document.createElement('div'));
      if (reused) {
        // Recycle a still-connected row, including multiple native records on
        // the same row, before moving its slot to the end of the virtual list.
        row.querySelector('.text-element').firstChild.appendData(' updated');
      }
      slots[slot] = row;
      list.append(row);
      incoming.push(row);
    }
    scroller.scrollTop = wave % 2 ? 85 : 25;
    await frame(); await frame();
    await imageLoads(incoming, wave);
    await frame(); await frame();
    if (performance.now() - start < 180) scrollColorReads += bench.colorStats().reads - colorReadsBefore;
    // Compare every wave after the quiet period in the untimed warm-up.
    if (checkVisual) await idle();
    snapshots.push(incoming.map(row => snapshot(row, checkVisual)));
  }
  const metrics = bench.metrics();
  const stats = Object.fromEntries(Object.entries(__liuliAvatarCompactTrack.stats)
    .map(([key, value]) => [key, value - (before[key] || 0)]));
  await idle();
  const visual = [...list.children].map(row => snapshot(row, true));
  // Reuse the same group tail as a single row and check that both compact
  // ownership and the old inline height are removed from the detached host.
  const peerRows = [...list.children];
  const tail = peerRows.at(-1);
  if (multi) {
    peerRows.at(-2).dataset.sender = tail.dataset.sender;
    peerRows.at(-2).querySelector('.text-element').firstChild.appendData(' pair');
  }
  await frame(); await frame(); await frame();
  const oldHost = tail.querySelector('.message-container');
  const hadTrack = oldHost.hasAttribute('data-ll-compact-host');
  const oldAvatar = oldHost.querySelector('.avatar-span');
  const row = make(60, tail, true);
  row.dataset.sender = 'new sender';
  await frame(); await frame(); await frame();
  const cleaned = !oldHost.hasAttribute('data-ll-compact-host') &&
    !oldAvatar.style.getPropertyValue('--ll-compact-track-height') && !snapshot(row).track && snapshot(row).group === 'single';
  return { metrics, stats, snapshots, visual, hadTrack, cleaned, scrollColorReads };
}

async function verifyNativeEdit(page) {
  return page.evaluate(async () => {
    // This callback runs inside the theme's insertBefore, before its mutation
    // records are delivered. Keep its sibling text/attribute records intact.
    customElements.define('fixture-native-edit', class extends HTMLElement {
      connectedCallback() {
        const bubble = this.closest('.msg-content-container');
        if (!bubble || this.done) return;
        this.done = true;
        bubble.classList.add('container--personalization');
        const text = bubble.querySelector('.text-element');
        text.firstChild.data = 'Edited during sender move';
        text.style.setProperty('color', 'rgb(247,76,48)', 'important');
      }
    });
    const list = document.querySelector('.ml-list');
    const row = document.createElement('div');
    row.className = 'ml-item'; row.id = 'm77'; row.dataset.sender = '77';
    row.innerHTML = '<div class="message"><div class="message-container"><div class="user-name"><fixture-native-edit></fixture-native-edit></div><div class="message-content__wrapper"><div class="msg-content-container container--others"><div class="message-content"><span class="text-element">Original</span></div></div></div></div></div>';
    list.append(row);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const name = row.querySelector('.user-name'), text = row.querySelector('.text-element');
    return [name.parentElement.className, name.hasAttribute('data-liuli-skin-name'), text.textContent, text.style.color];
  });
}

function verify(result, multi) {
  assert.equal(result.metrics.avatarLoads, multi ? 60 : 6);
  assert.equal(result.metrics.badgeLoads, multi ? 60 : 1);
  assert.equal(result.metrics.senderMoves, multi ? 55 : 1);
  assert(result.hadTrack && result.cleaned, 'Active track did not clear on recycled tail');
  assert.equal(result.scrollColorReads, 0, 'Unexpected computed color reads during scrolling');
  const rows = result.snapshots.flat();
  assert.equal(rows.length, 60);
  for (const [i, row] of rows.entries()) {
    const hasName = multi || i === 0, skin = hasName && i % 13 === 2;
    assert.equal(row.id, 'm' + i);
    assert.equal(row.group, multi ? 'single' : i === 0 ? 'first' : i % 10 === 9 ? 'last' : 'mid', row.id);
    assert.equal(row.inside, hasName && !skin, row.id);
    assert.equal(row.outside, skin, row.id);
    assert.equal(row.named, row.inside, row.id);
    assert.equal(row.badge, hasName ? row.inside : undefined, row.id);
    assert.equal(row.time, row.badge, row.id);
    assert.equal(row.skin, hasName ? skin : undefined, row.id);
    assert.equal(row.nickText, hasName ? 'Sender ' + (multi ? i : 0) : undefined, row.id);
    if (hasName && row.layout) assert.equal(row.inlineColor, 'var(--ll-success)', row.id);
    if (multi) assert.equal(row.track, false, row.id);
  }
  for (const row of result.visual.filter(row => row.nickText)) {
    if (row.inside) assert.equal(row.layout.length, 5, row.id);
    assert.equal(row.inlineColor, 'var(--ll-success)', row.id);
    assert(row.nickColor, row.id);
  }
}

const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
function summarize(results) {
  const times = results.map(({ metrics }) => Object.entries(metrics)
    .reduce((sum, [key, value]) => key.endsWith('Ms') ? sum + value : sum, 0));
  return {
    batchMs: +median(times).toFixed(3),
    mainObserverMs: +median(results.map(r => r.metrics.pageMutationObserverMs || 0)).toFixed(3),
    echoOnlyCallbacks: median(results.map(r => (r.metrics.pageEchoOnlyCallbacks || 0) + (r.metrics.avatarEchoOnlyCallbacks || 0))),
    echoRecords: median(results.map(r => (r.metrics.pageEchoRecords || 0) + (r.metrics.avatarEchoRecords || 0))),
    senderMoves: median(results.map(r => r.metrics.senderMoves)),
    avatar: Object.fromEntries(['passes', 'requested', 'rowsInspected'].map(key => [key, median(results.map(r => r.stats[key]))])),
    avatarLoadDirty: median(results.map(r => r.metrics.avatarLoadDirty || 0)),
    allImageLoadsDirty: median(results.map(r => r.metrics.allImageLoadsDirty || 0))
  };
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.argv[3] || undefined });
  try {
    const results = {};
    for (const [scenario, multi] of [['singleSender', false], ['multipleSenders', true]]) {
      const before = [], after = [];
      for (let round = 0; round <= rounds; round++) {
        const versions = baseline ? [[baseline, before], [root, after]] : [[root, after]];
        if (round % 2) versions.reverse();
        for (const [dir, samples] of versions) {
          const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
          const errors = [];
          page.on('pageerror', error => errors.push(error.message));
          await page.setContent(fixture);
          await loadRuntime(page, dir);
          const result = await page.evaluate(scrollFixture, { multi, checkVisual: !round });
          verify(result, multi);
          if (dir === root) {
            assert.equal(result.metrics.pageEchoRecords || 0, 0, 'Sender moves reached the main observer callback');
            assert.equal(result.metrics.avatarEchoRecords || 0, 0, 'Sender moves reached the avatar observer callback');
            assert.equal(result.metrics.allImageLoadsDirty || 0, 0, 'Fixed-size images invalidated compact tracks');
            if (multi) {
              assert.equal(result.stats.requested, 0, 'Single rows requested compact geometry');
              assert.equal(result.stats.rowsInspected, 0, 'Single rows entered compact measurement');
              if (!round) assert.deepEqual(await verifyNativeEdit(page),
                ['message-container', true, 'Edited during sender move', 'var(--ll-danger)']);
            }
          }
          assert.deepEqual(errors, []);
          samples.push(result);
          await page.close();
        }
        if (baseline) {
          assert.deepEqual(after.at(-1).snapshots, before.at(-1).snapshots, scenario + ' DOM markers');
          assert.deepEqual(after.at(-1).visual, before.at(-1).visual, scenario + ' colors, bounds and CSS effects');
        }
      }
      results[scenario] = { ...(baseline && { before: summarize(before.slice(1)) }), after: summarize(after.slice(1)) };
      if (multi) {
        const visual = after[0].snapshots.flat();
        const effects = [0, 1, 2, 3, 4, 5, 6].map(index => {
          const values = visual.map(row => row.effects[index]).filter(Boolean);
          return {
            sampled: values.length, backdropFilter: values.filter(e => e[0] !== 'none').length,
            filter: values.filter(e => e[1] !== 'none').length, boxShadow: values.filter(e => e[2] !== 'none').length
          };
        });
        results[scenario].effects = Object.fromEntries(['bubble', 'avatar', 'avatarImage', 'badge', 'level', 'title', 'badgeImage']
          .map((label, i) => [label, effects[i]]));
      }
    }
    console.log(JSON.stringify({ rounds, messagesPerRun: 60, results }, null, 2));
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
