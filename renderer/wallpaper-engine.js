// Wallpaper Engine is a read-only source. The renderer never handles a native
// path or executable. The main process owns the scoped, short-lived file handle.
(() => {
  'use strict';
  const KEY = 'liuli-dsh-wallpaper-engine';
  const modes = ['current', 'playlist', 'library'];
  const defaults = { mode: 'current', monitor: 0, minutes: 1, auto: false };
  const reasons = {
    'no-current': '没有找到当前壁纸，请先运行 Wallpaper Engine 并选择壁纸',
    'no-playlist': '此显示器没有可用的播放列表，请在小红车中选择列表，或改用本地库',
    'no-library': '没有找到已下载的壁纸，请检查 Steam 创意工坊订阅',
    unsupported: '项目没有可用的图片、视频或预览图',
    format: '无法解码该壁纸',
    size: '壁纸超过大小限制，且没有可用预览图',
    read: '无法读取壁纸文件，请检查是否已下载完成',
    timeout: '读取超时，请重试',
    busy: '另一个窗口正在读取壁纸，请稍后重试',
    storage: '本地存储空间不足或不可用',
    unavailable: '无法连接 Wallpaper Engine，请确认已安装并正在运行'
  };
  const validPeriod = value => Number.isInteger(value) && value >= 1 && value <= 10080;
  const validMonitor = value => Number.isInteger(value) && value >= 0 && value < 32;
  const newId = () => crypto.getRandomValues(new Uint32Array(4)).join('-');
  const host = args => window.LiuliHost.wallpaperEngine(args);
  const resultLabel = { video: '视频', image: '图片', preview: '项目预览图' };
  function read() {
    try {
      const cfg = JSON.parse(localStorage.getItem(KEY));
      if (modes.includes(cfg?.mode) && validMonitor(cfg.monitor) && validPeriod(cfg.minutes) &&
          typeof cfg.auto === 'boolean' && Number.isFinite(cfg.lastAttempt) &&
          typeof cfg.id === 'string' && /^[\w-]{1,64}$/.test(cfg.id)) return cfg;
    } catch (_) {}
    return null;
  }

  async function readMedia(id, meta, valid) {
    const video = meta.type === 'video';
    if (!(video ? /^video\/(?:mp4|webm)$/ : /^image\/(?:png|jpeg|gif|webp)$/).test(meta.mime))
      throw new Error('format');
    if (!meta.ticket || !Number.isSafeInteger(meta.size) || meta.size <= 0 ||
        meta.size > (video ? 100 : 16) * 1024 * 1024) throw new Error('size');
    // Use bounded replies instead of creating a single 100 MB base64 string.
    const parts = [];
    let received = 0;
    while (received < meta.size) {
      if (!valid()) throw new Error('stale');
      const chunk = await host({action:'read', id, ticket:meta.ticket});
      if (!valid()) throw new Error('stale');
      if (chunk?.error) throw new Error(chunk.error);
      if (typeof chunk?.base64 !== 'string' || !chunk.base64.length ||
          chunk.base64.length > 1400000 || parts.length >= 256) throw new Error('read');
      const bytes = Uint8Array.fromBase64 ? Uint8Array.fromBase64(chunk.base64) :
        Uint8Array.from(atob(chunk.base64), c => c.charCodeAt(0));
      received += bytes.length;
      if (!bytes.length || received > meta.size || !!chunk.done !== (received === meta.size))
        throw new Error('read');
      parts.push(bytes);
    }
    return new Blob(parts, {type:meta.mime});
  }

  function create({ beforeChoose, revision, prepare, apply, discard }) {
    let active = null, hidden = false, refreshUI;
    const isUI = () => ['main', 'setting'].includes(document.body?.dataset.liuliScope);
    const close = (id, ticket) => host({action:'close', id, ticket}).catch(() => {});
    function cancel() {
      if (!active) return;
      const id = active;
      active = null;
      close(id);
    }
    const sync = window.LiuliRemoteWallpaper.createClock(KEY, read, cfg => update(cfg, true), (cfg, asleep) => {
      hidden = asleep;
      if (active && (active !== cfg?.id || hidden || !isUI())) cancel();
      refreshUI?.(cfg);
    });
    function save(cfg) {
      try {
        if (cfg) localStorage.setItem(KEY, JSON.stringify(cfg));
        else localStorage.removeItem(KEY);
      } catch (_) { return false; }
      sync();
      return true;
    }
    function pause() {
      cancel();
      const cfg = read();
      if (cfg && !save({ ...cfg, auto:false, id:newId(), status:'', selected:'' }) && !save(null))
        refreshUI?.(cfg, reasons.storage);
    }
    async function update(options, automatic = false) {
      if (hidden || !isUI() || (automatic && (active || options.id !== read()?.id))) return;
      cancel();
      const id = newId();
      const cfg = { ...options, id, lastAttempt:Date.now(), status:'' };
      const rev = revision();
      const previous = cfg.rev === rev && (automatic || cfg.mode !== 'current') ? cfg.selected : '';
      const valid = () => active === id && !hidden && isUI() && read()?.id === id;
      active = id;
      if (!save(cfg)) {
        active = null;
        refreshUI?.(read(), reasons.storage);
        return;
      }
      let media, ticket, committed = false;
      try {
        let meta = await host({ action:'open', id, mode:cfg.mode, monitor:cfg.monitor, previous });
        ticket = meta?.ticket;
        if (!valid()) return;
        if (!meta || meta.error) throw new Error(meta?.error || 'unavailable');
        cfg.source = meta.source;
        cfg.monitorCount = meta.monitorCount;
        cfg.count = meta.count;
        if (meta.unchanged && previous && meta.selected === previous) {
          cfg.status = 'same';
          return;
        }
        const decode = async item => {
          const blob = await readMedia(id, item, valid);
          if (!valid() || rev !== revision()) throw new Error('stale');
          return prepare(blob, item.type);
        };
        try {
          media = await decode(meta);
        } catch (error) {
          if (!valid() || rev !== revision() || !meta.hasPreview || meta.type === 'preview') throw error;
          meta = await host({action:'preview', id, ticket:meta.ticket});
          if (!meta || meta.error) throw new Error(meta?.error || 'format');
          media = await decode(meta);
        }
        if (!valid() || rev !== revision()) return;
        committed = apply(media, meta.type);
        if (!committed) throw new Error('storage');
        cfg.rev = revision();
        cfg.selected = meta.selected;
        cfg.type = meta.type;
        cfg.status = 'ok';
      } catch (error) {
        cfg.status = Object.hasOwn(reasons, error?.message) ? error.message : 'unavailable';
      } finally {
        if (media?.videoId && !committed) discard(media.videoId);
        if (active === id) {
          const current = valid();
          active = null;
          close(id, ticket);
          if (current && !save(cfg)) refreshUI?.(read(), reasons.storage);
        }
      }
    }

    function mount(parent) {
      const block = document.createElement('div');
      block.className = 'liuli-wp-block liuli-we';
      block.innerHTML = '<div class="liuli-wp-title">Wallpaper Engine</div>' +
        '<div class="liuli-wp-actions liuli-we-source">' +
          '<label>来源<select aria-label="小红车壁纸来源">' +
            '<option value="current">当前桌面壁纸</option>' +
            '<option value="playlist">播放列表随机</option>' +
            '<option value="library">本地壁纸库随机</option>' +
          '</select></label>' +
          '<label>显示器<select aria-label="小红车显示器"></select></label>' +
          '<button type="button" class="liuli-btn liuli-btn--ghost">检测小红车</button>' +
        '</div>' +
        '<div class="liuli-wp-actions liuli-we-controls">' +
          '<button type="button" class="liuli-btn liuli-btn--primary">立即同步</button>' +
          '<label><input type="checkbox" aria-label="自动同步小红车壁纸"><span>自动同步</span></label>' +
          '<label>每 <input type="number" aria-label="小红车刷新间隔（分钟）" min="1" max="10080" step="1"> 分钟</label>' +
        '</div>' +
        '<div role="status" class="liuli-we-status" aria-live="polite"></div>' +
        '<div class="liuli-wp-note">只更换 QQ 壁纸，不改变桌面。支持本地图片和 100 MB 以内的 MP4、WebM 视频。场景、网页和不兼容视频使用项目预览图。切换至本地或网络壁纸会暂停同步。</div>';
      parent.appendChild(block);
      const [mode, screen] = block.querySelectorAll('select');
      const [detect, now] = block.querySelectorAll('button');
      const auto = block.querySelector('input[type=checkbox]');
      const minutes = block.querySelector('input[type=number]');
      const status = block.querySelector('[role=status]');
      let detecting = false, detection = 0, screens = 1;
      function displayCount(count, index) {
        if (Number.isInteger(count) && count > 0) screens = Math.min(count, 32);
        const length = Math.max(screens, index + 1);
        if (length !== screen.length) {
          screen.replaceChildren();
          for (let i = 0; i < length; i++) screen.add(new Option('显示器 ' + (i + 1), String(i)));
        }
        screen.value = String(index);
      }
      const sourceLabel = source => source === 'api' ? '官方接口' : source === 'config' ? '本地配置' : '本地项目';
      refreshUI = (cfg, message) => {
        const current = cfg || defaults;
        mode.value = current.mode;
        displayCount(cfg?.monitorCount, current.monitor);
        screen.parentElement.hidden = current.mode === 'library';
        auto.checked = current.auto;
        if (document.activeElement !== minutes) minutes.value = current.minutes;
        detect.disabled = detecting || !!active;
        mode.disabled = screen.disabled = minutes.disabled = now.disabled = !!active;
        const follow = current.mode === 'current';
        now.textContent = active ? '正在读取…' : follow ? '立即同步' : '随机换一张';
        auto.nextElementSibling.textContent = follow ? '自动同步' : '定时随机';
        const details = [];
        if (message) details.push(message);
        else if (active) details.push('正在读取 Wallpaper Engine…');
        else if (Object.hasOwn(reasons, current.status)) details.push(reasons[current.status] + '，已保留原壁纸');
        else if (current.status === 'ok' || current.status === 'same') {
          details.push((current.status === 'same' ? '壁纸未变化' : '已应用') + ' · ' + resultLabel[current.type]);
          if (current.mode === 'current') details.push(sourceLabel(current.source));
          else if (current.count) details.push(current.count + ' 项可选');
        } else details.push('可先检测显示器和播放列表');
        if (current.auto && !active) details.push('每 ' + current.minutes + ' 分钟刷新');
        status.textContent = details.join(' · ');
      };
      function submit(run) {
        const interval = minutes.valueAsNumber;
        if (!validPeriod(interval)) {
          status.textContent = '请输入 1 到 10080 之间的整数分钟';
          auto.checked = !!read()?.auto;
          minutes.focus();
          return;
        }
        const cfg = { ...read(), mode:mode.value, monitor:Number(screen.value), minutes:interval,
          auto:auto.checked, id:newId(), status:'', lastAttempt:Date.now() };
        if (run) {
          beforeChoose();
          update(cfg);
        } else if (!save(cfg)) refreshUI(read(), reasons.storage);
      }
      function selectSource() {
        detection++;
        detecting = false;
        submit(auto.checked);
      }
      mode.addEventListener('change', selectSource);
      screen.addEventListener('change', selectSource);
      minutes.addEventListener('change', () => submit(false));
      now.addEventListener('click', () => submit(true));
      auto.addEventListener('change', () => auto.checked ? submit(true) : pause());
      detect.addEventListener('click', async () => {
        const sequence = ++detection;
        detecting = true;
        detect.disabled = true;
        status.textContent = '正在检测…';
        let message = reasons.unavailable;
        try {
          const info = await host({action:'detect', monitor:Number(screen.value)});
          if (sequence !== detection) return;
          if (info && !info.error) {
            displayCount(info.monitorCount, Number(screen.value));
            message = (info.running ? '小红车运行中' : '未检测到运行中的小红车') +
              ' · ' + (info.monitorCount || 0) + ' 块显示器 · ' +
              (info.available ? sourceLabel(info.source) : '当前壁纸不可用') +
              ' · 播放列表 ' + (info.playlistCount || 0) + ' 项';
          }
        } catch (_) { /* Keep private paths and native errors out of the page. */ }
        if (sequence === detection) {
          detecting = false;
          detect.disabled = !!active;
          if (!active) status.textContent = message;
        }
      });
      refreshUI(read());
    }
    return { mount, pause };
  }
  window.LiuliWallpaperEngine = { create };
})();
