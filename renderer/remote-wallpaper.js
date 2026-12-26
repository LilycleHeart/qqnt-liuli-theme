// Main windows own the clock. The settings window can also request a single
// refresh. All other windows use the theme's existing wallpaper storage event.
(() => {
  'use strict';
  const KEY = 'liuli-dsh-remote-wallpaper';
  const DEFAULT_MINUTES = 60;
  const errors = {
    address: '仅支持公网 HTTPS 地址（默认端口，不含账号密码）',
    timeout: '请求超时',
    redirect: '跳转次数过多',
    size: '接口返回的数据过大',
    format: '未能读取有效的 JPG、PNG 或 WebP 图片',
    network: '请求失败，请检查接口或网络',
    storage: '本地存储空间不足或不可用'
  };

  const validMinutes = n => Number.isInteger(n) && n >= 1 && n <= 10080;
  const newId = () => crypto.getRandomValues(new Uint32Array(4)).join('-');
  function read() {
    try {
      const value = JSON.parse(localStorage.getItem(KEY));
      if (typeof value?.url === 'string' && value.url && typeof value.id === 'string' &&
          typeof value.auto === 'boolean' && Number.isFinite(value.lastAttempt) && validMinutes(value.minutes))
        return value;
    } catch (_) {}
    return null;
  }

  // Both the URL source and Wallpaper Engine use the same main-window
  // ownership rules. A settings window only runs user-initiated requests.
  function createClock(key, readConfig, update, refresh) {
    let timer, clock;
    let owner = false, hidden = false;
    const isMain = () => document.body?.dataset.liuliScope === 'main';

    function arm() {
      clearTimeout(timer);
      const cfg = readConfig();
      if (!owner || !cfg?.auto || hidden || !isMain()) return;
      const interval = cfg.minutes * 60000;
      const delay = Math.max(0, Math.min(interval, cfg.lastAttempt + interval - Date.now()));
      timer = setTimeout(() => {
        if (readConfig()?.id === cfg.id && owner && isMain()) update(cfg);
        else arm();
      }, delay);
    }

    function sync() {
      const cfg = readConfig();
      refresh(cfg, hidden);
      if (hidden || !isMain() || !cfg?.auto) {
        clearTimeout(timer);
        clock?.abort();
        clock = null;
        owner = false;
        return;
      }
      if (clock) return arm();
      // Only one main window per origin needs a timer, including during QQ
      // window replacement. A config revision also guards stale callbacks.
      clock = new AbortController();
      const { signal } = clock;
      const start = () => {
        if (signal.aborted) return;
        owner = true;
        arm();
        return new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
      };
      if (navigator.locks) {
        navigator.locks.request(key, { signal }, start).catch(() => {
          if (!signal.aborted) start();
        });
      } else start();
    }

    window.addEventListener('storage', event => {
      if (event.key === key || event.key === null) sync();
    });
    window.addEventListener('liuli-scope', sync);
    window.addEventListener('pagehide', () => { hidden = true; sync(); });
    window.addEventListener('pageshow', () => { hidden = false; sync(); });
    sync();
    return sync;
  }

  function create({ encode, revision, apply, beforeChoose }) {
    let active, refreshUI, hidden = false;
    const valid = id => !hidden && active === id && read()?.id === id;
    function cancel() {
      if (!active) return;
      const id = active;
      active = null;
      window.LiuliHost.remoteWallpaper(id, true).catch(() => {});
    }
    const sync = createClock(KEY, read, update, (cfg, suspended) => {
      hidden = suspended;
      if (active && !valid(active)) cancel();
      refreshUI?.(cfg);
    });

    function write(cfg) {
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
      if (cfg && !write({ ...cfg, auto: false, id: newId(), status: '' })) {
        // A full origin quota must not let a later refresh overwrite a local pick.
        if (!write(null)) refreshUI?.(read(), errors.storage);
      }
    }

    async function update(options) {
      cancel();
      const id = newId();
      const cfg = { ...options, id, lastAttempt: Date.now(), status: '' };
      const startingRevision = revision();
      active = id;
      if (!write(cfg)) {
        active = null;
        refreshUI?.(read(), errors.storage);
        return;
      }
      let status = 'network';
      try {
        const response = await window.LiuliHost.remoteWallpaper(id);
        if (!valid(id)) return;
        if (!response || response.error) {
          status = response?.error || 'network';
          return;
        }
        status = 'format';
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(response.type)) return;
        const image = await encode('data:' + response.type + ';base64,' + response.base64);
        if (!valid(id) || startingRevision !== revision()) {
          status = '';
          return;
        }
        if (image.over || !image.dataUrl.startsWith('data:image/jpeg;base64,')) return;
        status = apply(image) ? 'ok' : 'storage';
      } catch (_) {
        // Never display a raw exception: network and decoder errors may
        // contain the endpoint, its query string or a large data URL.
      } finally {
        if (valid(id)) {
          active = null;
          if (status === 'address') cfg.auto = false;
          if (!write({ ...cfg, status })) refreshUI?.(read(), errors.storage);
        }
      }
    }

    function mount(parent) {
      const block = document.createElement('div');
      block.className = 'liuli-wp-block liuli-remote-wp';
      block.innerHTML = '<div class="liuli-wp-title">网络壁纸</div>' +
        '<div class="liuli-wp-actions">' +
          '<input type="url" inputmode="url" maxlength="2048" autocomplete="off" spellcheck="false" ' +
            'aria-label="网络壁纸接口地址" placeholder="https://…">' +
          '<button type="button" class="liuli-btn liuli-btn--primary">立即更换</button>' +
          '<button type="button" class="liuli-btn liuli-btn--ghost">清除地址</button></div>' +
        '<div class="liuli-wp-actions"><label><input type="checkbox">自动更换</label>' +
          '<label>间隔 <input type="number" aria-label="自动更换间隔（分钟）" min="1" max="10080" step="1"> 分钟</label></div>' +
        '<div class="liuli-wp-note">支持公网 HTTPS 图片、重定向或含 url / data.url 的 JSON。图片上限 8 MB。' +
          '地址保存在本机，请勿填写密钥。选择本地图片或视频会停止自动更换。</div>' +
        '<div class="liuli-remote-status" role="status" aria-live="polite"></div>';
      parent.appendChild(block);
      const field = block.querySelector('[type="url"]');
      const minutes = block.querySelector('[type="number"]');
      const automatic = block.querySelector('[type="checkbox"]');
      const [fetchButton, clear] = block.querySelectorAll('button');
      const status = block.querySelector('[role="status"]');
      let dirty = false;

      refreshUI = (cfg, message) => {
        if (!dirty) field.value = cfg?.url || '';
        if (document.activeElement !== minutes) minutes.value = cfg?.minutes || DEFAULT_MINUTES;
        automatic.checked = !!cfg?.auto;
        minutes.disabled = !!active;
        fetchButton.disabled = !!active;
        fetchButton.textContent = active ? '获取中…' : '立即更换';
        const error = errors[cfg?.status];
        const last = cfg?.status === 'ok' ? '已更换 · ' : '';
        status.textContent = message || (active ? '正在获取图片…' : error ? error + '，已保留当前壁纸' :
          last + (cfg?.auto ? '每 ' + cfg.minutes + ' 分钟更换' : '自动更换已关闭'));
      };

      function submit() {
        let url;
        try {
          url = new URL(field.value.trim());
          if (url.protocol !== 'https:' || url.port || url.username || url.password ||
              url.href.length > 2048) throw new Error();
        } catch (_) {
          status.textContent = errors.address;
          automatic.checked = !!read()?.auto;
          field.focus();
          return;
        }
        const interval = minutes.valueAsNumber;
        if (!validMinutes(interval)) {
          status.textContent = '请输入 1 到 10080 之间的整数分钟';
          automatic.checked = !!read()?.auto;
          minutes.focus();
          return;
        }
        beforeChoose?.();
        dirty = false;
        update({ url: url.href, minutes: interval, auto: automatic.checked });
      }
      field.addEventListener('input', () => { dirty = true; });
      field.addEventListener('keydown', event => {
        if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); submit(); }
      });
      fetchButton.addEventListener('click', submit);
      automatic.addEventListener('change', () => automatic.checked ? submit() : pause());
      minutes.addEventListener('change', () => {
        const cfg = read();
        if (!validMinutes(minutes.valueAsNumber)) {
          status.textContent = '请输入 1 到 10080 之间的整数分钟';
          return;
        }
        if (cfg && !active && !write({ ...cfg, minutes: minutes.valueAsNumber })) status.textContent = errors.storage;
      });
      clear.addEventListener('click', () => {
        dirty = false;
        cancel();
        if (!write(null)) status.textContent = errors.storage;
      });
      refreshUI(read());
    }
    return { mount, pause };
  }
  window.LiuliRemoteWallpaper = { create, createClock };
})();
