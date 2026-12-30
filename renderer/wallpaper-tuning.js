(() => {
  'use strict';
  const fields = [
    ['brightness', '亮度', 50, 150, 1, 100, '%'],
    ['saturation', '饱和度', 0, 200, 1, 100, '%'],
    ['blur', '模糊', 0, 24, 1, 0, 'px'],
    ['speed', '播放速度', 0.5, 2, 0.05, 1, '倍']
  ];
  const icons = {
    tune: '<path d="M4 7h4m4 0h8M4 17h8m4 0h4"/><circle cx="10" cy="7" r="2.5"/><circle cx="14" cy="17" r="2.5"/>',
    brightness: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5"/>',
    saturation: '<path d="M12 2C9 6 5 10 5 14a7 7 0 1 0 14 0c0-4-4-8-7-12Z"/><path d="M9 15a3.5 3.5 0 0 0 3 3"/>',
    blur: '<circle cx="9" cy="12" r="6"/><circle cx="15" cy="12" r="6" stroke-dasharray="1.7 3"/>',
    speed: '<path d="M4 18a9 9 0 1 1 16 0M12 14l5-6"/><circle cx="12" cy="14" r="1.5"/>',
    compare: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M12 3v18m4-12 2-2m-2 7 5-5m-3 8 3-3"/>'
  };
  const icon = name => icons[name]
    ? '<svg aria-hidden="true" class="liuli-wui-icon" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.7">' + icons[name] + '</svg>'
    : window.LiuliWallpaperUI?.icon(name, 15) || '';
  const values = state => Object.fromEntries(fields.map(([name, , min, max, , initial]) => {
    const n = state?.[name];
    return [name, Number.isFinite(n) && n >= min && n <= max ? n : initial];
  }));

  // CSS blur alone samples transparency outside the image. Restore the source
  // alpha after blurring RGB, preserving edges, contain bars and crop geometry.
  // The filter is local to this document. No scaling of the QQ window or page.
  let preview = null;
  function applyVisual(state) {
    const { brightness, saturation, blur } = values(state?.src ? preview?.(state) || state : null);
    let sheet = document.getElementById('liuli-wallpaper-tuning-style');
    let defs = document.getElementById('liuli-wallpaper-tuning-defs');
    const filters = [];
    if (brightness !== 100) filters.push('brightness(' + brightness + '%)');
    if (saturation !== 100) filters.push('saturate(' + saturation + '%)');
    if (blur > 0) {
      if (!defs) {
        defs = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        defs.id = 'liuli-wallpaper-tuning-defs';
        defs.setAttribute('aria-hidden', 'true');
        defs.style.cssText = 'position:absolute;width:0;height:0;pointer-events:none;overflow:hidden';
        defs.innerHTML = '<defs><filter id="liuli-wallpaper-soften" x="0%" y="0%" width="100%" height="100%" color-interpolation-filters="sRGB">' +
          '<feGaussianBlur/><feComponentTransfer><feFuncA type="linear" slope="0" intercept="1"/></feComponentTransfer>' +
          '<feComposite in2="SourceAlpha" operator="in"/></filter></defs>';
        document.body.appendChild(defs);
      }
      const gaussian = defs.querySelector('feGaussianBlur');
      if (gaussian.getAttribute('stdDeviation') !== String(blur)) gaussian.setAttribute('stdDeviation', String(blur));
      filters.push('url("#liuli-wallpaper-soften")');
    } else defs?.remove();
    if (!filters.length) { sheet?.remove(); return; }
    if (!sheet) {
      sheet = document.createElement('style');
      sheet.id = 'liuli-wallpaper-tuning-style';
      document.head.appendChild(sheet);
    }
    const css = 'body[data-liuli-scope]:not([data-liuli-video-wallpaper],[data-liuli-av],[data-liuli-suspended],[data-liuli-mini-fishing]) #app::before,' +
      'body[data-liuli-mini-wallpaper] .mini-fishing-shell::before,' +
      'body[data-liuli-scope="main"] #liuli-video-wallpaper,' +
      '.liuli-wall-current .liuli-wp-stage2 > .liuli-wp-effect{filter:' + filters.join(' ') + ' !important}';
    if (sheet.textContent !== css) sheet.textContent = css;
  }

  // QQ creates a same-origin about:blank window, then mounts its opacity
  // panel there. The child only receives copied styles, never the renderer.
  function watchMiniPanel({ read, save, preview }) {
    const original = window.open;
    let active = true;
    let current = null;
    function attach(popup) {
      if (popup.opener !== window || popup.location.href !== 'about:blank') return;
      const doc = popup.document;
      if (current?.doc === doc) return;
      current?.close();
      let controls;
      const mountPanel = () => {
        if (controls?.root.isConnected) return;
        if (controls?.pending()) preview();
        controls = null;
        const panel = doc.querySelector('.mini-fishing-aux-overlay__panel');
        const rail = panel?.querySelector('.mini-fishing-slider__rail');
        if (!rail) return;
        panel.querySelector('.liuli-mini-wall')?.remove();
        controls = miniControls(panel, rail, read, save, preview);
      };
      const observer = new MutationObserver(mountPanel);
      function close() {
        observer.disconnect();
        popup.removeEventListener('pagehide', close);
        controls?.root.remove();
        if (current?.doc === doc) current = null;
        if (controls?.pending()) preview();
      }
      current = { doc, close, refresh: () => controls?.refresh() };
      popup.addEventListener('pagehide', close);
      observer.observe(doc, { childList: true, subtree: true });
      mountPanel();
    }
    function open(...args) {
      const popup = Reflect.apply(original, this, args);
      if (active && popup && (!args[0] || args[0] === 'about:blank') && typeof args[1] === 'string' &&
          /^MiniFishingOverlayWindow(?:\/|$)/.test(args[1])) {
        // A blocked or already navigated popup must not affect QQ's open().
        try { attach(popup); } catch (error) { console.warn('[theme] mini panel:', error); }
      }
      return popup;
    }
    window.open = open;
    return {
      refresh: () => current?.refresh(),
      dispose() {
        active = false;
        if (window.open === open) window.open = original;
        current?.close();
      }
    };
  }

  function miniControls(panel, rail, read, save, preview) {
    const root = panel.ownerDocument.createElement('div');
    root.className = 'liuli-mini-wall';
    root.innerHTML =
      '<label class="liuli-mini-blur"><span>壁纸模糊度</span><span class="mini-fishing-slider">' +
      '<input type="range" min="0" max="24" step="1" aria-label="壁纸模糊度">' +
      '<output aria-hidden="true"></output></span></label>' +
      '<label class="liuli-mini-toggle">跟随聊天壁纸<input type="checkbox" role="switch"></label>';
    const toggle = root.querySelector('[type=checkbox]');
    const input = root.querySelector('[type=range]');
    const value = root.querySelector('output');
    // Reuse QQ's scoped rail and tick styles, without copying its listeners.
    // A real range input handles capture, keyboard steps and accessible values.
    const copy = rail.cloneNode(true);
    const track = copy.querySelector('.mini-fishing-slider__track');
    const thumb = copy.querySelector('.mini-fishing-slider__thumb');
    const marks = copy.querySelectorAll('.mini-fishing-slider__mark');
    if (track && thumb) {
      copy.setAttribute('aria-hidden', 'true');
      copy.classList.remove('mini-fishing-slider__rail--dragging');
      thumb.removeAttribute('role');
      thumb.removeAttribute('tabindex');
      thumb.removeAttribute('aria-label');
      input.before(copy);
    }
    function display() {
      const blur = input.valueAsNumber;
      const percent = blur / Number(input.max) * 100 + '%';
      if (track && thumb) {
        track.style.width = thumb.style.left = percent;
        marks.forEach((mark, i) => mark.classList.toggle('mini-fishing-slider__mark--active',
          blur * (marks.length - 1) >= i * Number(input.max)));
      }
      // The rightmost tick is just 12px from the edge of QQ's popup.
      value.style.left = 'min(' + percent + ', 100% - 10px)';
      value.value = blur + ' px';
      input.setAttribute('aria-valuetext', value.value);
    }
    function refresh() {
      const cfg = read();
      toggle.checked = cfg.miniWindowWallpaper;
      input.disabled = !toggle.checked;
      input.value = cfg.miniWindowBlur;
      display();
    }
    toggle.addEventListener('change', () => save({ miniWindowWallpaper: toggle.checked }));
    input.addEventListener('input', () => {
      display();
      preview(input.valueAsNumber);
    });
    input.addEventListener('change', () => save({ miniWindowBlur: input.valueAsNumber }));
    refresh();
    panel.appendChild(root);
    return { root, refresh, pending: () => input.valueAsNumber !== read().miniWindowBlur };
  }

  function mount(parent, { read, apply }) {
    const box = document.createElement('details');
    box.className = 'liuli-wall-tuning';
    box.innerHTML = '<summary>' + icon('tune') + '<strong>壁纸调节</strong><span class="liuli-tune-summary"></span>' + icon('down') + '</summary>' +
      '<div class="liuli-tune-controls"></div>' +
      '<div class="liuli-tune-footer">' +
      '<button type="button" class="liuli-tune-reset">' + icon('reset') + '重置全部</button>' +
      '<button type="button" class="liuli-tune-compare" aria-pressed="false">' + icon('compare') + '<span>看原图</span></button>' +
      '<button type="button" class="liuli-btn liuli-btn--ghost">取消</button>' +
      '<button type="button" class="liuli-btn liuli-btn--primary">保存</button></div>' +
      '<div role="status" data-tone="error" hidden></div>';
    const get = q => box.querySelector(q);
    const heading = get('summary');
    const detail = get('.liuli-tune-summary');
    const controls = get('.liuli-tune-controls');
    const close = get('.liuli-btn--ghost');
    const save = get('.liuli-btn--primary');
    const reset = get('.liuli-tune-reset');
    const compare = get('.liuli-tune-compare');
    const warning = get('[role="status"]');
    let source, base, draft, comparing = false;
    const rows = [];
    for (const [name, label, min, max, step, initial, suffix] of fields) {
      const row = document.createElement('div');
      row.className = 'liuli-tune-row';
      row.dataset.field = name;
      row.innerHTML = '<span>' + icon(name) + label + '</span><input type="range" aria-label="' + label + '">' +
        '<label><input type="number" inputmode="decimal" aria-label="' + label + '数值"><span>' + suffix + '</span></label>' +
        '<button type="button" aria-label="重置' + label + '" title="重置' + label + '">' + icon('reset') + '</button>';
      const slider = row.querySelector('[type=range]');
      const number = row.querySelector('[type=number]');
      const undo = row.querySelector('button');
      for (const input of [number, slider]) {
        input.min = min;
        input.max = max;
        input.step = step;
      }
      function change(value, typing) {
        if (!Number.isFinite(value) || value < min || value > max) return;
        draft[name] = value;
        comparing = false;
        update(typing ? number : null);
      }
      slider.addEventListener('input', () => change(slider.valueAsNumber));
      number.addEventListener('input', () => {
        if (number.validity.valid) change(number.valueAsNumber, true);
      });
      number.addEventListener('change', () => { number.value = draft[name]; });
      undo.addEventListener('click', () => change(initial));
      rows.push({ name, row, slider, number, undo, initial, min, max, suffix });
      controls.appendChild(row);
    }
    parent.appendChild(box);

    function update(typing) {
      let count = 0, dirty = false, hasVisual = false;
      for (const { name, row, slider, number, undo, initial, min, max, suffix } of rows) {
        row.hidden = name === 'speed' && source?.kind !== 'video';
        if (row.hidden) continue;
        const value = draft[name];
        slider.value = value;
        slider.setAttribute('aria-valuetext', value + suffix);
        slider.style.setProperty('--liuli-tune-fill', (value - min) / (max - min) * 100 + '%');
        if (number !== typing) number.value = value;
        undo.disabled = value === initial;
        if (!undo.disabled) count++;
        if (!undo.disabled && name !== 'speed') hasVisual = true;
        if (base[name] !== value) dirty = true;
      }
      warning.hidden = true;
      save.disabled = !dirty;
      reset.disabled = count === 0;
      compare.disabled = !hasVisual;
      compare.setAttribute('aria-pressed', String(comparing));
      compare.querySelector('span').textContent = comparing ? '看效果' : '看原图';
      detail.textContent = comparing ? '原图' : dirty ? '预览中' : count ? '已调整 ' + count + ' 项' : '仅当前壁纸';
      box.classList.toggle('has-changes', count > 0 || dirty);
      box.classList.toggle('is-video', source?.kind === 'video');
      // The wallpaper renderer re-applies on resize and palette changes. Keep
      // a draft only for this exact source and the duration of this editor.
      if (box.open && (dirty || comparing)) preview = currentPreview;
      else if (preview === currentPreview) preview = null;
      applyVisual(source);
    }

    function same(state) {
      const current = values(state);
      return state?.src === source?.src && state?.kind === source?.kind &&
        state?.videoId === source?.videoId && state?.mediaKey === source?.mediaKey &&
        fields.every(([key]) => base?.[key] === current[key]);
    }
    function currentPreview(state) {
      if (box.isConnected && box.open && same(state)) return comparing ? values(null) : draft;
      preview = null;
      return null;
    }
    const unavailable = () => box.closest('[hidden],dialog:not([open])') ||
      box.closest('.q-scroll-view')?.style.display === 'none' || parent.classList.contains('is-editing');
    const visibility = new MutationObserver(() => {
      if (box.open && unavailable()) {
        box.open = false;
        refresh();
      }
    });
    function refresh() {
      const state = read();
      const keepDraft = box.open && same(state) && !parent.classList.contains('is-editing');
      source = state;
      box.hidden = !state?.src;
      if (!keepDraft) {
        box.open = false;
        comparing = false;
        base = values(state);
        draft = { ...base };
      }
      update();
    }
    function finish() {
      box.open = false;
      refresh();
      heading.focus({ preventScroll: true });
    }
    reset.addEventListener('click', () => {
      draft = values(null);
      comparing = false;
      update();
    });
    compare.addEventListener('click', () => { comparing = !comparing; update(); });
    close.addEventListener('click', finish);
    save.addEventListener('click', () => {
      if (!same(read())) return finish();
      const patch = { ...draft };
      if (source.kind !== 'video') delete patch.speed;
      try { if (apply(patch)) return finish(); } catch { /* Keep the draft for retry. */ }
      warning.textContent = '未能保存调整，请重试';
      warning.hidden = false;
    });
    box.addEventListener('toggle', () => {
      visibility.disconnect();
      // The tab can already be hidden when the deferred toggle event arrives.
      if (box.open && unavailable()) box.open = false;
      if (box.open) {
        for (const el of [parent, box.closest('.liuli-tabpage'), box.closest('.q-scroll-view'), box.closest('dialog')])
          if (el) visibility.observe(el, { attributes: true, attributeFilter: ['hidden', 'open', 'class', 'style'] });
      }
      refresh();
    });
    box.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !box.open) return;
      event.preventDefault();
      event.stopPropagation();
      finish();
    });
    refresh();
    return { refresh };
  }

  window.LiuliWallpaperTuning = Object.freeze({ applyVisual, mount, watchMiniPanel });
})();
