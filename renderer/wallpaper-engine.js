// Static previews are always saved before optional native playback. The
// renderer never handles a native path or executable.
(() => {
  'use strict';
  const KEY = 'liuli-dsh-wallpaper-engine';
  const modes = ['current', 'playlist', 'library'];
  const defaults = { mode: 'current', monitor: 0, minutes: 1, auto: false };
  const reasons = {
    'no-current': '没有找到当前壁纸，请先运行 Wallpaper Engine 并选择壁纸',
    'no-playlist': '此显示器没有可用的播放列表，请在小红车中选择列表，或改用本地库',
    'no-library': '没有找到已下载的壁纸，请检查 Steam 创意工坊订阅',
    'no-project': '项目已移除或无法读取，请刷新壁纸库',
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

  async function readMedia(id, meta, valid, progress) {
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
      progress?.(Math.round(100 * received / meta.size));
    }
    return new Blob(parts, {type:meta.mime});
  }

  function create({ beforeChoose, revision, prepare, apply, discard }) {
    let active = null, hidden = false, refreshUI, refreshProgress;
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
    const live = window.LiuliWeLive;
    window.addEventListener('liuli-we-status', () => refreshUI?.(read()));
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
    async function update(options, automatic = false, stillCurrent = () => true, explicit = false) {
      if (hidden || !isUI() || (automatic && (active || options.id !== read()?.id))) return;
      cancel();
      const id = newId();
      const cfg = { ...options, id, lastAttempt:Date.now(), status:'' };
      const rev = revision();
      const previous = cfg.rev === rev && (automatic || cfg.mode !== 'current') ? cfg.selected : '';
      const valid = () => active === id && !hidden && isUI() && read()?.id === id;
      const fresh = () => valid() && stillCurrent() && rev === revision();
      active = id;
      if (!save(cfg)) {
        active = null;
        refreshUI?.(read(), reasons.storage);
        return;
      }
      let media, ticket, committed = false;
      try {
        let meta = await host({ action:'open', id, mode:cfg.mode, monitor:cfg.monitor, previous,
          projectKey:cfg.projectKey || '', playlistId:cfg.playlistId || '' });
        ticket = meta?.ticket;
        if (!fresh()) return false;
        if (!meta || meta.error) throw new Error(meta?.error || 'unavailable');
        cfg.source = meta.source;
        cfg.monitorCount = meta.monitorCount;
        cfg.count = meta.count;
        if (meta.unchanged && previous && meta.selected === previous) {
          cfg.status = 'same';
          return true;
        }
        const decode = async item => {
          const blob = await readMedia(id, item, fresh, refreshProgress);
          if (!fresh()) throw new Error('stale');
          return prepare(blob, item.type);
        };
        try {
          media = await decode(meta);
        } catch (error) {
          if (!fresh() || !meta.hasPreview || meta.type === 'preview') throw error;
          meta = await host({action:'preview', id, ticket:meta.ticket});
          if (!meta || meta.error) throw new Error(meta?.error || 'format');
          media = await decode(meta);
        }
        if (!fresh()) return false;
        committed = apply(media, meta.type, meta, explicit || cfg.mode === 'current');
        if (!committed) throw new Error('storage');
        cfg.rev = revision();
        cfg.selected = meta.selected;
        cfg.type = meta.type;
        cfg.status = 'ok';
        return true;
      } catch (error) {
        cfg.status = error?.message === 'stale' ? '' :
          Object.hasOwn(reasons, error?.message) ? error.message : 'unavailable';
        return false;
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

    function pick(projectKey, valid, explicit = true) {
      if (!/^[0-9a-f]{64}$/.test(projectKey)) return false;
      const cfg = read() || defaults;
      return update({...cfg,mode:'library',projectKey,playlistId:'',auto:false,selected:''},false,valid,explicit);
    }
    function mount(parent, browse) {
      const ui = window.LiuliWallpaperUI;
      const block = document.createElement('section');
      block.className = 'liuli-we liuli-wall-card';
      block.setAttribute('aria-label', 'Wallpaper Engine');
      block.innerHTML =
        '<div class="liuli-wall-heading"><span class="liuli-wall-mark">' + ui.icon('engine', 21) + '</span>' +
          '<h3>Wallpaper Engine</h3><span class="liuli-we-badge"></span>' +
          '<button type="button" class="liuli-we-detect" aria-label="检测小红车"></button></div>' +
        '<div class="liuli-we-modes" role="radiogroup" aria-label="小红车壁纸来源"></div>' +
        '<div class="liuli-wall-row liuli-we-display"><div class="liuli-wall-row-label">' +
          ui.icon('monitor', 17) + '<span>显示器</span></div>' +
          '<div class="liuli-we-screens" role="radiogroup" aria-label="小红车显示器"></div></div>' +
        '<button class="liuli-we-browse" type="button"></button>' +
        '<div class="liuli-wall-row liuli-we-render-row"><div class="liuli-wall-row-label">' +
          ui.icon('layers', 17) + '<span>动态渲染</span></div>' +
          '<div class="liuli-we-render" role="radiogroup" aria-label="网页与场景动态渲染"></div>' +
          '<div class="liuli-we-render-note" aria-live="polite"></div></div>' +
        '<div class="liuli-wall-row liuli-we-schedule"><div class="liuli-wall-row-label">' +
          ui.icon('clock', 17) + '<span></span></div>' +
          '<div class="liuli-wall-timing">' + ui.intervalMarkup('小红车刷新间隔（分钟）') +
          ui.switchMarkup('自动同步小红车壁纸') + '</div></div>' +
        '<div class="liuli-wall-footer"><div class="liuli-we-feedback"><div role="status" class="liuli-we-status" aria-live="polite"></div>' +
          '<progress aria-label="读取壁纸进度" max="100" hidden></progress></div>' +
          '<button type="button" class="liuli-btn liuli-btn--primary"></button></div>' +
        '<details class="liuli-we-help"><summary>' + ui.icon('info',14) + '支持的壁纸与同步说明' + ui.icon('down',13) + '</summary>' +
          '<p>只更换 QQ 壁纸，不改变桌面。支持图片与 100 MiB 以内的 MP4、WebM 视频。不兼容的项目使用预览图。</p>' +
          '<p>网页与场景默认显示预览图。动态渲染需要 Windows 上已运行的小红车 2.8 或更高版本，仅用于主窗口中手动选中的项目和当前桌面。随机与定时轮换只取预览图。</p>' +
          '<p>自动选择使用 540p、最高 24 帧，等待小红车启动时保留预览。原生动态使用 720p、最高 30 帧。最小化、减少动态效果或无法播放时显示预览图。</p>' +
          '<p>多屏先点「检测」，再选显示器。切换到本地或网络壁纸后会暂停同步。若显示「本地配置」，使用的是小红车最近保存的项目。</p></details>';
      parent.appendChild(block);
      const detect = block.querySelector('.liuli-we-detect');
      const library = block.querySelector('.liuli-we-browse');
      const badge = block.querySelector('.liuli-we-badge');
      const source = block.querySelector('.liuli-we-modes');
      const screens = block.querySelector('.liuli-we-screens');
      const rendering = block.querySelector('.liuli-we-render');
      const note = block.querySelector('.liuli-we-render-note');
      rendering.parentElement.hidden = !live;
      const now = block.querySelector('.liuli-btn--primary');
      const auto = block.querySelector('[type="checkbox"]');
      const interval = block.querySelector('[type="number"]');
      const schedule = block.querySelector('.liuli-we-schedule .liuli-wall-row-label span');
      const status = block.querySelector('[role="status"]');
      const meter = block.querySelector('progress');
      const refreshSteps = ui.bindStepper(block);
      let detecting = false, detection = 0, screenCount = 1, probe;
      let mode = defaults.mode, monitor = 0;
      library.onclick = () => browse?.({ mode:mode==='playlist'?'playlist':'library',monitor,playlistId:read()?.playlistId || '' });

      function radio(group, value, label, content, select) {
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset.value = String(value);
        b.setAttribute('aria-label', label);
        b.setAttribute('role', 'radio');
        b.innerHTML = content;
        b.addEventListener('click', () => {
          if (b.getAttribute('aria-checked') !== 'true') select(value);
        });
        group.appendChild(b);
      }
      function mark(group, value) {
        for (const b of group.children) {
          const selected = b.dataset.value === String(value);
          b.setAttribute('aria-checked', String(selected));
          b.tabIndex = selected ? 0 : -1;
          b.disabled = !!active;
        }
      }
      for (const group of [source, screens, rendering]) {
        group.addEventListener('keydown', e => {
          const items = [...group.children], pos = items.indexOf(e.target);
          if (pos < 0 || active) return;
          const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 :
            ['ArrowLeft', 'ArrowUp'].includes(e.key) ? (pos + items.length - 1) % items.length :
            ['ArrowRight', 'ArrowDown'].includes(e.key) ? (pos + 1) % items.length : -1;
          if (next < 0) return;
          e.preventDefault();
          items[next].focus();
          items[next].click();
        });
      }
      for (const [key, label] of [['preview','静态预览'],['auto','自动选择'],['native','原生动态']]) {
        radio(rendering, key, label, label, value => {
          if (!live?.save(value)) refreshUI?.(read(), reasons.storage);
        });
      }
      for (const [key, label, detail] of [
        ['current', '当前桌面', '跟随屏幕壁纸'],
        ['playlist', '播放列表', '从列表中随机'],
        ['library', '本地壁纸库', '从已下载项目随机']
      ]) {
        const title = key === 'library' ? '本地<span class="liuli-we-long-label">壁纸</span>库' : label;
        radio(source, key, label, ui.sourceArt(key) +
          '<span class="liuli-we-radio-check">' + ui.icon('check', 12) + '</span><strong>' + title +
          '</strong><small>' + detail + '</small>', value => { mode = value; selectSource(); });
      }

      function drawScreens() {
        const count = Math.max(screenCount, monitor + 1);
        if (count !== screens.childElementCount) {
          screens.replaceChildren();
          for (let i = 0; i < count; i++) {
            const label = '显示器 ' + (i + 1);
            radio(screens, i, label, '<span>' + label + '</span>', value => {
              monitor = value;
              selectSource();
            });
          }
        }
        mark(screens, monitor);
        screens.parentElement.hidden = mode === 'library';
      }
      function showConnection(cfg) {
        const label = detecting ? '检测中' : probe?.running ? '已连接' :
          probe?.available ? '本地配置' : probe ? '未运行' :
          cfg?.status === 'ok' || cfg?.status === 'same' ? '已同步' : '未检测';
        badge.textContent = label;
        badge.dataset.state = detecting ? 'busy' : probe?.running || label === '已同步' ? 'online' : 'idle';
        ui.button(detect, 'sync', detecting ? '检测中' : probe ? '重新检测' : '检测');
        detect.title = probe ? '重新检测 Wallpaper Engine' : '检测 Wallpaper Engine';
        detect.setAttribute('aria-busy', String(detecting));
        detect.disabled = detecting || !!active;
      }
      const sourceLabel = value => value === 'api' ? '官方接口' : value === 'config' ? '本地配置' : '本地项目';
      refreshProgress = percent => {
        if (meter.hidden || meter.getAttribute('value') === String(percent)) return;
        meter.value = percent;
        status.textContent = percent === 100 ? '正在准备壁纸…' : '正在读取壁纸 · ' + percent + '%';
      };
      refreshUI = (cfg, message) => {
        const current = cfg || defaults;
        mode = current.mode;
        monitor = current.monitor;
        if (!probe && validMonitor(current.monitorCount - 1)) screenCount = current.monitorCount;
        showConnection(current);
        drawScreens();
        mark(source, mode);
        const renderMode = live?.mode() || 'preview';
        mark(rendering, renderMode);
        const playback = renderMode !== 'preview' && live?.status();
        const stateLabel = {
          playing:'主窗口正在播放', loading:'正在连接小红车…', paused:'已暂停，显示预览图',
          offline:'小红车未运行，显示预览图', disconnected:'播放已中断，显示预览图',
          failed:'动态播放不可用，已恢复预览图'
        }[playback];
        const quality = renderMode === 'auto' ? '540p · 24 帧' : '720p · 30 帧';
        note.textContent = renderMode === 'preview'
          ? '网页和场景显示预览图。仅为可信项目开启动效。'
          : (stateLabel || '手动选择网页或场景后生效') + ' · ' + quality + '。项目可能联网或发声。';
        auto.checked = current.auto;
        if (document.activeElement !== interval) interval.value = current.minutes;
        interval.disabled = !!active;
        interval.removeAttribute('aria-invalid');
        refreshSteps();
        const follow = mode === 'current';
        library.hidden = !browse;
        library.disabled = !!active;
        const browseText=mode==='playlist'&&current.playlistId&&current.playlistName
          ? '播放列表 · '+current.playlistName : mode==='playlist'?'浏览并选择播放列表':'浏览小红车壁纸库';
        library.innerHTML=ui.icon(mode==='playlist'?'queue':'collection',16);
        const browseLabel=document.createElement('span');
        browseLabel.textContent=browseText;
        library.title=browseText;
        library.append(browseLabel);
        const action = follow ? '立即同步' : '随机换一张';
        ui.button(now, active ? 'close' : follow ? 'sync' : 'shuffle', active ? '取消读取' : action);
        now.classList.toggle('is-cancel', !!active);
        meter.parentElement.setAttribute('aria-busy', String(!!active));
        schedule.textContent = follow ? '自动同步' : '定时随机';
        auto.setAttribute('aria-label', schedule.textContent);
        block.dataset.automatic = String(auto.checked);
        const failure = Object.hasOwn(reasons, current.status);
        meter.hidden = !active;
        if (active) meter.removeAttribute('value');
        status.dataset.tone = (failure && !message) || message === reasons.storage || message === reasons.unavailable ? 'error' : 'normal';
        const details = [];
        if (message) details.push(message);
        else if (active) details.push('正在从小红车读取壁纸…');
        else if (failure) details.push(reasons[current.status] + '，已保留原壁纸');
        else if (current.status === 'ok' || current.status === 'same') {
          const result = current.type === 'preview' && playback === 'playing' ? '动态壁纸' : resultLabel[current.type];
          details.push((current.status === 'same' ? '壁纸未变化' : '已应用') + ' · ' + result);
          if (follow) details.push(sourceLabel(current.source));
          else if (current.count) details.push(current.count + ' 项可选');
        } else details.push(follow ? '仅同步到 QQ，不改变桌面' :
          mode === 'playlist' ? '使用选中屏幕的播放列表' : '从创意工坊和自制项目中选取');
        const scheduled = current.auto && !active && !failure && !message;
        if (scheduled) {
          const next = new Date(current.lastAttempt + current.minutes * 60000);
          const time = next.toLocaleTimeString('zh-CN', {hour:'2-digit',minute:'2-digit',hour12:false});
          if (next.getTime() > Date.now() && current.minutes < 1440) details.push('下次约\u00a0' + time);
          else details.push('每 ' + current.minutes + ' 分钟');
        }
        status.replaceChildren();
        details.forEach((part, i) => {
          const span = document.createElement('span');
          span.textContent = part;
          if (i) span.className = 'liuli-we-extra';
          if (scheduled && i === details.length - 1) span.classList.add('liuli-we-next');
          status.appendChild(span);
        });
      };
      function submit(run) {
        const minutes = interval.valueAsNumber;
        if (!validPeriod(minutes)) {
          interval.setAttribute('aria-invalid', 'true');
          status.dataset.tone = 'error';
          status.textContent = '请输入 1 到 10080 之间的整数分钟';
          auto.checked = !!read()?.auto;
          interval.focus();
          return;
        }
        const cfg = { ...read(), mode, monitor, minutes, auto:auto.checked, id:newId(),
          status:'', lastAttempt:Date.now(), monitorCount:screenCount,projectKey:'',
          playlistId:mode==='playlist' && read()?.monitor === monitor ? read()?.playlistId||'' : '' };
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
      interval.addEventListener('change', () => submit(false));
      now.addEventListener('click', () => {
        if (!active) return submit(true);
        pause();
        status.textContent = '已取消读取，保留原壁纸';
      });
      auto.addEventListener('change', () => auto.checked ? submit(true) : pause());
      detect.addEventListener('click', async () => {
        const sequence = ++detection;
        detecting = true;
        probe = null;
        showConnection(read());
        status.dataset.tone = 'normal';
        status.textContent = '正在检测显示器与播放列表…';
        let message = reasons.unavailable;
        try {
          const info = await host({action:'detect', monitor});
          if (sequence !== detection) return;
          if (info && !info.error) {
            probe = info;
            if (validMonitor(info.monitorCount - 1)) screenCount = info.monitorCount;
            message = (info.monitorCount || 0) + ' 块屏幕 · ' +
              (info.available ? sourceLabel(info.source) : '当前壁纸不可用') +
              ' · 播放列表 ' + (info.playlistCount || 0) + ' 项';
          }
        } catch (_) { /* No native paths or raw exceptions in the page. */ }
        if (sequence === detection) {
          detecting = false;
          refreshUI(read(), active ? null : message);
        }
      });
      refreshUI(read());
    }
    function usePlaylist(monitor, playlistId, name='') {
      if (!validMonitor(monitor) || (playlistId && !/^[0-9a-f]{64}$/.test(playlistId))) return false;
      cancel();
      const cfg = {...(read() || defaults), mode:'playlist', monitor, id:newId(), playlistId, playlistName:name,
        projectKey:'',auto:false,selected:'',status:'',lastAttempt:Date.now()};
      return save(cfg);
    }
    return { mount, pause, pick, usePlaylist, read };
  }
  window.LiuliWallpaperEngine = { create };
})();
