// Adapted from qqnt-liuli-theme @ dda858b7.
(() => {
  const KEY = 'liuli-layout';
  const SEEN_KEY = 'liuli-layout-seen';
  const DOCK_ITEMS = 'liuli-layout-dock-items';
  const DEFAULTS = {
    menuCompact: false,
    menuOrder: [],
    barOrder: [],
    barPinned: 1,
    inputLayout: 'float',
    navHidden: [],
    classicNavBottom: true,
    classicNavOrder: [],
    classicNavHidden: null,
    classicNavFolded: [],
    classicNavTools: [],
    classicNavCount: 5,
    titlebar: 'float',
    navPin: false,
    unlockSidebarShortcuts: false,
    edgeHints: true
  };
  const ICON_GRIP = '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="6" r="1.5"/><circle cx="15" cy="6" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="18" r="1.5"/><circle cx="15" cy="18" r="1.5"/></svg>';
  const REPEAT_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path fill="none" d="M21 11.5a9 9 0 0 1-9 9 9.8 9.8 0 0 1-4-.85L3 21l1.35-4.45A9 9 0 1 1 21 11.5Z"/><path fill="none" d="M6.5 11.5h5m-2.5-2.5v5m5-4.5 2-1v6"/></svg>';
  const ICONS_KEY = 'liuli-layout-icons';
  const iconTags = new Set(['svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon', 'use', 'defs', 'clippath']);
  const iconAttrs = new Set(['viewbox', 'width', 'height', 'fill', 'fill-rule', 'clip-rule', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray', 'stroke-dashoffset', 'opacity', 'fill-opacity', 'stroke-opacity', 'd', 'points', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'transform', 'href', 'xlink:href']);
  function cleanIcon(source) {
    if (!source) return '';
    let node = source;
    if (typeof source === 'string') {
      if (source.length > 16000) return '';
      const template = document.createElement('template');
      template.innerHTML = source;
      node = template.content.querySelector('svg');
    }
    if (node?.localName?.toLowerCase() !== 'svg') return '';
    const copy = node.cloneNode(true);
    for (const element of [copy, ...copy.querySelectorAll('*')]) {
      if (!iconTags.has(element.localName.toLowerCase())) { element.remove(); continue; }
      for (const attr of [...element.attributes]) {
        const name = attr.name.toLowerCase(), value = attr.value.trim();
        if (!iconAttrs.has(name) ||
          ((name === 'href' || name === 'xlink:href') && !/^(?:#|\/(?!\/)|app:\/\/)/i.test(value)) ||
          (/url\s*\(/i.test(value) && !/^url\(\s*#[\w-]+\s*\)$/i.test(value))) element.removeAttribute(attr.name);
      }
    }
    copy.setAttribute('aria-hidden', 'true');
    copy.setAttribute('focusable', 'false');
    return copy.outerHTML;
  }
  function loadIcons() {
    try {
      const icons = JSON.parse(localStorage.getItem(ICONS_KEY) || '{}');
      return icons && typeof icons === 'object' && !Array.isArray(icons) ? icons : {};
    } catch (_) { return {}; }
  }
  function rememberIcons(kind, entries) {
    const icons = loadIcons();
    let changed = false;
    for (const [name, node] of entries) {
      const svg = cleanIcon(node?.matches?.('svg') ? node : node?.querySelector('svg'));
      const key = kind + ':' + name;
      if (svg && icons[key] !== svg) { icons[key] = svg; changed = true; }
    }
    if (changed) {
      try { localStorage.setItem(ICONS_KEY, JSON.stringify(icons)); } catch (_) {}
      refreshIcons();
    }
  }
  function refreshIcons() {
    const icons = loadIcons();
    document.querySelectorAll('.liuli-lo-icon[data-icon-key]').forEach(node => {
      const svg = cleanIcon(icons[node.dataset.iconKey]);
      if (svg && node.innerHTML !== svg) node.innerHTML = svg;
      node.classList.toggle('has-icon', !!svg);
    });
  }
  addEventListener('storage', event => { if (event.key === ICONS_KEY) refreshIcons(); });
  const ICON_SHOW =
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z"/></svg>';
  const ICON_HIDE =
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M12 7c2.76 0 5 2.24 5 5 0 .65-.13 1.26-.36 1.83l2.92 2.92c1.51-1.26 2.7-2.89 3.43-4.75-1.73-4.39-6-7.5-11-7.5-1.4 0-2.74.25-3.98.7l2.16 2.16C10.74 7.13 11.35 7 12 7zM2 4.27l2.28 2.28.46.46A11.804 11.804 0 0 0 1 12c1.73 4.39 6 7.5 11 7.5 1.55 0 3.03-.3 4.38-.84l.42.42L19.73 22 21 20.73 3.27 3 2 4.27zM7.53 9.8l1.55 1.55c-.05.21-.08.43-.08.65 0 1.66 1.34 3 3 3 .22 0 .44-.03.65-.08l1.55 1.55c-.67.33-1.41.53-2.2.53-2.76 0-5-2.24-5-5 0-.79.2-1.53.53-2.2zm4.31-.78 3.15 3.15.02-.16c0-1.66-1.34-3-3-3l-.17.01z"/></svg>';
  // aria-label 会带「消息 123条未读」「联系人 1个通知」；这些是同一个入口，
  // 不能当成新按钮记录。读取缓存时也归一化，清理旧版本留下的枚举条目。
  function navKey(value) {
    if (typeof value !== 'string') return '';
    return value.replace(/\s*[（(]?\d+\+?\s*(?:条未读(?:消息)?|个通知)[）)]?\s*$/u, '').trim();
  }
  function navKeys(values) {
    return [...new Set((Array.isArray(values) ? values : []).map(navKey).filter(Boolean))];
  }
  function loadLayout() {
    try {
      const cfg = Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem(KEY) || '{}'));
      cfg.navHidden = navKeys(cfg.navHidden);
      if (typeof cfg.classicNavBottom !== 'boolean') cfg.classicNavBottom = DEFAULTS.classicNavBottom;
      cfg.classicNavOrder = navKeys(cfg.classicNavOrder);
      // Older builds used the sidebar's hidden list in both modes. Start
      // with the same selection, then keep dock changes local to this layout.
      cfg.classicNavHidden = Array.isArray(cfg.classicNavHidden) ? navKeys(cfg.classicNavHidden) : cfg.navHidden.slice();
      cfg.classicNavFolded = navKeys(cfg.classicNavFolded);
      cfg.classicNavTools = navKeys(cfg.classicNavTools).filter(key => key.startsWith('下:'));
      if (![3, 4, 5, 6].includes(cfg.classicNavCount)) cfg.classicNavCount = DEFAULTS.classicNavCount;
      return cfg;
    } catch (e) {
      return { ...DEFAULTS, classicNavHidden: [], classicNavFolded: [], classicNavTools: [] };
    }
  }
  function saveLayout(cfg) {
    try {
      localStorage.setItem(KEY, JSON.stringify(cfg));
    } catch (e) {}
    applyAll();
  }
  function loadSeen() {
    try {
      const seen = Object.assign(
        { menu: [], bar: [], nav: [] },
        JSON.parse(localStorage.getItem(SEEN_KEY) || '{}')
      );
      const cleaned = navKeys(seen.nav);
      if (JSON.stringify(cleaned) !== JSON.stringify(seen.nav)) {
        seen.nav = cleaned;
        localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
      }
      return seen;
    } catch (e) {
      return {
        menu: [],
        bar: [],
        nav: []
      };
    }
  }
  function remember(kind, labels) {
    if (kind === 'nav') labels = navKeys(labels);
    const seen = loadSeen();
    const list = seen[kind];
    let changed = false;
    labels.forEach((l, i) => {
      if (!l || list.indexOf(l) >= 0) return;
      const prev = labels
        .slice(0, i)
        .reverse()
        .find(x => list.indexOf(x) >= 0);
      list.splice(prev ? list.indexOf(prev) + 1 : list.length, 0, l);
      changed = true;
    });
    if (changed)
      try {
        localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
      } catch (e) {}
  }
  function mergedOrder(order, seen) {
    const out = order.filter(x => seen.indexOf(x) >= 0);
    seen.forEach(x => {
      if (out.indexOf(x) < 0) out.push(x);
    });
    return out;
  }
  const norm = s =>
    (s || '')
      .replace(/\s*(Ctrl|Alt|Shift|⌘)[\s\S]*$/, '')
      .replace(/\s+/g, ' ')
      .trim();
  function menuLabel(item) {
    const t = item.querySelector('.q-context-menu-item__text');
    return norm(t ? t.textContent : item.textContent);
  }
  function applyMenu(menu) {
    if (!menu || !menu.classList.contains('aio-right-click-menu')) return;
    const cfg = loadLayout();
    const items = [...menu.querySelectorAll(':scope > .q-context-menu-item')];
    for (const item of items) {
      const icon = item.querySelector('.q-context-menu-item__icon');
      if (item.classList.contains('qe-repeat-item') && icon && icon.dataset.liuliRepeatIcon !== '1') {
        icon.innerHTML = REPEAT_ICON;
        icon.dataset.liuliRepeatIcon = '1';
      }
    }
    const labels = items.map(menuLabel);
    rememberIcons('menu', items.map((item, i) => [labels[i], item.querySelector('.q-context-menu-item__icon')]));
    remember('menu', labels);
    const order = cfg.menuOrder || [];
    menu.classList.toggle('liuli-menu-sorted', order.length > 0);
    items.forEach((it, i) => {
      if (it.title !== labels[i]) it.title = labels[i];
      const k = order.indexOf(labels[i]);
      it.style.setProperty('order', String(k >= 0 ? k : 500 + i));
    });
  }
  function barIcons() {
    const bar = document.querySelector('.chat-input-area .chat-func-bar');
    if (!bar) return [];
    return [...bar.querySelectorAll('.bar-icon')]
      .map(b => {
        const it = b.querySelector(':scope > .icon-item[aria-label]');
        return it
          ? {
              el: b,
              item: it,
              label: norm(it.getAttribute('aria-label'))
            }
          : null;
      })
      .filter(x => x && x.label);
  }
  function barLayout() {
    const cfg = loadLayout();
    const seen = loadSeen().bar;
    const order = mergedOrder(cfg.barOrder || [], seen.length ? seen : ['表情']);
    if (!cfg.barOrder || !cfg.barOrder.length) {
      const i = order.indexOf('表情');
      if (i > 0) {
        order.splice(i, 1);
        order.unshift('表情');
      }
    }
    const pinned = Math.max(0, Math.min(order.length, Number(cfg.barPinned) || 0));
    return {
      order,
      pinned: order.slice(0, pinned)
    };
  }
  function applyBar() {
    const icons = barIcons();
    rememberIcons('bar', icons.map(icon => [icon.label, icon.item]));
    if (loadLayout().inputLayout === 'native') {
      for (const icon of icons) {
        icon.el.classList.remove('liuli-pinned', 'liuli-in-menu');
        icon.el.style.removeProperty('order');
      }
      return [];
    }
    if (!icons.length) return [];
    remember(
      'bar',
      icons.map(x => x.label)
    );
    const lay = barLayout();
    icons.forEach((x, i) => {
      const pin = lay.pinned.indexOf(x.label) >= 0;
      x.el.classList.toggle('liuli-pinned', pin);
      x.el.classList.toggle('liuli-in-menu', !pin);
      const k = lay.order.indexOf(x.label);
      x.el.style.setProperty('order', String(k >= 0 ? k : 500 + i));
    });
    return lay.pinned;
  }
  function nativeBarItem(label) {
    const x = barIcons().find(y => y.label === label);
    return x ? x.item : null;
  }
  function labelOf(n) {
    const own = n.getAttribute('aria-label');
    if (own) return own;
    const c = n.querySelector('[aria-label]');
    return c ? c.getAttribute('aria-label') : '';
  }
  function navEntries() {
    const out = [];
    document.querySelectorAll('.sidebar__nav > .nav-item').forEach(n => {
      const lab = navKey(norm(labelOf(n)));
      if (lab)
        out.push({
          el: n,
          key: '上:' + lab
        });
    });
    document.querySelectorAll('.sidebar__menu .func-menu__item').forEach(n => {
      const lab = navKey(norm(labelOf(n)));
      if (lab)
        out.push({
          el: n,
          key: '下:' + lab
        });
    });
    return out;
  }
  function navName(key) {
    const [pos, lab] = [key.slice(0, 1), key.slice(2)];
    const dup = loadSeen().nav.filter(k => k.slice(2) === lab).length > 1;
    return dup ? lab + '（' + (pos === '上' ? '上方' : '底部') + '）' : lab;
  }
  function dockName(key) {
    if (key === '上:更多') return '应用更多';
    if (key === '下:更多') return '工具更多';
    return navName(key);
  }
  // Use one plan for the real toolbar and both editors. A folded shortcut
  // stays behind the arrow even when the window grows or a slot is freed.
  function dockPlan(cfg, keys, capacity) {
    const ordered = mergedOrder(cfg.classicNavOrder, keys);
    const visible = ordered.filter(key => !cfg.classicNavHidden.includes(key));
    if (!visible.length && ordered.length) visible.push(ordered[0]);
    const candidates = visible.filter(key => !cfg.classicNavFolded.includes(key));
    if (!candidates.length && visible.length) candidates.push(visible[0]);
    const limit = Math.min(cfg.classicNavCount, candidates.length);
    const overflow = visible.length > Math.min(capacity, limit);
    const fixed = candidates.slice(0, overflow ? Math.min(capacity - 1, limit) : limit);
    const extra = visible.filter(key => !fixed.includes(key));
    return { ordered, fixed, extra, cols: fixed.length + Number(overflow) };
  }
  // Only keep the current toolbar inventory here. The historical icon cache
  // includes applications QQ has since moved into its own menus.
  const editors = new WeakMap();
  function refreshEditors() {
    for (const node of document.querySelectorAll('.liuli-nav-options')) editors.get(node)?.();
  }
  let lastInventory = '';
  function publishInventory(keys, capacity, tools) {
    const next = JSON.stringify({ keys, capacity, tools });
    if (lastInventory === next) return;
    lastInventory = next;
    try { localStorage.setItem(DOCK_ITEMS, next); } catch (_) {}
    refreshEditors();
  }
  function dockInventory() {
    try {
      const { keys, capacity, tools } = JSON.parse(lastInventory || localStorage.getItem(DOCK_ITEMS) || '{}');
      const list = navKeys(keys);
      if (list.length && Number.isInteger(capacity) && capacity >= 2)
        return { keys: list, capacity, tools: navKeys(tools).filter(key => key.startsWith('下:')) };
    } catch (_) {}
    return { keys: loadSeen().nav, capacity: Infinity, tools: [] };
  }
  // QQ's classic window and the classic message bubble style are independent.
  // Keep the native toolbar (including its handlers, badges and popup anchors)
  // in place. Only the CSS grid changes the visual order.
  let dock = null;
  let watchedShell = null;
  const shellObserver = new MutationObserver(() => applyNav());
  function removeDock() {
    if (!dock) return;
    dock.editor?.remove();
    dock.events.abort();
    dock.resize.disconnect();
    dock.changes.disconnect();
    dock.toolbar.removeAttribute('data-liuli-nav-moving');
    dock.content.removeAttribute('data-liuli-bottom-nav');
    document.body.removeAttribute('data-liuli-classic-dock');
    dock.toolbar.removeAttribute('data-liuli-nav-grid');
    dock.toolbar.style.removeProperty('--liuli-nav-cols');
    dock.toolbar.style.removeProperty('--liuli-nav-extra-rows');
    for (const item of dock.items) clearSlot(item);
    dock.toggle.remove();
    dock = null;
  }
  function clearSlot(item) {
    item.removeAttribute('data-liuli-nav-slot');
    item.style.removeProperty('--liuli-nav-order');
  }
  function navTarget(item) {
    return item.querySelector('[bf-toolbar-item], button, [tabindex]') || item;
  }
  function setDockOpen(open, interactive = true) {
    if (!dock) return;
    const owner = dock;
    const { content, toolbar, toggle } = owner;
    const expanded = open && !toggle.hidden;
    const value = expanded ? 'expanded' : 'compact';
    if (content.dataset.liuliBottomNav === value) return;
    const move = interactive && !document.hidden && !window.LiuliMotion?.reduced &&
      typeof toolbar.getAnimations === 'function';
    toolbar.toggleAttribute('data-liuli-nav-moving', move);
    content.dataset.liuliBottomNav = value;
    if (toggle.getAttribute('aria-expanded') !== String(expanded)) {
      toggle.setAttribute('aria-expanded', String(expanded));
      toggle.setAttribute('aria-label', expanded ? '收起导航' : '展开导航');
    }
    owner.fold = null;
    if (!interactive) return;
    // Pin the last row while the tracks resize. Restore normal scroll
    // alignment only at rest so an oversized grid can reach its first row.
    // When reversed mid-flight CSS can shorten the geometry transition
    // independently of the delayed icon fade. Settle only this toggle.
    const transitions = move ? toolbar.getAnimations({ subtree: true }).filter(a =>
      a.transitionProperty === 'grid-template-rows' ||
      (['translate', 'opacity'].includes(a.transitionProperty) && a.effect.target.dataset.liuliNavSlot === 'extra')) : [];
    owner.fold = transitions;
    const settle = () => {
      if (dock !== owner || owner.fold !== transitions) return;
      owner.fold = null;
      toolbar.removeAttribute('data-liuli-nav-moving');
      if (content.dataset.liuliBottomNav === 'expanded') toolbar.scrollTop = toolbar.scrollHeight;
    };
    if (transitions.length) Promise.allSettled(transitions.map(a => a.finished)).then(settle);
    else settle();
  }
  function onDockKey(event) {
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    const { items, toggle, slots, cols, toolbar, content } = dock;
    const expanded = content.dataset.liuliBottomNav === 'expanded';
    if (event.key === 'Escape' && expanded) {
      event.preventDefault();
      event.stopPropagation();
      setDockOpen(false);
      toggle.focus();
      return;
    }
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    const extra = expanded ? items.slice(slots) : [];
    const visible = [...extra, ...items.slice(0, slots)];
    if (!toggle.hidden) visible.push(toggle);
    let current = visible.findIndex(item => item.contains(event.target));
    if (current < 0 && event.target !== toolbar) return;
    event.preventDefault();
    event.stopPropagation();
    const split = extra.length;
    if (current < 0) current = split;
    let next = current;
    if (event.key === 'ArrowLeft') next--;
    if (event.key === 'ArrowRight') next++;
    if (event.key === 'ArrowUp' && expanded) {
      const previousRow = Math.floor((split - 1) / cols) * cols;
      next = current < split ? current - cols : Math.min(previousRow + current - split, split - 1);
    }
    if (event.key === 'ArrowDown' && current < split)
      next = current + cols < split ? current + cols : split + current % cols;
    if (visible[next]) navTarget(visible[next]).focus();
  }
  function bindDockClicks(toolbar, signal) {
    // QQ binds hover cards and tooltips to different descendants of each
    // shortcut. Stop their triggers before they reach the native handlers.
    // Normal clicks and drag gestures still belong to QQ.
    const onHover = event => {
      if (!event.buttons && event.target.closest?.('[data-liuli-nav-slot], .liuli-nav-expand'))
        event.stopPropagation();
    };
    for (const type of ['mouseenter', 'mouseover', 'mousemove', 'pointerenter', 'pointerover', 'pointermove'])
      toolbar.addEventListener(type, onHover, { capture: true, passive: true, signal });
  }
  // Primary navigation belongs to the main shell. The wide sidebar can be
  // floating or pinned and exists even when the classic dock is disabled.
  let pages = null;
  function syncMainPages(content, sidebar, wide) {
    if (pages && pages.content === content && pages.sidebar === sidebar && pages.wide === wide) return;
    pages?.dispose();
    pages = content && sidebar ? bindMainPages(content, sidebar, wide) : null;
  }
  function bindMainPages(content, sidebar, wide) {
    const view = () => {
      const panels = content.querySelectorAll(':scope > .container-content-view');
      if (panels.length < 2) return panels[0];
      return [...panels].find(el => !el.hidden && el.style.display !== 'none' && el.getClientRects().length);
    };
    const active = () => sidebar.querySelector('.sidebar__nav > .nav-item[aria-pressed="true"]');
    let page = view(), tab = active();
    const running = new Set();
    const stop = () => {
      for (const animation of running) animation.cancel();
      running.clear();
    };
    const play = (node, frames, duration) => {
      if (!node) return;
      const animation = window.LiuliMotion.play(node, frames, {
        duration, easing: 'cubic-bezier(.22, 1, .36, 1)'
      });
      if (!animation) return;
      running.add(animation);
      const release = () => running.delete(animation);
      animation.finished.then(release, release);
      return animation;
    };
    // QQ replaces the page and updates aria-pressed in either order. Pair the
    // two changes once, without watching lists, badges or repeated route events.
    function sync() {
      const next = active(), panel = view();
      if (!next || !panel) return;
      if (!page || !tab) { page = panel; tab = next; return; }
      if (panel === page || next === tab) return;
      const from = tab;
      page = panel;
      tab = next;
      const motion = window.LiuliMotion;
      if (!motion || motion.reduced || document.hidden || !content.isConnected ||
          navKey(norm(labelOf(from))) === navKey(norm(labelOf(next)))) return;
      // The wide rail follows its native vertical order. The classic grid
      // uses the configured display order, including folded shortcuts.
      const order = node => Number(node.style.getPropertyValue('--liuli-nav-order'));
      const backwards = wide ? !!(from.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_PRECEDING) :
        order(next) < order(from);
      const direction = backwards ? -1 : 1;
      const mask = next.querySelector('.tab-item-mask.is-active');
      const visible = node => node.dataset.liuliNavSlot === 'fixed' ||
        (node.dataset.liuliNavSlot === 'extra' && content.dataset.liuliBottomNav === 'expanded');
      const travel = mask && (wide || (visible(from) && visible(next)));
      const start = travel && from.querySelector('.tab-item-mask')?.getBoundingClientRect();
      const end = travel && next.getBoundingClientRect();
      stop();
      const card = panel.querySelector('.recent-contact, .contact-layout__left-area > .contact');
      if (wide) {
        // Move both columns as one, including content QQ mounts a frame later.
        // Fading the whole view would isolate every descendant backdrop filter.
        play(panel, [{ translate: '0 ' + direction * 32 + 'px' }, { translate: 'none' }], 300);
        const fade = [{ opacity: .38 }, { opacity: 1 }];
        const left = play(card, fade, 230);
        const main = panel.querySelector('.two-col-layout__main');
        // The empty contact and chat panels each contain nested .empty-panel
        // elements. Fade their outer surface once, just like a populated pane.
        const surfaces = '.chat-header, .chat-msg-area, .group-box, .profile__body, .sys-notify, .empty-profile, .empty-aio';
        const fadeRight = (late = false) => {
          const parts = main.querySelectorAll(surfaces);
          for (const part of parts) {
            const right = play(part, fade, 230);
            if (!late || !right) continue;
            // During the very first paint the left animation may still be
            // pending even though its element was mounted a frame earlier.
            const align = () => {
              if (running.has(right) && left.startTime != null) right.startTime = left.startTime;
            };
            if (left.startTime != null) align();
            else left.ready.then(align, () => {});
          }
          return parts.length > 0;
        };
        if (main && !fadeRight() && left && panel.matches('.contact-layout')) {
          // QQ may lazy-mount the first profile. Only watch the empty contact
          // pane, at most for this fade. Never observe the message list here.
          const pending = new MutationObserver(() => {
            if (!running.has(left) || fadeRight(true)) pending.disconnect();
          });
          pending.observe(main, { childList: true, subtree: true });
          const disconnect = () => pending.disconnect();
          left.finished.then(disconnect, disconnect);
        }
      } else {
        play(card || panel, [
          { translate: direction * 24 + 'px 0', opacity: .48 },
          { translate: 'none', opacity: 1 }
        ], 260);
      }
      if (start?.width && end?.width) {
        // Moving the native mask preserves QQ's icons, unread badges and hits.
        const x = start.left - end.left + (start.width - end.width) / 2;
        const y = start.top - end.top + (start.height - end.height) / 2;
        play(mask, [
          { translate: x + 'px ' + y + 'px', opacity: .22, pointerEvents: 'none' },
          { translate: 'none', pointerEvents: 'none' }
        ], 240);
      }
    }
    const observer = new MutationObserver(sync);
    observer.observe(content, { childList: true });
    observer.observe(sidebar, { subtree: true, attributes: true, attributeFilter: ['aria-pressed'] });
    // Also recheck cached panels when QQ flips their visibility in place.
    window.addEventListener('liuli-route', sync);
    return { content, sidebar, wide, dispose() {
      observer.disconnect();
      window.removeEventListener('liuli-route', sync);
      stop();
    } };
  }
  function mountDock(content, toolbar) {
    // The native navigation overflow menu is a direct child of body, outside
    // the grid. Give its CSS a cheap scope without watching the message tree.
    document.body.setAttribute('data-liuli-classic-dock', '');
    toolbar.setAttribute('data-liuli-nav-grid', '');
    const toggle = el('button', 'liuli-nav-expand');
    toggle.type = 'button';
    toggle.innerHTML = '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m4 12 6-6 6 6"/></svg>';
    toolbar.appendChild(toggle);
    const events = new AbortController();
    const capture = { signal: events.signal, capture: true };
    const resize = new ResizeObserver(() => applyNav());
    resize.observe(content);
    const changes = new MutationObserver(() => applyNav());
    changes.observe(toolbar, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-label', 'hidden'] });
    dock = { content, toolbar, toggle, events, resize, changes, items: [] };
    bindDockClicks(toolbar, events.signal);
    toolbar.addEventListener('contextmenu', event => {
      if (event.ctrlKey || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      openDockEditor();
    }, capture);
    toggle.addEventListener('click', () => {
      setDockOpen(content.dataset.liuliBottomNav !== 'expanded');
    }, { signal: events.signal });
    toolbar.addEventListener('keydown', onDockKey, capture);
    document.addEventListener('pointerdown', event => {
      if (content.dataset.liuliBottomNav === 'expanded' && !toolbar.contains(event.target)) setDockOpen(false);
    }, capture);
  }
  function updateDock(cfg, list, tools) {
    const shell = document.querySelector('.global-container');
    if (shell !== watchedShell) {
      watchedShell = shell;
      shellObserver.disconnect();
      if (shell) {
        shellObserver.observe(shell, { attributes: true, attributeFilter: ['class'], childList: true });
        shellObserver.observe(document.body, { attributes: true, attributeFilter: ['data-liuli-scope'] });
      }
    }
    const wide = !!shell?.classList.contains('container--wide');
    const classic = cfg.classicNavBottom && shell?.classList.contains('container--narrow');
    const main = document.body.dataset.liuliScope === 'main' && (wide || classic)
      ? shell.querySelector(':scope > .container-content') : null;
    const rail = main?.querySelector(':scope > .container-sidebar');
    syncMainPages(main, rail, wide);
    const content = classic ? main : null;
    const sidebar = classic ? rail : null;
    const toolbar = sidebar?.querySelector('.sidebar-wrapper') || sidebar?.querySelector('.sidebar-nav') || sidebar;
    if (dock && (dock.toolbar !== toolbar || !toolbar.contains(dock.toggle))) removeDock();
    const entries = toolbar ? list.filter(({ el }) => toolbar.contains(el) &&
      el.style.display !== 'none' && !el.closest('[hidden]')) : [];
    const keys = [...new Set(entries.map(entry => entry.key))];
    const capacity = toolbar ? Math.max(2, Math.floor((content.clientWidth - 24) / 40)) : Infinity;
    const { fixed, extra, cols } = dockPlan(cfg, keys, capacity);
    const ordered = [...fixed, ...extra];
    for (const { el, key } of list) {
      const hide = toolbar?.contains(el) ? cfg.classicNavHidden.includes(key) && !ordered.includes(key) :
        cfg.navHidden.includes(key);
      if (hide && el.dataset.liuliHide !== '1') el.dataset.liuliHide = '1';
      if (!hide && el.dataset.liuliHide) delete el.dataset.liuliHide;
    }
    if (!entries.length) return removeDock();
    if (!dock) mountDock(content, toolbar);
    const byKey = new Map(entries.map(entry => [entry.key, entry.el]));
    const items = ordered.map(key => byKey.get(key));
    for (const item of dock.items) if (!items.includes(item)) clearSlot(item);
    const slots = fixed.length;
    Object.assign(dock, { items, slots, cols });
    dock.toggle.toggleAttribute('hidden', !extra.length);
    if (toolbar.style.getPropertyValue('--liuli-nav-cols') !== String(cols))
      toolbar.style.setProperty('--liuli-nav-cols', cols);
    // Keep the same number of tracks in both states so Chromium can
    // interpolate their sizes. repeat() needs at least one zero-height track.
    const rows = String(Math.max(1, Math.ceil(extra.length / cols)));
    if (toolbar.style.getPropertyValue('--liuli-nav-extra-rows') !== rows)
      toolbar.style.setProperty('--liuli-nav-extra-rows', rows);
    items.forEach((item, i) => {
      const slot = i < slots ? 'fixed' : 'extra';
      if (item.dataset.liuliNavSlot !== slot) item.dataset.liuliNavSlot = slot;
      if (item.style.getPropertyValue('--liuli-nav-order') !== String(i))
        item.style.setProperty('--liuli-nav-order', i);
    });
    setDockOpen(content.dataset.liuliBottomNav === 'expanded', false);
    publishInventory(keys, capacity, tools);
  }
  function applyNav(cfg = loadLayout()) {
    const classic = cfg.classicNavBottom && document.body.dataset.liuliScope === 'main' &&
      document.querySelector('.global-container.container--narrow > .container-content > .container-sidebar');
    const choices = window.LiuliQQ?.classicDockTools?.(classic ? cfg.classicNavTools.map(k => k.slice(2)) : null) || [];
    const tools = choices.map(label => '下:' + navKey(norm(label)));
    const list = navEntries();
    if (!list.length) return updateDock(cfg, list, tools);
    rememberIcons('nav', list.map(({ key, el }) => [key, el.querySelector('.tab-item-img-normal svg') || el]));
    remember(
      'nav',
      list.map(x => x.key)
    );
    updateDock(cfg, list, tools);
  }
  let onBarChange = null;
  function applyAll() {
    try {
      const cfg = loadLayout();
      document.body.dataset.liuliInputLayout = cfg.inputLayout === 'native' ? 'native' : 'float';
      if (cfg.inputLayout === 'native') {
        document.querySelectorAll('.chat-func-bar.liuli-expanded').forEach(bar => bar.classList.remove('liuli-expanded'));
        document.querySelectorAll('.chat-input-area').forEach(area => area.style.removeProperty('z-index'));
        const overlay = document.getElementById('liuli-input-overlay');
        if (overlay) overlay.style.display = 'none';
        document.body.style.removeProperty('--liuli-bar-pad');
      }
      window.LiuliQQ?.sidebarShortcutLimit?.(cfg.unlockSidebarShortcuts === true);
      document.body.toggleAttribute('data-liuli-menu-compact', !!cfg.menuCompact);
      document.body.toggleAttribute('data-liuli-hide-edge-hints', cfg.edgeHints === false);
      const tb = cfg.titlebar === 'native' ? 'native' : 'float';
      if (document.body.dataset.liuliTb !== tb) document.body.dataset.liuliTb = tb;
      document.body.toggleAttribute('data-liuli-nav-pin', !!cfg.navPin);
      if (cfg.navPin && document.body.dataset.liuliRNav) delete document.body.dataset.liuliRNav;
      applyNav(cfg);
      /* #52：输入框按钮顺序/分界属于主窗口和独立聊天窗（#/chat）；
       * 迷你窗等其它非主窗口保留 QQ 原生工具栏，不套主窗的 order/显隐类。 */
      const llMainLike =
        document.body.dataset.liuliScope === 'main' ||
        (location.hash || '').indexOf('#/chat') === 0;
      if (llMainLike) applyBar();
      document.querySelectorAll('.q-context-menu.aio-right-click-menu').forEach(applyMenu);
      if (onBarChange) onBarChange();
    } catch (e) {}
  }
  function installLayout(barChanged) {
    onBarChange = barChanged;
    addEventListener('storage', e => {
      if (e.key === KEY) applyAll();
      if (e.key === KEY || e.key === DOCK_ITEMS) refreshEditors();
    });
    applyAll();
  }
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function iconBtn(svg, title) {
    const b = el('button', 'liuli-lo-btn');
    b.type = 'button';
    b.title = title;
    b.innerHTML = svg;
    return b;
  }
  function seg(host, label, pairs, cur, onPick) {
    const row = el('div', 'liuli-wp-fit liuli-mode-row');
    row.appendChild(el('span', '', label));
    const s = el('div', 'liuli-seg');
    s.setAttribute('role', 'group');
    s.setAttribute('aria-label', label);
    pairs.forEach(([v, t]) => {
      const b = el('button', 'liuli-seg__item' + (v === cur ? ' is-active' : ''), t);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(v === cur));
      b.addEventListener('click', () => {
        s.querySelectorAll('.liuli-seg__item').forEach(x => {
          x.classList.toggle('is-active', x === b);
          x.setAttribute('aria-pressed', String(x === b));
        });
        onPick(v);
      });
      s.appendChild(b);
    });
    row.appendChild(s);
    host.appendChild(row);
  }
  function sortList(host, items, opts) {
    const box = el('div', 'liuli-lo-list');
    box.setAttribute('role', 'list');
    box.dataset.iconKind = opts.iconKind || '';
    host.appendChild(box);
    const status = el('span', 'liuli-lo-status');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    host.appendChild(status);
    let dragging = null;
    function clearDrop() {
      box.querySelectorAll('.is-drop-before, .is-drop-after').forEach(row => row.classList.remove('is-drop-before', 'is-drop-after'));
    }
    function move(name, destination, focus) {
      const from = items.indexOf(name);
      if (from < 0 || from === destination) return;
      items.splice(destination, 0, items.splice(from, 1)[0]);
      opts.onChange(items, name, from, destination);
      draw();
      const row = [...box.querySelectorAll('.liuli-lo-row')].find(row => row.dataset.orderKey === name);
      if (focus) row?.querySelector('.liuli-lo-grip')?.focus({ preventScroll: true });
      status.textContent = (opts.nameOf ? opts.nameOf(name) : name) + '，第 ' + (destination + 1) + ' 项，共 ' + items.length + ' 项';
    }
    function draw() {
      box.innerHTML = '';
      if (!items.length) {
        box.appendChild(el('div', 'liuli-field__hint', opts.empty));
        return;
      }
      items.forEach((name, i) => {
        if (opts.divider && i === opts.divider())
          box.appendChild(el('div', 'liuli-lo-divider', opts.dividerText));
        const row = el('div', 'liuli-lo-row');
        row.dataset.orderKey = name;
        row.setAttribute('role', 'listitem');
        if (opts.isOff && opts.isOff(name)) row.classList.add('is-off');
        if (opts.sortable !== false) {
          const grip = iconBtn(ICON_GRIP, '拖动排序，或用 ↑ ↓ 键调整');
          grip.classList.add('liuli-lo-grip');
          grip.setAttribute('aria-label', '调整' + (opts.nameOf ? opts.nameOf(name) : name) + '顺序');
          grip.setAttribute('aria-keyshortcuts', 'ArrowUp ArrowDown');
          grip.addEventListener('keydown', event => {
            const destination = event.key === 'ArrowUp' ? i - 1 : event.key === 'ArrowDown' ? i + 1 : -1;
            if (destination >= 0 && destination < items.length) {
              event.preventDefault();
              move(name, destination, true);
            }
          });
          row.appendChild(grip);
          row.draggable = true;
          row.addEventListener('dragstart', event => {
            dragging = { name, destination: i };
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', name);
            row.classList.add('is-dragging');
          });
          row.addEventListener('dragover', event => {
            if (!dragging) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
            clearDrop();
            const after = event.clientY > row.getBoundingClientRect().top + row.getBoundingClientRect().height / 2;
            row.classList.add(after ? 'is-drop-after' : 'is-drop-before');
            const from = items.indexOf(dragging.name);
            const slot = i + Number(after);
            dragging.destination = Math.max(0, Math.min(items.length - 1, slot - Number(from < slot)));
          });
          row.addEventListener('drop', event => {
            if (!dragging) return;
            event.preventDefault();
            const { name, destination } = dragging;
            dragging = null;
            clearDrop();
            move(name, destination, false);
          });
          row.addEventListener('dragend', () => {
            dragging = null;
            clearDrop();
            row.classList.remove('is-dragging');
          });
        }
        const icon = el('span', 'liuli-lo-icon');
        icon.dataset.iconKey = (opts.iconKind || '') + ':' + name;
        icon.setAttribute('aria-hidden', 'true');
        row.appendChild(icon);
        row.appendChild(el('span', 'liuli-lo-name', opts.nameOf ? opts.nameOf(name) : name));
        opts.actions?.(row, name, draw);
        if (opts.toggle) {
          const off = opts.isOff(name);
          const t = iconBtn(off ? ICON_HIDE : ICON_SHOW, off ? '已隐藏，点击显示' : '点击隐藏');
          t.setAttribute('aria-label', (off ? '显示' : '隐藏') + (opts.nameOf ? opts.nameOf(name) : name));
          t.addEventListener('click', () => {
            opts.toggle(name);
            draw();
            box.querySelectorAll('.liuli-lo-row')[i]?.querySelector('.liuli-lo-btn:not(.liuli-lo-grip)')?.focus({ preventScroll: true });
          });
          row.appendChild(t);
        }
        box.appendChild(row);
      });
      if (opts.divider && opts.divider() >= items.length)
        box.appendChild(el('div', 'liuli-lo-divider', opts.dividerText));
      refreshIcons();
    }
    draw();
    return draw;
  }
  function openDockEditor() {
    if (!dock) return;
    if (dock.editor?.matches(':popover-open')) return;
    setDockOpen(false);
    const owner = dock;
    const panel = el('div', 'liuli-dock-popover');
    panel.popover = 'auto';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', '自定义底栏');
    const head = el('div', 'liuli-dock-head');
    const done = el('button', 'liuli-dock-done', '完成');
    done.type = 'button';
    done.onclick = () => panel.hidePopover();
    head.append(el('strong', '', '自定义底栏'), done);
    const options = el('div', 'liuli-nav-options');
    panel.append(head, options);
    document.body.appendChild(panel);
    owner.editor = panel;
    panel.addEventListener('toggle', event => {
      if (event.newState !== 'closed') return;
      if (owner.editor === panel) owner.editor = null;
      panel.remove();
    });
    bindDockEditor(options);
    panel.showPopover();
    done.focus({ preventScroll: true });
  }

  function bindDockEditor(host, onSync) {
    const render = () => {
      const cfg = loadLayout();
      onSync?.(cfg);
      host.replaceChildren();
      if (!cfg.classicNavBottom) return;
      const { keys, capacity, tools } = dockInventory();
      for (const key of cfg.classicNavTools) {
        if (tools.includes(key) && !keys.includes(key)) keys.push(key);
      }
      let plan = dockPlan(cfg, keys, capacity);
      const items = plan.ordered.slice();
      const fields = ['classicNavOrder', 'classicNavHidden', 'classicNavFolded', 'classicNavCount', 'classicNavTools'];
      function commit() {
        // Another QQ window may have changed unrelated settings meanwhile.
        const next = loadLayout();
        for (const field of fields) next[field] = cfg[field];
        plan = dockPlan(next, keys, capacity);
        saveLayout(next);
        onSync?.(next);
      }
      function saveOrder() {
        // Keep the settings of native actions which are temporarily absent.
        cfg.classicNavOrder = [...items, ...cfg.classicNavOrder.filter(k => !items.includes(k))];
        commit();
      }
      function place(key, mode) {
        cfg.classicNavHidden = cfg.classicNavHidden.filter(k => k !== key);
        cfg.classicNavFolded = cfg.classicNavFolded.filter(k => k !== key);
        if (mode === 'hidden') cfg.classicNavHidden.push(key);
        if (mode === 'extra') cfg.classicNavFolded.push(key);
        if (mode === 'fixed') {
          const fixed = dockPlan(cfg, keys, capacity).fixed;
          if (!fixed.includes(key)) {
            items.splice(items.indexOf(key), 1);
            items.splice(items.indexOf(fixed.at(-1)), 0, key);
          }
        }
        saveOrder();
      }
      seg(host, '底部常驻入口数', [3, 4, 5, 6].map(n => [n, String(n)]), cfg.classicNavCount, n => {
        cfg.classicNavCount = n;
        commit();
        draw();
      });
      const hint = el('div', 'liuli-field__hint liuli-dock-hint', '拖动或按 ↑ ↓ 排序，点箭头查看收起项。');
      host.appendChild(hint);
      const draw = sortList(host, items, {
        iconKind: 'nav',
        nameOf: dockName,
        empty: '打开 QQ 主窗口后即可选择底栏按钮。',
        isOff: key => !plan.fixed.includes(key) && !plan.extra.includes(key),
        onChange: (list, key, from, to) => {
          if (to < from && to <= items.indexOf(plan.fixed.at(-1)))
            cfg.classicNavFolded = cfg.classicNavFolded.filter(k => k !== key);
          saveOrder();
        },
        actions(row, key, redraw) {
          const mode = plan.fixed.includes(key) ? 'fixed' : plan.extra.includes(key) ? 'extra' : 'hidden';
          const name = dockName(key);
          const controls = el('div', 'liuli-dock-states');
          controls.setAttribute('role', 'group');
          controls.setAttribute('aria-label', name + '位置');
          for (const [state, label] of [['fixed','常驻'], ['extra','收起'], ['hidden','隐藏']]) {
            const button = el('button', '', label);
            button.type = 'button';
            button.dataset.dockState = state;
            button.setAttribute('aria-label', label + name);
            button.setAttribute('aria-pressed', String(state === mode));
            button.disabled = mode === 'fixed' && plan.fixed.length === 1 && state !== mode;
            if (button.disabled) button.title = '至少保留一个常驻入口';
            button.onclick = () => {
              // Explicitly choosing an auto-overflowed button keeps it folded
              // when a slot opens or the window becomes wider.
              if (mode === state && (mode !== 'extra' || cfg.classicNavFolded.includes(key))) return;
              place(key, state);
              redraw();
              const current = [...host.querySelectorAll('.liuli-lo-row')].find(n => n.dataset.orderKey === key);
              current?.querySelector('[data-dock-state="' + state + '"]')?.focus({ preventScroll: true });
              if (host.closest('.liuli-dock-popover')) current?.scrollIntoView({ block: 'nearest', container: 'nearest' });
            };
            controls.appendChild(button);
          }
          row.appendChild(controls);
        }
      });
      const available = tools.filter(key => !keys.includes(key));
      if (available.length) {
        const add = el('div', 'liuli-dock-add');
        add.appendChild(el('span', '', '添加快捷入口'));
        for (const key of available) {
          const button = el('button', '', '+ ' + key.slice(2));
          button.type = 'button';
          button.setAttribute('aria-label', '添加' + key.slice(2));
          button.onclick = () => {
            if (cfg.classicNavTools.includes(key)) return;
            cfg.classicNavTools.push(key);
            keys.push(key);
            items.push(key);
            place(key, 'fixed');
            if (button.isConnected) render();
          };
          add.appendChild(button);
        }
        host.appendChild(add);
      }
      const reset = el('button', 'liuli-field__hint liuli-lo-reset', '恢复底栏默认设置');
      reset.type = 'button';
      reset.onclick = () => {
        cfg.classicNavOrder = [];
        cfg.classicNavHidden = [];
        cfg.classicNavFolded = [];
        cfg.classicNavTools = [];
        cfg.classicNavCount = DEFAULTS.classicNavCount;
        commit();
        render();
      };
      host.appendChild(reset);
    };
    editors.set(host, render);
    render();
  }
  function buildLayoutControls(host) {
    const cfg = loadLayout();
    const seen = loadSeen();
    const save = () => saveLayout(cfg);
    function section(key, title) {
      const heading = el('div', 'liuli-panel__group', title);
      heading.dataset.liuliSectionKey = key;
      host.appendChild(heading);
    }
    section('window-controls', '窗口按钮');
    seg(
      host,
      '标题栏控件',
      [
        ['float', '悬浮'],
        ['native', '常驻（原版）']
      ],
      cfg.titlebar === 'native' ? 'native' : 'float',
      v => {
        cfg.titlebar = v;
        save();
      }
    );
    host.appendChild(
      el(
        'div',
        'liuli-field__hint',
        '仅效率模式生效。悬浮时头像和窗口按钮在顶边唤出，常驻时一直显示；经典模式始终使用 QQ 原生标题栏。'
      )
    );
    seg(host, '显示边缘提示标记', [['1', '开启'], ['0', '关闭']], cfg.edgeHints === false ? '0' : '1', value => {
      cfg.edgeHints = value === '1';
      save();
    });
    host.appendChild(el('div', 'liuli-field__hint', '只隐藏顶部短横线和左侧提示线，鼠标移到边缘仍可唤出控件。'));
    section('context-menu', '右键菜单');
    seg(
      host,
      '显示方式',
      [
        ['0', '图标 + 文字'],
        ['1', '只显示图标']
      ],
      cfg.menuCompact ? '1' : '0',
      v => {
        cfg.menuCompact = v === '1';
        save();
      }
    );
    host.appendChild(
      el(
        'div',
        'liuli-field__hint',
        '拖动条目调整顺序，也可聚焦拖动柄后按 ↑ ↓ 键。原图标和名单来自你右键过的消息，图片、文件等消息的菜单项会在使用后补齐。'
      )
    );
    const menuItems = mergedOrder(cfg.menuOrder || [], seen.menu);
    sortList(host, menuItems, {
      iconKind: 'menu',
      empty: '先在聊天里右键一条消息，菜单项就会出现在这里。',
      onChange: list => {
        cfg.menuOrder = list.slice();
        save();
      }
    });
    const resetMenu = el('div', 'liuli-field__hint liuli-lo-reset', '恢复默认顺序');
    resetMenu.addEventListener('click', () => {
      cfg.menuOrder = [];
      save();
      rebuild();
    });
    host.appendChild(resetMenu);
    section('input-layout', '输入框');
    seg(host, '输入框布局', [['float', 'TG'], ['native', '原版']], cfg.inputLayout === 'native' ? 'native' : 'float', value => {
      cfg.inputLayout = value;
      save();
    });
    host.appendChild(el('div', 'liuli-field__hint', '原版保留 QQ 的工具栏、编辑区、发送按钮和高度拖动；TG 使用随内容增高的单行输入卡及「更多」菜单。下方按钮数量和排序仅用于 TG 布局。'));
    section('input-buttons', '输入框按钮');
    const lay = barLayout();
    const barItems = lay.order.slice();
    if (!cfg.barOrder || !cfg.barOrder.length) cfg.barOrder = barItems.slice();
    const pinRow = el('div', 'liuli-wp-fit liuli-mode-row');
    pinRow.appendChild(el('span', '', '输入框里显示的按钮数'));
    const stepper = el('div', 'liuli-seg');
    const minus = el('button', 'liuli-seg__item', '−');
    const num = el('span', 'liuli-lo-num', '');
    const plus = el('button', 'liuli-seg__item', '+');
    [minus, plus].forEach(b => {
      b.type = 'button';
    });
    stepper.appendChild(minus);
    stepper.appendChild(num);
    stepper.appendChild(plus);
    pinRow.appendChild(stepper);
    host.appendChild(pinRow);
    host.appendChild(
      el(
        'div',
        'liuli-field__hint',
        '分界线上面的按钮放在输入框里，下面的收进「更多」。拖动条目跨过分界线即可交换位置，也可用 ↑ ↓ 键调整。'
      )
    );
    let pinned = lay.pinned.length;
    const drawBar = sortList(host, barItems, {
      iconKind: 'bar',
      empty: '先打开一个聊天，输入框的按钮就会出现在这里。',
      divider: () => pinned,
      dividerText: '以上在输入框 · 以下在「更多」',
      onChange: list => {
        cfg.barOrder = list.slice();
        save();
      }
    });
    const syncNum = () => {
      num.textContent = String(pinned);
      minus.disabled = pinned <= 0;
      plus.disabled = pinned >= Math.min(6, barItems.length);
    };
    minus.addEventListener('click', () => {
      if (pinned > 0) {
        pinned--;
        cfg.barPinned = pinned;
        save();
        syncNum();
        drawBar();
      }
    });
    plus.addEventListener('click', () => {
      if (pinned < Math.min(6, barItems.length)) {
        pinned++;
        cfg.barPinned = pinned;
        save();
        syncNum();
        drawBar();
      }
    });
    syncNum();
    const resetBar = el('div', 'liuli-field__hint liuli-lo-reset', '恢复默认');
    resetBar.addEventListener('click', () => {
      cfg.barOrder = [];
      cfg.barPinned = 1;
      save();
      rebuild();
    });
    host.appendChild(resetBar);
    section('sidebar', '左侧边栏');
    seg(host, '解除底部快捷入口数量限制', [['1', '开启'], ['0', '关闭']],
      cfg.unlockSidebarShortcuts ? '1' : '0', value => {
        cfg.unlockSidebarShortcuts = value === '1';
        save();
      });
    host.appendChild(el('div', 'liuli-field__hint', '开启后，在 QQ 底部「更多」中点固定图标，可同时保留多个原生入口；关闭后恢复 QQ 原来的数量。'));
    seg(
      host,
      '导航栏',
      [
        ['0', '自动隐藏'],
        ['1', '固定']
      ],
      cfg.navPin ? '1' : '0',
      v => {
        cfg.navPin = v === '1';
        save();
      }
    );
    host.appendChild(
      el(
        'div',
        'liuli-field__hint',
        '仅效率模式生效。固定时导航栏独立占位；自动隐藏时从左边缘唤出。'
      )
    );
    host.appendChild(el('div', 'liuli-field__hint', '点击眼睛显示或隐藏左侧导航按钮。经典底栏可单独设置。'));
    sortList(host, seen.nav.slice(), {
      iconKind: 'nav',
      sortable: false,
      empty: '主界面打开后，导航按钮就会出现在这里。',
      nameOf: navName,
      isOff: key => cfg.navHidden.includes(key),
      toggle: key => {
        if (cfg.navHidden.includes(key)) cfg.navHidden = cfg.navHidden.filter(k => k !== key);
        else cfg.navHidden.push(key);
        save();
      }
    });
    section('classic-dock', '经典底栏');
    const navOptions = el('div', 'liuli-nav-options');
    seg(host, '经典模式导航栏', [['bottom', '底部'], ['native', '左侧（原版）']],
      cfg.classicNavBottom ? 'bottom' : 'native', value => {
        cfg.classicNavBottom = value === 'bottom';
        save();
        editors.get(navOptions)();
      });
    host.appendChild(el('div', 'liuli-field__hint', 'QQ 经典模式默认使用底栏。右键底栏即可自定义按钮，效率模式不受影响。'));
    host.appendChild(navOptions);
    bindDockEditor(navOptions, next => Object.assign(cfg, next));
    function rebuild() {
      host.innerHTML = '';
      buildLayoutControls(host);
    }
  }
  function buildLayoutSection(host) {
    const box = el('div', 'liuli-lo');
    host.appendChild(box);
    buildLayoutControls(box);
  }
  window.LiuliLayout = {
    loadLayout,
    mergedOrder,
    applyMenu,
    barLayout,
    applyBar,
    nativeBarItem,
    navName,
    applyNav,
    applyAll,
    installLayout,
    buildLayoutControls,
    buildLayoutSection
  };
})();
