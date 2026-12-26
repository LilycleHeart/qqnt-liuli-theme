'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');
const output = path.resolve(process.argv[4] || path.join(__dirname, '../../output/playwright/notice-quality'));
const expectedWidths = [648, 832, 1056, 1280];
const source = fs.readFileSync(path.join(__dirname, '../renderer/index.js'), 'utf8');
function slice(start, end) {
  const from = source.indexOf(start), to = source.indexOf(end, from);
  assert(from >= 0 && to > from, start);
  return source.slice(from, to);
}
const theme = [...slice('  const FILES = [', '  const STYLE_ID').matchAll(/'([^']+\.css)'/g)]
  .map(([, file]) => path.join(__dirname, '../assets', file)).filter(file => fs.existsSync(file))
  .map(file => fs.readFileSync(file, 'utf8')).join('\n');
const runtime = `(() => {
  const WALLPAPER_STYLE_ID = 'liuli-wallpaper-style';
  const ratios = new Map();
  const getImageRatio = src => ratios.get(src);
  const auditWallpaper = () => {};
  const llErrText = String;
  ${slice('  function isMiniFishingWindow(', '  function chromaticSourceFromCanvas(')}
  ${slice('  const STABLE_BODY_ATTRS = [', '  let rawThemeCss = ')}
  ${slice('  function normalizeAreaToRatio(', '  const LL_WP_DATAURL_BUDGET = ')}
  ${slice('  const LL_WP_DATAURL_BUDGET = ', '  let llWpRefresh = ')}
  installRouteScope();
  window.fixture = { readImageFile, renderWallpaper, downsampleNoticeBitmap, ratios, style: ensureWallpaperStyle, job: () => noticeWallpapers,
    theme: compileActiveThemeCss(${JSON.stringify(theme)}) };
})();`;

async function createBitmap(page, width, height) {
  return page.evaluate(async ({ width, height }) => {
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d');
    const gradient = ctx.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, '#dae7f8'); gradient.addColorStop(1, '#766a8d');
    ctx.fillStyle = gradient; ctx.fillRect(0, 0, width, height);
    // Rasterized at source resolution, including detail below the target Nyquist limit.
    ctx.strokeStyle = '#242330';
    for (let i = 0; i < 120; i++) {
      ctx.lineWidth = 1 + i % 7;
      ctx.beginPath(); ctx.moveTo(i * 19, 0);
      ctx.bezierCurveTo(i * 19 - 190, height * .3, i * 19 + 160, height * .75, i * 19 - 120, height);
      ctx.stroke();
    }
    ctx.fillStyle = '#f6f6f6'; ctx.fillRect(width * .55, 0, width * .2, height);
    ctx.fillStyle = '#202020';
    for (let x = Math.round(width * .55); x < width * .75; x += 7) ctx.fillRect(x, 0, 3, height);
    ctx.strokeStyle = '#1c1c1c';
    ctx.lineWidth = 12;
    ctx.beginPath(); ctx.moveTo(0, height * .38); ctx.lineTo(width, height * .63); ctx.stroke();
    ctx.lineWidth = 3;
    for (let i = 0; i < 8; i++) {
      ctx.beginPath(); ctx.moveTo(width * .77, height * .2 + i * 23);
      ctx.lineTo(width, height * .85 + i * 23); ctx.stroke();
    }
    const raw = canvas.toDataURL('image/png');
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    const imported = await fixture.readImageFile(blob, 2560);
    fixture.ratios.set(raw, width / height);
    fixture.ratios.set(imported.dataUrl, imported.ratio);
    return { raw, imported };
  }, { width, height });
}

