// Keep a detached QQ chat's currently mounted rows in view while the next
// virtual window is being built. QQ still owns row identity and scroll position.
(() => {
  'use strict';
  const key = '__liuliHistoryWindow';
  window[key]?.dispose?.();
  if (!window.ResizeObserver || !window.MutationObserver ||
      !window.CSS?.supports('bottom', 'calc(100% - attr(data-ll-hw-rows px))')) return;

  const selector = '.chat-msg-area .chat-msg-area__vlist > #ml-root > .virtual-scroll-area > .ml-list';
  const head = 'data-ll-hw-head', tail = 'data-ll-hw-tail', rows = 'data-ll-hw-rows';
  let binding = null, disposed = false;

  function pixels(value) {
    return /^-?\d+(?:\.\d+)?px$/.test(value) ? parseFloat(value) : NaN;
  }

  function bind(list, spacer) {
    const scroller = spacer.parentElement;
    let height = 0, viewport = 0, active = true;
    function write(node, name, value) {
      const text = value ? String(value) : null;
      if (node.getAttribute(name) === text) return;
      if (text === null) node.removeAttribute(name);
      else node.setAttribute(name, text);
    }
    function project(above, below, visible) {
      // Keep these values local. Changing an inherited custom property here
      // would invalidate styles throughout every mounted message.
      for (const node of [spacer, list]) {
        write(node, head, above);
        write(node, tail, below);
      }
      write(list, rows, visible);
    }
    function update() {
      if (!active) return;
      const above = pixels(list.style.paddingTop || '0px');
      const below = pixels(list.style.paddingBottom || '0px');
      if (!height || !viewport || !(above >= 0 && below >= 0) || !(above || below))
        return project(0, 0, 0);

      // QQ grows the list before committing its new reverse scroll limit
      // (the inline bottom inset). At that limit the mounted band starts at
      // viewport - below - height - bottom. Keep any not-yet-committed part
      // above the viewport until QQ catches up, without changing scrollTop.
      let available = height;
      const bottom = pixels(list.style.bottom);
      if (above && bottom < 0 && height > viewport)
        available = Math.min(height, Math.max(viewport, viewport - below - bottom));
      project(above + (height - available), below, available);
    }
    // The content box already excludes QQ's two virtual paddings. This also
    // handles late media, hidden rows and replacements of equal total height.
    const resize = new ResizeObserver(entries => {
      for (const entry of entries) {
        if (entry.target === scroller) viewport = entry.contentRect.height;
        else height = entry.contentRect.height;
      }
      update();
    });
    const projection = new MutationObserver(update);
    resize.observe(list);
    resize.observe(scroller);
    projection.observe(list, { attributes: true, attributeFilter: ['style'] });
    return { list, spacer, scroller, dispose() {
      active = false;
      resize.disconnect();
      projection.disconnect();
      project(0, 0, 0);
    } };
  }

  // A pooled window can change its hash without changing liuliScope. Watch
  // the route markers after their writer has run, not the earlier route event.
  const route = new MutationObserver(refresh);
  const structure = new MutationObserver(refresh);
  function refresh() {
    if (disposed) return;
    const body = document.body;
    const enabled = body.dataset.liuliScope === 'aux' && !body.hasAttribute('data-liuli-suspended') &&
      body.dataset.hash?.split(/[?&]/, 1)[0] === '#/chat';
    const list = enabled ? document.querySelector(selector) : null;
    const spacer = list?.parentElement;
    const next = spacer?.style.height === '300000px' ? list : null;
    structure.disconnect();
    if (list) {
      // Watch the shell, not the subtree of every message. Keep watching the
      // spacer even when QQ replaces the sentinel with a different height.
      structure.observe(spacer, { childList: true, attributes: true, attributeFilter: ['style'] });
      for (let n = spacer.parentElement; n && n !== document.documentElement; n = n.parentElement)
        structure.observe(n, { childList: true });
    } else if (enabled) {
      // The old list may be removed one task before the next one is mounted.
      structure.observe(document.body, { childList: true, subtree: true });
    }
    if (binding && binding.list === next && binding.spacer === spacer && binding.scroller === spacer.parentElement) return;
    binding?.dispose();
    binding = next ? bind(next, spacer) : null;
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    route.disconnect();
    structure.disconnect();
    binding?.dispose();
    binding = null;
    window.removeEventListener('pagehide', dispose);
    if (window[key] === api) delete window[key];
  }
  const api = { refresh, dispose };
  window[key] = api;
  route.observe(document.body, {
    attributes: true, attributeFilter: ['data-hash', 'data-liuli-scope', 'data-liuli-suspended']
  });
  window.addEventListener('pagehide', dispose, { once: true });
  refresh();
})();
