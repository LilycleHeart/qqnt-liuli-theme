'use strict';

// One off-screen Wallpaper Engine pop-out per client. The window title is a
// private, single-use location allocated here, never supplied by the renderer.
// Only this named location is closed. No monitor or global playback commands.
const path = require('node:path');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { createInterface } = require('node:readline');

function openPopout({ root, project, manifestHash, width, height }) {
  if (process.platform !== 'win32' || !isKey(manifestHash) || !/^[a-z]:\\[^"\r\n]+\\project\.json$/i.test(project) ||
      ![width,height].every(n => Number.isInteger(n) && n >= 128 && n <= 1920)) throw Error('unsupported');
  const title = 'LiuliWE-' + randomUUID();
  // The launcher holds the stdio pipes. If Node exits abruptly, the actual
  // worker still sees EOF and runs its cleanup. Use only fixed arguments,
  // never interpolate a project path or renderer data into this command.
  const shell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe');
  const command = '""%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -File .\\we-popout.ps1"';
  const child = spawn(shell, ['/d', '/s', '/c', command], {
    cwd: __dirname, windowsVerbatimArguments: true,
    windowsHide: true, stdio: ['pipe','pipe','ignore'],
    env: { ...process.env, LIULI_WE_ROOT:root, LIULI_WE_TITLE:title, LIULI_WE_PROJECT:project,
      LIULI_WE_HASH:manifestHash, LIULI_WE_WIDTH:String(width), LIULI_WE_HEIGHT:String(height) }
  });
  let accept, finish, stopped = false, verified = false;
  const ready = new Promise(resolve => { accept = resolve; });
  const closed = new Promise(resolve => { finish = resolve; });
  const timer = setTimeout(stop, 12000);
  function stop() {
    if (!stopped) {
      stopped = true;
      clearTimeout(timer);
      accept(null);
      child.stdin.end();
    }
    return closed;
  }
  child.stdin.on('error', stop);
  child.on('error', stop);
  child.once('close', () => { stop(); finish(verified); });
  createInterface({ input:child.stdout }).on('line', line => {
    if (line === 'closed') verified = true;
    if (stopped || !/^ready [1-9]\d{0,9}$/.test(line)) return;
    clearTimeout(timer);
    accept(Number(line.slice(6)));
  });
  function keep() {
    return !stopped && child.stdin.writable && child.stdin.write('keep\n');
  }
  return { ready, keep, stop, closed };
}

// Read only the active choice. Do not return wallpaper data URLs over IPC.
const READ_ACTIVE = `(() => {
  if (document.hidden || document.body?.dataset.liuliScope !== 'main' ||
      document.body.dataset.liuliSuspended === '1') return null;
  const cfg = JSON.parse(localStorage.getItem('liuli-dsh-wallpaper'));
  if (cfg?.kind !== 'image' || !cfg.src) return null;
  return { mediaKey:cfg.mediaKey, version:cfg.weVersion, kind:cfg.weKind,
    mode:localStorage.getItem('liuli-dsh-we-render') };
})()`;
const isKey = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const isSession = value => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
const supported = kind => kind === 'web' || kind === 'scene';

function mainWindow(wc, win) {
  try {
    if (!wc || wc.isDestroyed() || !win || win.isDestroyed() || win.webContents !== wc) return false;
    const url = new URL(wc.getURL());
    return url.protocol === 'app:' && url.host === '.' && url.pathname === '/renderer/index.html' &&
      !url.username && !url.password && /^#\/main(?:[/?]|$)/i.test(url.hash) &&
      win.isVisible() && !win.isMinimized();
  } catch { return false; }
}

function createLive({ discover, select, open = openPopout, leaseMs = 15000 }) {
  let current = null, closing = Promise.resolve();

  function end(job) {
    if (current !== job) return;
    current = null;
    clearTimeout(job.timer);
    for (const [target, event, fn] of job.events) target.removeListener(event, fn);
    if (job.player) closing = job.player.stop();
  }
  function renew(job) {
    clearTimeout(job.timer);
    job.timer = setTimeout(() => end(job), leaseMs);
    job.timer.unref?.();
  }

  return async function live(wc, args, win) {
    const { action, id, projectKey, version, mode } = args;
    if (!isSession(id)) return { error:'invalid' };
    if (action === 'live-stop' || action === 'live-keep') {
      if (!current || current.wc !== wc || current.id !== id) return { error:'stale' };
      if (action === 'live-stop') {
        end(current);
        return { closed:true };
      }
      if (!mainWindow(wc, win) || !current.player?.keep()) {
        end(current);
        return { error:'stale' };
      }
      renew(current);
      return { alive:true };
    }
    if (action !== 'live-open' || !isKey(projectKey) || !isKey(version) ||
        !['native', 'auto'].includes(mode) || !mainWindow(wc, win)) return { error:'invalid' };
    if (current) return { error:'busy' };

    const job = current = { wc, id, events:[] };
    const close = () => end(job);
    function listen(target, event, fn = close) {
      job.events.push([target, event, fn]);
      target.on(event, fn);
    }
    function check() {
      if (current !== job || !mainWindow(wc, win)) throw Error('stale');
    }
    async function verify() {
      check();
      const cfg = await wc.executeJavaScript(READ_ACTIVE);
      check();
      if (cfg?.mediaKey !== 'we:' + projectKey || cfg.version !== version ||
          !supported(cfg.kind) || cfg.mode !== mode) throw Error('stale');
      return cfg.kind;
    }

    try {
      renew(job);
      listen(wc, 'destroyed');
      listen(wc, 'render-process-gone');
      listen(wc, 'did-navigate');
      listen(wc, 'did-navigate-in-page', () => { if (!mainWindow(wc, win)) close(); });
      listen(win, 'hide');
      listen(win, 'minimize');
      // Serialize changes, so a previous worker always gets to release its
      // location before the new player opens.
      await closing;
      const kind = await verify();
      const info = await discover({ needCurrent:false, refresh:true });
      check();
      if (!info.running || !info.root) throw Error('offline');
      const item = await select(info, { mode:'library', projectKey, live:true, check });
      if (item?.type !== 'preview' || item.kind !== kind || item.projectKey !== projectKey ||
          item.id !== version || !item.native || !isKey(item.native.manifestHash)) throw Error('stale');
      if (await verify() !== kind) throw Error('stale');
      const quality = mode === 'auto' ? { width:960, height:540, fps:24 } : { width:1280, height:720, fps:30 };
      const player = job.player = open({ root:info.root, ...item.native, ...quality });
      player.closed.then(close, close);
      const handle = await player.ready;
      if (!Number.isSafeInteger(handle) || handle <= 0) throw Error('unavailable');
      if (await verify() !== kind || !player.keep()) throw Error('stale');
      renew(job);
      return { handle, ...quality };
    } catch (error) {
      close();
      return { error:['offline', 'stale'].includes(error?.message) ? error.message : 'unavailable' };
    }
  };
}

module.exports = { createLive, openPopout };