// Exact area average of the decoded bitmap, mapping output pixels to source
// intervals. Independent of browser CSS and canvas resize filters.
async function reference(page, src, width, height, dim) {
  return page.evaluate(async ({ src, width, height, dim }) => {
    const image = new Image(); image.src = src; await image.decode();
    const cvs = document.createElement('canvas');
    cvs.width = image.width; cvs.height = image.height;
    const ctx = cvs.getContext('2d'); ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, cvs.width, cvs.height).data;
    const scale = Math.max(width / cvs.width, height / cvs.height);
    const offsetX = (cvs.width - width / scale) / 2, offsetY = (cvs.height - height / scale) / 2;
    const out = document.createElement('canvas'); out.width = width; out.height = height;
    const target = out.getContext('2d'), data = target.createImageData(width, height);
    for (let y = 0; y < height; y++) {
      const y0 = offsetY + y / scale, y1 = offsetY + (y + 1) / scale;
      for (let x = 0; x < width; x++) {
        const x0 = offsetX + x / scale, x1 = offsetX + (x + 1) / scale;
        const sum = [0, 0, 0];
        for (let sy = Math.floor(y0); sy < Math.min(cvs.height, Math.ceil(y1)); sy++) {
          const wy = Math.min(y1, sy + 1) - Math.max(y0, sy);
          for (let sx = Math.floor(x0); sx < Math.min(cvs.width, Math.ceil(x1)); sx++) {
            const weight = wy * (Math.min(x1, sx + 1) - Math.max(x0, sx));
            const i = (sy * cvs.width + sx) * 4;
            for (let c = 0; c < 3; c++) sum[c] += pixels[i + c] * weight;
          }
        }
        const i = (y * width + x) * 4;
        for (let c = 0; c < 3; c++) data.data[i + c] = sum[c] * scale * scale * (1 - dim);
        data.data[i + 3] = 255;
      }
    }
    target.putImageData(data, 0, 0);
    return out.toDataURL('image/png');
  }, { src, width, height, dim });
}

async function metrics(page, target, ref, width, height) {
  return page.evaluate(async ({ target, ref, width, height }) => {
    async function pixels(src) {
      const img = new Image(); img.src = src; await img.decode();
      const canvas = document.createElement('canvas'); canvas.width = img.width; canvas.height = img.height;
      if (img.width !== width || img.height !== height) throw Error('Unexpected physical pixels');
      const ctx = canvas.getContext('2d'); ctx.drawImage(img, 0, 0);
      return ctx.getImageData(0, 0, width, height).data;
    }
    const [a, b] = await Promise.all([pixels(target), pixels(ref)]);
    let error = 0, count = 0, edge = 0, refEdge = 0;
    const luma = (p, i) => .2126 * p[i] + .7152 * p[i + 1] + .0722 * p[i + 2];
    // Interior only; exclude any card boundary or decoration.
    for (let y = 3; y < height - 3; y++) for (let x = 3; x < width - 3; x++) {
      const i = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) { error += (a[i + c] - b[i + c]) ** 2; count++; }
      const dx = luma(b, i + 4) - luma(b, i), dy = luma(b, i + width * 4) - luma(b, i);
      if (Math.hypot(dx, dy) > 18) {
        refEdge += Math.hypot(dx, dy);
        edge += Math.hypot(luma(a, i + 4) - luma(a, i), luma(a, i + width * 4) - luma(a, i));
      }
    }
    return { rmse: Math.sqrt(error / count), edgeRatio: edge / refEdge };
  }, { target, ref, width, height });
}

const png = data => Buffer.from(data.split(',')[1], 'base64');
const url = buffer => 'data:image/png;base64,' + buffer.toString('base64');
// Repainting the very same texture on Windows can round a few colour channels
// by one code value at fractional device scales. Decode the PNGs before
// deciding they differ. A changed alpha, a >1-level error or a widespread
// one-level tint is still a failure. The independent quality gate is unchanged.
async function samePaint(page, a, b) {
  if (a.equals(b)) return true;
  return page.evaluate(async sources => {
    const [x, y] = await Promise.all(sources.map(async src => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      return ctx.getImageData(0, 0, image.width, image.height);
    }));
    if (x.width !== y.width || x.height !== y.height) return false;
    let changed = 0;
    for (let i = 0; i < x.data.length; i += 4) {
      if (x.data[i + 3] !== y.data[i + 3]) return false;
      const diff = Math.max(Math.abs(x.data[i] - y.data[i]), Math.abs(x.data[i + 1] - y.data[i + 1]),
        Math.abs(x.data[i + 2] - y.data[i + 2]));
      if (diff > 1) return false;
      if (diff) changed++;
    }
    return changed <= x.width * x.height * .005;
  }, [url(a), url(b)]);
}
const fixture = (w, h) => `<!doctype html><style id="theme"></style><style>html,body{margin:0!important;background:transparent!important}#app{width:${w}px!important;height:${h}px!important;background:transparent!important;--ll-veil-rgb:0,0,0;--ll-wallpaper-dim:.12}</style><div id="app"><div id="msg"></div></div>`;

async function comparison(page, images, width, height) {
  return page.evaluate(async ({ images, width, height }) => {
    const cvs = document.createElement('canvas');
    cvs.width = 3 * width; cvs.height = height;
    const ctx = cvs.getContext('2d');
    const zoom = document.createElement('canvas');
    const cropW = Math.floor(width / 3), cropH = Math.floor(height / 2);
    zoom.width = 3 * cropW * 3; zoom.height = cropH * 3;
    const z = zoom.getContext('2d'); z.imageSmoothingEnabled = false;
    for (const [i, src] of images.entries()) {
      const img = new Image(); img.src = src; await img.decode();
      ctx.drawImage(img, width * i, 0);
      z.drawImage(img, Math.floor(width * .45), Math.floor(height / 4), cropW, cropH, i * cropW * 3, 0, cropW * 3, cropH * 3);
    }
    return [cvs.toDataURL(), zoom.toDataURL()];
  }, { images, width, height });
}

async function exerciseLifecycle(browser, results, failures) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><body><div id="app"></div>' }));
    await page.goto('http://fixture.test/#/main');
    await page.addScriptTag({ content: runtime });
    const { raw, imported } = await createBitmap(page, 2560, 1152);
    const edges = await page.evaluate(async () => {
      const pixels = new ImageData(9, 7);
      for (let i = 0; i < pixels.data.length; i += 4) pixels.data.set([255, 0, 0, 128], i);
      const canvas = await fixture.downsampleNoticeBitmap(pixels, 4, 3);
      const result = canvas.getContext('2d').getImageData(0, 0, 4, 3).data;
      canvas.width = canvas.height = 0;
      return [...result];
    });
    assert.deepEqual(edges, Array(12).fill([255, 0, 0, 128]).flat(), 'Clipped filter edges changed opacity');
    const scopes = await page.evaluate(src => {
      const result = [];
      for (const hash of ['#/chat', '#/setting', '#/blank', '#/main']) {
        location.hash = hash;
        window.dispatchEvent(new Event('liuli-route'));
        if (hash !== '#/main') fixture.renderWallpaper({ src });
        result.push([fixture.style().textContent.includes(src), !!fixture.job()]);
      }
      fixture.renderWallpaper(null);
      return result;
    }, imported.dataUrl);
    assert.deepEqual(scopes.slice(0, 2), [[true, false], [true, false]], 'Chat and settings keep the original image');
    assert.deepEqual(scopes[2], [false, false], 'A blank pool window must neither paint nor prepare a wallpaper');
    assert.deepEqual(scopes[3], [true, true], 'Returning to main must restore the image and prepare previews');
    for (const mode of ['hide only', 'queued resize', 'latest source', 'hidden clear', 'hidden excluded route',
      'hide while reading', 'webp null', 'webp throws', 'both fail', 'no toBlob']) {
      try {
        const outcome = await page.evaluate(async ({ mode, src, alternate, expectedWidths }) => {
          const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
          const event = name => window.dispatchEvent(new Event(name));
          const render = value => fixture.renderWallpaper(value && { src: value });
          const route = hash => { location.hash = hash; event('liuli-route'); };
          event('pageshow');
          render(null);
          route('#/main');
          const proto = HTMLCanvasElement.prototype;
          const { toBlob, toDataURL } = proto;
          const read = FileReader.prototype.readAsDataURL;
          const create = document.createElement;
          const canvas = [], blobs = [], sync = [], tasks = [];
          const perf = new PerformanceObserver(list => tasks.push(...list.getEntries().map(entry => entry.duration)));
          perf.observe({ type: 'longtask' });
          document.createElement = function (tag, ...args) {
            const node = create.call(document, tag, ...args);
            if (tag === 'canvas') canvas.push(node);
            return node;
          };
          const codec = ['webp null', 'webp throws', 'both fail', 'no toBlob'].includes(mode);
          let hidden = false, aborted = 0;
          const hide = () => {
            if (hidden) return;
            hidden = true;
            if (mode !== 'hide only') event('resize');
            event('pagehide');
          };
          FileReader.prototype.readAsDataURL = function (blob) {
            this.addEventListener('abort', () => aborted++);
            read.call(this, blob);
            if (mode === 'hide while reading') hide();
          };
          proto.toBlob = mode === 'no toBlob' ? undefined : function (callback, mime, quality) {
            blobs.push([mime, this.width, quality]);
            if (mode === 'webp throws' && mime === 'image/webp') throw new Error('WebP encoder failed');
            if (mode === 'both fail' || mode === 'webp null' && mime === 'image/webp') return setTimeout(() => callback(null), 0);
            toBlob.call(this, callback, mime, quality);
            if (!codec && mode !== 'hide while reading') hide();
          };
          proto.toDataURL = function (mime, quality) {
            const started = performance.now();
            const value = toDataURL.call(this, mime, quality);
            sync.push({ mime, width: this.width, duration: performance.now() - started });
            return value;
          };
          const css = () => fixture.style().textContent;
          const alive = () => canvas.filter(node => node.width || node.height).length;
          const snapshot = () => ({ length: css().length, original: css().includes(src), latest: css().includes(alternate),
            widths: fixture.job()?.images.map(image => image.width) || [],
            formats: fixture.job()?.images.map(image => image.url.split(';')[0]) || [],
            active: !!fixture.job(), encodes: blobs.length + sync.length, alive: alive() });
          const until = async predicate => {
            const deadline = performance.now() + 4000;
            while (!predicate() && performance.now() < deadline) await wait(20);
          };
          try {
            render(src);
            const first = snapshot(), job = fixture.job();
            let afterHide, whileHidden, resumed, again, latestJob, hiddenSnapshots;
            if (codec) {
              await until(() => fixture.job()?.images.length === expectedWidths.length || mode === 'both fail' && blobs.length === expectedWidths.length * 2);
              await wait(80);
            } else {
              await until(() => hidden);
              afterHide = snapshot();
              hiddenSnapshots = [];
              if (['latest source', 'hidden clear', 'hidden excluded route'].includes(mode)) {
                event('pagehide');
                event('resize');
                render(alternate);
                hiddenSnapshots.push(snapshot());
                if (mode === 'hidden clear') render(null);
                if (mode === 'hidden excluded route') route('#/av');
                hiddenSnapshots.push(snapshot());
              }
              await wait(480);
              whileHidden = snapshot();
              event('pageshow');
              latestJob = fixture.job();
              event('pageshow');
              event('resize');
              if (!['hidden clear', 'hidden excluded route'].includes(mode)) {
                await until(() => css().includes('data:image/webp;'));
              }
              await wait(100);
              resumed = snapshot();
              if (mode === 'latest source') {
                event('pagehide');
                event('pagehide');
                event('resize');
                await wait(80);
                const secondHide = snapshot();
                event('pageshow');
                event('pageshow');
                await until(() => fixture.job()?.images.length === expectedWidths.length);
                await wait(80);
                again = { hidden: secondHide, resumed: snapshot() };
              }
            }
            return { mode, first, afterHide, hiddenSnapshots, whileHidden, resumed, again, final: snapshot(),
              resumedSameJob: latestJob && !again ? latestJob === fixture.job() : undefined,
              cancelled: job?.cancelled, hidden, aborted, blobs, sync, longTasks: tasks };
          } finally {
            render(null);
            perf.disconnect();
            proto.toBlob = toBlob;
            proto.toDataURL = toDataURL;
            FileReader.prototype.readAsDataURL = read;
            document.createElement = create;
          }
        }, { mode, src: imported.dataUrl, alternate: raw, expectedWidths });
        results.push(outcome);
        const { first, afterHide, whileHidden, resumed, again, final } = outcome;
        assert(first.original && first.encodes === 0, 'Original wallpaper was not immediate');
        assert.equal(final.alive, 0);
        if (afterHide) {
          assert(outcome.hidden && outcome.cancelled);
          for (const state of [afterHide, ...outcome.hiddenSnapshots, whileHidden]) {
            assert.deepEqual(state, { ...first, active: false, encodes: 1 }, 'Hidden page started work or changed CSS');
          }
          assert.equal(outcome.aborted, mode === 'hide while reading' ? 1 : 0);
          if (mode === 'hidden clear' || mode === 'hidden excluded route') {
            assert.equal(resumed.length, 0);
            assert.equal(resumed.encodes, 1);
            assert.equal(resumed.active, false);
          } else {
            assert.deepEqual(resumed.widths, expectedWidths);
            assert.equal(resumed.encodes, 1 + expectedWidths.length);
            assert.equal(resumed.original, mode !== 'latest source');
            assert.equal(resumed.latest, mode === 'latest source');
            if (again) {
              assert.deepEqual(again.hidden, { ...resumed, active: false, widths: [], formats: [] });
              assert.deepEqual(again.resumed, { ...resumed, encodes: 1 + 2 * expectedWidths.length });
            } else assert.equal(outcome.resumedSameJob, true);
          }
        } else if (mode === 'both fail') {
          assert.deepEqual(final, { ...first, encodes: expectedWidths.length * 2 });
        } else {
          assert.deepEqual(final.widths, expectedWidths);
          assert.deepEqual(final.formats, expectedWidths.map(() => mode === 'no toBlob' ? 'data:image/webp' : 'data:image/png'));
          assert.equal(final.encodes, expectedWidths.length * (mode === 'no toBlob' ? 1 : 2));
        }
      } catch (error) { failures.push({ label: mode, reason: error.message }); }
    }
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
}

(async () => {
  fs.mkdirSync(output, { recursive: true });
  // Windows GPU raster can alternate between two one-level rounding patterns
  // for identical decoded textures, even across consecutive captures. Pin the
  // raster backend for pixel comparisons. Set LIULI_WALL_GPU=1 to replay the
  // platform default without changing the image or performance thresholds.
  const browser = await chromium.launch({
    headless: true,
    ...(process.argv[3] ? { executablePath: process.argv[3] } : {}),
    args: process.platform === 'win32' && process.env.LIULI_WALL_GPU !== '1'
      ? ['--disable-gpu-rasterization'] : []
  });
  const report = [], failures = [], lifecycle = [], perf = [], cancellation = [];
  try {
    if (process.env.LIULI_WALL_LIFECYCLE_ONLY) {
      await exerciseLifecycle(browser, cancellation, failures);
      assert.deepEqual(failures, [], 'Notice wallpaper lifecycle regressions');
      return;
    }
    const main = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const mainErrors = [];
    main.on('pageerror', err => mainErrors.push(err.message));
    await main.route('**/*', route => route.fulfill({ contentType: 'text/html', body:
      '<!doctype html><body><div id="app" style="--ll-veil-rgb:0,0,0;--ll-wallpaper-dim:.12"></div></body>' }));
    await main.goto('http://fixture.test/#/main');
    await main.addScriptTag({ content: runtime });
    const compiled = await main.evaluate(() => fixture.theme);
    // Count actual preview encodes (both synchronous toDataURL and async toBlob),
    // track temporary canvases for resource reclamation, and record main-thread
    // long tasks and RAF frame gaps across full preview preparation.
    await main.evaluate(maxPreviewWidth => {
      window.encodes = 0;
      window.longTasks = [];
      window.frameGaps = [];
      window.createdCanvases = [];
      const create = document.createElement.bind(document);
      document.createElement = function (tag, ...rest) {
        const el = create(tag, ...rest);
        if (String(tag).toLowerCase() === 'canvas') window.createdCanvases.push(el);
        return el;
      };
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) window.longTasks.push({ start: entry.startTime, duration: entry.duration });
      }).observe({ type: 'longtask' });
      let lastFrame = 0;
      const tick = now => {
        if (lastFrame) window.frameGaps.push({ start: lastFrame, gap: now - lastFrame });
        lastFrame = now;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      const isPreviewMime = mime => mime === 'image/png' || mime === 'image/webp';
      const encode = HTMLCanvasElement.prototype.toDataURL;
      HTMLCanvasElement.prototype.toDataURL = function (...args) {
        if (isPreviewMime(args[0]) && this.width > 0 && this.width <= maxPreviewWidth) window.encodes++;
        return encode.apply(this, args);
      };
      const encodeBlob = HTMLCanvasElement.prototype.toBlob;
      if (typeof encodeBlob === 'function') {
        HTMLCanvasElement.prototype.toBlob = function (cb, ...args) {
          if (isPreviewMime(args[0]) && this.width > 0 && this.width <= maxPreviewWidth) window.encodes++;
          return encodeBlob.call(this, cb, ...args);
        };
      }
    }, Math.max(...expectedWidths));
    for (const [sw, sh] of [[2560, 1152], [1920, 1440]]) {
      const { raw, imported } = await createBitmap(main, sw, sh);
      // Wait for bitmap generation work to settle before measuring cold prep.
      await main.waitForTimeout(160);
      const coldRuns = [];
      let initial, ready;
      for (let run = 0; run < 3; run++) {
        await main.evaluate(() => {
          fixture.renderWallpaper(null);
          window.createdCanvases.length = 0;
        });
        await main.waitForTimeout(120);
        initial = await main.evaluate(src => {
          window.encodes = 0;
          const start = performance.now();
          fixture.renderWallpaper({ src, fit: 'cover' });
          const css = fixture.style().textContent;
          return { start, css, length: css.length, initialCssMs: performance.now() - start };
        }, imported.dataUrl);
        await main.waitForFunction(length => fixture.style().textContent.length > length, initial.length, { timeout: 5000 });
        await main.waitForTimeout(60);
        ready = await main.evaluate(({ start, src }) => {
          const css = fixture.style().textContent, encodes = window.encodes;
          const readyMs = performance.now() - start;
          const reuseStart = performance.now();
          for (let i = 0; i < 5; i++) fixture.renderWallpaper({ src, fit: 'cover' });
          const reuseMs = performance.now() - reuseStart;
          const longTasks = window.longTasks.filter(t => t.start >= start - 1).map(t => t.duration);
          const gaps = window.frameGaps.filter(g => g.start >= start - 30).map(g => g.gap);
          const leakedCanvases = window.createdCanvases.filter(c => c.width > 0 || c.height > 0).length;
          return {
            css, encodes, repeatedEncodes: window.encodes - encodes, readyMs, reuseMs,
            sameCss: css === fixture.style().textContent,
            longTasks, maxFrameGapMs: gaps.length ? Math.max(...gaps) : 0, leakedCanvases
          };
        }, { start: initial.start, src: imported.dataUrl });
        assert(ready.sameCss && ready.repeatedEncodes === 0, 'Same-source reuse re-encoded previews');
        assert(ready.encodes >= 2, 'Expected preview encodes during cold prep, got ' + ready.encodes);
        assert.equal(ready.leakedCanvases, 0, 'Temporary preview canvases were not reclaimed');
        assert.equal(ready.css.split(imported.dataUrl).length - 1, 1, 'Full-size bitmap duplicated in CSS');
        coldRuns.push({
          run: run + 1,
          initialCssMs: initial.initialCssMs,
          readyMs: ready.readyMs,
          reuseMs: ready.reuseMs,
          longTasks: ready.longTasks,
          maxFrameGapMs: ready.maxFrameGapMs,
          encodes: ready.encodes,
          repeatedEncodes: ready.repeatedEncodes,
          initialCssLength: initial.length,
          readyCssLength: ready.css.length
        });
        if (ready.longTasks.length) {
          failures.push({ label: `${sw}x${sh}-cold-${run + 1}`, reason: 'Main-thread long task (>=50ms) during preview preparation', longTasks: ready.longTasks, maxFrameGapMs: ready.maxFrameGapMs });
        }
      }
      perf.push({ source: [sw, sh], coldRuns });
      lifecycle.push({ source: [sw, sh], initialCssMs: initial.initialCssMs, readyMs: ready.readyMs,
        initialCssLength: initial.length, readyCssLength: ready.css.length, encodes: ready.encodes, repeatedEncodes: ready.repeatedEncodes });
      const checkOriginal = async (scope, state) => main.evaluate(({ scope, state }) => {
        document.body.dataset.liuliScope = scope;
        fixture.renderWallpaper(state);
        const style = getComputedStyle(document.querySelector('#app'), '::before');
        return { original: style.backgroundImage.includes(state.src), size: style.backgroundSize, position: style.backgroundPosition };
      }, { scope, state });
      for (const scope of ['main', 'aux', 'setting']) {
        const paint = await checkOriginal(scope, { src: imported.dataUrl, fit: 'cover' });
        assert(paint.original && paint.size.split(',').every(size => size.trim() === 'cover'), scope + ' changed original wallpaper: ' + JSON.stringify(paint));
      }
      await main.evaluate(() => { document.body.dataset.liuliScope = 'main'; });
      for (const [w, h, dpr] of [
        [452, 128, 1], [360, 104, 1.25], [300, 86, 1.5], [400, 160, 1.5],
        [364, 100, 1], [364, 100, 1.25], [364, 100, 1.5], [364, 100, 1.75], [364, 100, 2]
      ]) {
        const page = await browser.newPage({ viewport: { width: Math.ceil(w), height: Math.ceil(h) }, deviceScaleFactor: dpr });
        try {
          await page.setContent(fixture(w, h));
          await page.locator('#theme').evaluate((el, css) => el.textContent = css, compiled);
          const copy = css => page.evaluate(css => {
            document.getElementById('copied')?.remove();
            const el = document.createElement('style'); el.id = 'copied'; el.textContent = css; document.head.append(el);
          }, css);
          const capture = async () => page.locator('#app').screenshot({ omitBackground: true });
          const paintStart = performance.now();
          await copy(ready.css);
          const candidate = await capture();
          const copiedPaintMs = performance.now() - paintStart;
          const computed = await page.locator('#app').evaluate(async el => {
            const style = getComputedStyle(el, '::before'), rect = el.getBoundingClientRect();
            const image = new Image();
            image.src = /url\("([^"]+)"\)/.exec(style.backgroundImage)[1];
            await image.decode();
            return { dpr: devicePixelRatio, width: rect.width, height: rect.height, x: rect.x, y: rect.y,
              selectedBitmap: [image.naturalWidth, image.naturalHeight],
              imageRendering: style.imageRendering, size: style.backgroundSize, position: style.backgroundPosition,
              transform: style.transform, appTransform: getComputedStyle(el).transform };
          });
          const physical = { width: candidate.readUInt32BE(16), height: candidate.readUInt32BE(20) };
          const ref = await reference(main, imported.dataUrl, physical.width, physical.height, .12);
          const lossless = await reference(main, raw, physical.width, physical.height, .12);
          // Force the original single-image CSS path using the same geometry and mask.
          const directCss = src => `#app{position:relative;isolation:isolate}#app::before{content:"";position:absolute;inset:0;z-index:-2;background:linear-gradient(rgba(0,0,0,.12),rgba(0,0,0,.12)),url("${src}") center/cover no-repeat;}`;
          await copy(directCss(imported.dataUrl)); const direct = await capture();
          await copy(directCss(raw)); const directRaw = await capture();
          const fallbackStart = performance.now();
          await copy(initial.css);
          const fallback = await capture();
          const fallbackPaintMs = performance.now() - fallbackStart;
          const label = `${sw}x${sh}-${w}x${h}-${dpr}`;
          const preserveMismatch = async (stage, frames) => {
            const save = (name, data) => fs.writeFileSync(path.join(output, `${label}-${stage}-${name}.png`), data, { flag: 'wx' });
            for (const [name, data] of Object.entries(frames)) save(name, data);
            await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
            save('waited', await capture());
          };
          const fallbackMatches = await samePaint(main, fallback, direct);
          if (!fallbackMatches) await preserveMismatch('initial', { fallback, direct });
          assert(fallbackMatches, 'Initial full-size fallback changed notification paint');
          for (const [name, data] of Object.entries({ candidate, direct, directRaw, reference: png(ref), lossless: png(lossless) }))
            fs.writeFileSync(path.join(output, label + '-' + name + '.png'), data);
          const [full, zoom] = await comparison(main, [url(direct), url(candidate), ref], physical.width, physical.height);
          fs.writeFileSync(path.join(output, label + '-comparison.png'), png(full));
          fs.writeFileSync(path.join(output, label + '-detail-3x.png'), png(zoom));
          const measure = data => metrics(main, url(data), ref, physical.width, physical.height);
          const result = { source: [sw, sh], imported: { width: imported.width, height: imported.height, quality: imported.quality }, css: [w, h], dpr, physical, computed, copiedPaintMs, fallbackPaintMs,
            shrink: Math.min(imported.width / physical.width, imported.height / physical.height),
            direct: await measure(direct), directRaw: await metrics(main, url(directRaw), lossless, physical.width, physical.height),
            importError: await metrics(main, ref, lossless, physical.width, physical.height), candidate: await measure(candidate) };
          report.push(result);
          // Relative to the independent area-integrated reference: materially
          // reduce RGB error, while retaining at least 70% of strong edges and
          // avoiding large spurious contrast. The raw/import reference error
          // establishes that JPEG alone is not responsible for this fixture.
          if (!(result.candidate.rmse < result.direct.rmse * .8 && result.candidate.edgeRatio >= .7 && result.candidate.edgeRatio <= 1.15))
            failures.push({ label, reason: 'Expected >20% error reduction and 70–115% reference edge contrast', result });
          assert.equal(computed.imageRendering, 'auto');
          assert.equal(computed.transform, 'none');
          assert.equal(computed.appTransform, 'none');
          // Reusing a CSS-only receiver should not change paint or require JS.
          const repeatStart = performance.now();
          await copy(ready.css);
          const repeat = await capture();
          result.repeatPaintMs = performance.now() - repeatStart;
          console.log(JSON.stringify(result));
          const repeatMatches = await samePaint(main, candidate, repeat);
          if (!repeatMatches) await preserveMismatch('reuse', { candidate, repeat });
          assert(repeatMatches, 'Repeated notification changed pixels');
          for (const state of [{ src: imported.dataUrl, fit: 'contain' }, { src: imported.dataUrl, fit: 'stretch' },
            { src: imported.dataUrl, fit: 'cover', area: { x: .23, y: .13, w: .45, h: .6 } }]) {
            const original = await checkOriginal('main', state);
            const styles = await main.evaluate(() => fixture.style().textContent);
            await copy(styles);
            const actual = await page.locator('#app').evaluate(el => {
              const style = getComputedStyle(el, '::before');
              return { size: style.backgroundSize, position: style.backgroundPosition };
            });
            assert(original.original);
            assert.deepEqual(actual, { size: original.size, position: original.position }, 'Copied CSS changed crop or fit');
          }
        } finally { await page.close(); }
      }
      // Simulate rapid switches, clear, excluded route, pagehide disposal, and
      // encode/decode failure mid-preparation. Stale work must be cancelled and
      // never overwrite the active wallpaper or leak canvases.
      await main.evaluate(({ raw, src }) => {
        window.createdCanvases.length = 0;
        fixture.renderWallpaper({ src: raw });
        // Same-source repeat while preparation is still in flight must reuse job.
        fixture.renderWallpaper({ src: raw });
      }, { raw, src: imported.dataUrl });
      await main.waitForTimeout(15);
      await main.evaluate(src => fixture.renderWallpaper({ src }), imported.dataUrl);
      await main.waitForFunction(length => fixture.style().textContent.length > length, initial.length, { timeout: 5000 });
      await main.waitForTimeout(120);
      assert(await main.evaluate(({ raw, src }) => fixture.style().textContent.includes(src) && !fixture.style().textContent.includes(raw), { raw, src: imported.dataUrl }));
      // Clear mid-preparation
      await main.evaluate(raw => { fixture.renderWallpaper({ src: raw }); }, raw);
      await main.waitForTimeout(15);
      await main.evaluate(() => { fixture.renderWallpaper(null); window.encodesAfterCancel = window.encodes; });
      await main.waitForTimeout(250);
      assert.equal(await main.evaluate(() => fixture.style().textContent), '');
      assert.equal(await main.evaluate(() => window.createdCanvases.filter(c => c.width > 0 || c.height > 0).length), 0, 'Cancelled clear leaked canvases');
      // Route switch to excluded AV window mid-preparation
      await main.evaluate(raw => { fixture.renderWallpaper({ src: raw }); }, raw);
      await main.waitForTimeout(15);
      await main.evaluate(raw => {
        document.body.dataset.liuliAv = '1';
        fixture.renderWallpaper({ src: raw });
      }, raw);
      await main.waitForTimeout(250);
      assert.equal(await main.evaluate(() => fixture.style().textContent), '', 'Excluded route kept or restored wallpaper');
      assert.equal(await main.evaluate(() => window.createdCanvases.filter(c => c.width > 0 || c.height > 0).length), 0, 'Excluded route leaked canvases');
      await main.evaluate(() => { delete document.body.dataset.liuliAv; });
      // Disposal (pagehide) mid-preparation
      await main.evaluate(raw => { fixture.renderWallpaper({ src: raw }); }, raw);
      await main.waitForTimeout(15);
      const afterPagehideLen = await main.evaluate(() => {
        window.dispatchEvent(new Event('pagehide'));
        return fixture.style().textContent.length;
      });
      await main.waitForTimeout(250);
      assert.equal(await main.evaluate(() => fixture.style().textContent.length), afterPagehideLen, 'Disposed preview job wrote CSS after pagehide');
      assert.equal(await main.evaluate(() => window.createdCanvases.filter(c => c.width > 0 || c.height > 0).length), 0, 'pagehide leaked canvases');
      await main.evaluate(() => window.dispatchEvent(new Event('pageshow')));
      // Encode failure (toBlob returning null) must safely keep original CSS
      await main.evaluate(src => {
        const origBlob = HTMLCanvasElement.prototype.toBlob;
        window.__restoreToBlob = () => { HTMLCanvasElement.prototype.toBlob = origBlob; };
        HTMLCanvasElement.prototype.toBlob = function (cb) { setTimeout(() => cb(null), 0); };
        fixture.renderWallpaper(null);
        fixture.renderWallpaper({ src });
      }, imported.dataUrl);
      await main.waitForTimeout(350);
      assert(await main.evaluate(src => {
        window.__restoreToBlob?.();
        return fixture.style().textContent.includes(src);
      }, imported.dataUrl), 'Encode failure lost original wallpaper fallback');
      // Decode failure must safely keep original CSS
      await main.evaluate(() => fixture.renderWallpaper({ src: 'data:image/png;base64,invalid' }));
      await main.waitForTimeout(100);
      assert(await main.evaluate(() => fixture.style().textContent.includes('data:image/png;base64,invalid')));
      await main.evaluate(() => fixture.renderWallpaper(null));
    }
    assert.deepEqual(mainErrors, [], 'Uncaught page errors during wallpaper preview lifecycle');
    await main.close();
    await exerciseLifecycle(browser, cancellation, failures);
    assert.deepEqual(failures, [], 'Notice bitmap quality or main-thread performance regressions');
  } finally { fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify({ report, lifecycle, perf, cancellation, failures }, null, 2)); await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
