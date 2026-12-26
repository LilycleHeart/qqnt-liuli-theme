// Presentation primitives shared by the three wallpaper sources. All drawing
// data is local; user filenames and addresses never enter the SVG markup.
(() => {
  'use strict';
  const paths = {
    layers: '<path d="m12 3 10 5-10 5L2 8Zm-10 9 10 5 10-5M2 16l10 5 10-5"/>',
    search: '<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
    blend: '<circle cx="9" cy="12" r="6.5"/><circle cx="15" cy="12" r="6.5"/>',
    chat: '<path d="M3 6.5A3.5 3.5 0 0 1 6.5 3.5h11A3.5 3.5 0 0 1 21 7v7a3.5 3.5 0 0 1-3.5 3.5h-7L5 21v-3.8A3.5 3.5 0 0 1 3 14ZM7.5 9h9m-9 4H13"/>',
    size: '<path d="M3 6h10m-5 0v13m-3 0h6m2-7h8m-4 0v7m-2 0h4"/>',
    shadow: '<path d="M3 19l6-14 6 14M5 15h8m0-10 7 14h-2"/>',
    mountain: '<path d="m2 19 8-14 8 14Zm13-5 3-5 5 10h-5M6 12h8"/>',
    heart: '<path d="M12 20.7 4.1 13a5.9 5.9 0 0 1 8-8.4A5.9 5.9 0 0 1 20 13Z"/>',
    folder: '<path d="M3 8V5a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM3 9h18"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
    collection: '<rect x="5.5" y="7" width="16" height="14" rx="2.5"/><path d="M18 3H5a3 3 0 0 0-3 3v10m4 1 5-5 5 5 2-2 3 3"/><circle cx="17" cy="11" r="1"/>',
    queue: '<path d="M3 5h17M3 11h10M3 17h8M16 13l6 4-6 4Z"/>',
    list: '<path d="M3 5h1m4 0h13M3 12h1m4 0h13M3 19h1m4 0h13"/>',
    previous: '<path d="M20 12H4m6-6-6 6 6 6"/>',
    up: '<path d="m6 14 6-6 6 6"/>',
    play: '<path d="M6 4v16l14-8Z" fill="currentColor"/>',
    sort: '<path d="M4 6h16M4 12h11M4 18h6"/>',
    playRules: '<rect x="2" y="3" width="20" height="15" rx="3"/><path d="m10 7 5 3.5-5 3.5Z" fill="currentColor"/><path d="M8 21h8"/>',
    focusApp: '<rect x="3" y="3" width="17" height="14" rx="2"/><path d="M3 7h17M11 11l4 10 1.5-4.5L21 15Z" fill="var(--wp-plate)"/>',
    maximizeApp: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M3 8h18"/>',
    minimizeApp: '<path d="M4 20h16M12 4v11m-5-5 5 5 5-5"/>',
    sound: '<path d="M3 9h4l5-4v14l-5-4H3ZM16 8q4 4 0 8M19 5q6 7 0 14"/>',
    sleep: '<path d="M20.5 13A8.6 8.6 0 1 1 11 3.5 7 7 0 0 0 20.5 13Z"/><path d="M18 2v6m-3-3h6"/>',
    scrollList: '<path d="M3 6h10M3 12h10M3 18h10M19 5v14m-3-3 3 3 3-3M16 8l3-3 3 3"/>',
    apps: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><path d="M17.5 14v7M14 17.5h7"/>',
    edit: '<path d="m4 16-1 5 5-1L21 7l-4-4ZM14 6l4 4"/>',
    look: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17a8.5 8.5 0 0 0 0-17Z" fill="currentColor" stroke="none"/>',
    wallpaper: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m4 17 4-4 3 3 5-6 5 6"/>',
    color: '<path d="M12 3a9 9 0 1 0 0 18c2 0 2.2-1.5 1.4-3-.9-1.8.3-3 2-3H18c5 0 4.2-12-6-12Z"/><g stroke-width="2.8"><path d="M7 12h.1m2-4h.1m4-1h.1m3.6 3h.1"/></g>',
    layout: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 9h18M9 9v11"/>',
    text: '<path d="M3 7V5h12v2M9 5v14m-3 0h6m2-6v-2h7v2m-3.5-2v8m-2 0h4"/>',
    diag: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
    import: '<path d="M12 15V3m-5 5 5-5 5 5M4 14v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
    remove: '<path d="M4 6h16M9 6V3h6v3m3 0-1 13a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L6 6m4 4v7m4-7v7"/>',
    crop: '<path d="M6 3v14a1 1 0 0 0 1 1h14M3 6h14a1 1 0 0 1 1 1v14"/>',
    reset: '<path d="M4 4v6h6M4 10a8.2 8.2 0 1 1 .8 6"/>',
    expand: '<path d="M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5"/>',
    cover: '<path d="M3 9V5h4m10 0h4v4M3 15v4h4m10 0h4v-4"/><rect x="7" y="8" width="10" height="8" rx="1"/>',
    contain: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 15 5-5 4 4 2-2 7 6"/>',
    stretch: '<path d="M3 5v14M21 5v14M6 12h12m-9-3-3 3 3 3m6-6 3 3-3 3"/>',
    sync: '<path d="M20 10a8 8 0 0 0-14-3L4 9m0-5v5h5m-5 5a8 8 0 0 0 14 3l2-2m0 5v-5h-5"/>',
    shuffle: '<path d="M3 6h2c6 0 7 12 13 12h3m-3-3 3 3-3 3M3 18h2c2 0 3.5-1.5 5-4m4-5c1-2 2.5-3 4-3h3m-3-3 3 3-3 3"/>',
    detect: '<circle cx="11" cy="11" r="7.5"/><path d="m16.5 16.5 4 4M11 8v6m-3-3h6"/>',
    monitor: '<rect x="2" y="4" width="20" height="13" rx="2.5"/><path d="M12 17v3m-4 0h8"/>',
    engine: '<rect x="2" y="3.5" width="20" height="14.5" rx="3"/><circle cx="12" cy="10.75" r="3.2"/><path d="M12 6v1m0 7.5v1M7.25 10.75h1m7.5 0h1M8.6 7.35l.8.8m5.2 5.2.8.8m0-6.8-.8.8m-5.2 5.2-.8.8M8 21h8m-4-3v3"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>',
    globe: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
    check: '<path d="m5 12 4 4 10-10" stroke-width="2.6"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    next: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
    plus: '<path d="M5 12h14M12 5v14"/>',
    minus: '<path d="M5 12h14"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.5"/>',
    close: '<path d="m6 6 12 12M6 18 18 6"/>',
    video: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="m10 8 6 4-6 4Z" fill="currentColor" stroke="none"/>'
  };
  function icon(key, size = 16) {
    return '<svg aria-hidden="true" focusable="false" class="liuli-wui-icon" width="' + size +
      '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" ' +
      'stroke-linecap="round" stroke-linejoin="round">' + paths[key] + '</svg>';
  }
  function button(node, glyph, label, compact = false) {
    node.innerHTML = icon(glyph);
    if (compact) {
      node.setAttribute('aria-label', label);
      node.title = label;
    } else node.append(document.createTextNode(label));
  }

  let sequence = 0;
  function landscape() {
    const id = 'llwp-art-' + ++sequence;
    return '<svg class="liuli-wui-landscape" aria-hidden="true" viewBox="0 0 400 240" preserveAspectRatio="xMidYMid slice">' +
      '<defs><linearGradient id="' + id + '" x2="0" y2="1"><stop stop-color="var(--wp-sky)"/>' +
      '<stop offset=".52" stop-color="var(--wp-horizon)"/><stop offset="1" stop-color="var(--wp-lake)"/></linearGradient>' +
      '<linearGradient id="' + id + '-water" x2="0" y2="1"><stop stop-color="var(--wp-horizon)"/>' +
      '<stop offset="1" stop-color="var(--wp-lake)"/></linearGradient></defs>' +
      '<path fill="url(#' + id + ')" d="M0 0h400v240H0Z"/>' +
      '<circle cx="280" cy="76" r="53" fill="#fff2c8" opacity=".12"/>' +
      '<circle cx="280" cy="76" r="33" fill="#fff2d9"/>' +
      '<path fill="var(--wp-far)" d="M0 116 30 98 68 110 120 82 137 89 198 44 253 96 266 90 282 101 304 93 327 82 387 101 400 96V180H0Z"/>' +
      '<path fill="#fff" opacity=".72" d="m145 83 53-39 43 41-37-23-9 7-6-3-10 10 6-15z"/>' +
      '<path fill="var(--wp-mid)" d="M0 51 56 72 75 87 96 81 144 120 202 105 222 110 268 138 328 95 358 107 400 89V175H0Z"/>' +
      '<path fill="var(--wp-near)" opacity=".74" d="M0 138 54 112 118 131 164 125 225 150 291 139 327 119 400 100V190H0Z"/>' +
      '<path fill="url(#' + id + '-water)" d="M0 149h400v91H0Z"/>' +
      '<path stroke="#fff9e6" stroke-width="2.8" stroke-linecap="round" opacity=".8" d="M274 153h13m-23 5h37m-21 6h17m-37 7h26m-46 11h43m-17 10h62M87 177h37m30-13h44m-26 36h38"/>' +
      '<path fill="var(--wp-near)" d="M400 116 351 130 321 145 297 151 354 154 372 162 400 166ZM0 98 54 121 71 133 126 147 137 154 197 163 135 169 90 165 0 183Z"/>' +
      '<g fill="var(--wp-fore)"><path d="M0 152 64 174 104 194 175 214 126 215 74 232 219 240H0ZM400 178 363 205 337 208 303 226 228 240h172Z"/>' +
      [8,26,48,65,84,105,318,348,363,387,400].map((x,i) => {
        const h = [94,66,112,77,58,32,33,42,71,58,105][i], y = x < 180 ? 155 + x*.42 : 184 + (400-x)*.47;
        return '<path transform="translate(' + x + ' ' + y + ') scale(' + h/100 + ')" d="M0-100-10-67-5-68-18-39-10-41-26-6-3-9-3 10H3V-9L26-6 10-41 18-39 5-68 10-67Z"/>';
      }).join('') + '</g><g fill="none" stroke="var(--wp-near)" stroke-width="2" stroke-linecap="round">' +
      '<path d="M83 49q8 0 10 6 2-7 10-9m-1-13q5 0 7 4 1-5 7-6m6 22q4 0 6 4 2-5 7-6"/></g></svg>';
  }

  function sourceArt(source) {
    const picture = '<rect x="9" y="6" width="42" height="26" rx="4" fill="currentColor" opacity=".16"/>' +
      '<circle cx="39" cy="14" r="3.6" fill="currentColor" opacity=".72"/>' +
      '<path d="M9 26 21 14 33 26 40 20 51 27V29Q51 32 47 32H13Q9 32 9 28Z" fill="currentColor" opacity=".62"/>';
    const shape = source === 'current' ? picture +
      '<path d="M22 38h16M30 32v6" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>' +
      '<rect x="9" y="6" width="42" height="26" rx="4" stroke="currentColor" stroke-width="2.4"/>' :
      source === 'playlist' ?
      '<rect x="8" y="7" width="32" height="25" rx="4" transform="rotate(-14 24 20)" fill="currentColor" opacity=".28"/>' +
      '<rect x="16" y="7" width="32" height="25" rx="4" fill="currentColor" opacity=".5"/>' +
      '<g transform="rotate(9 36 23)"><rect x="20" y="11" width="34" height="26" rx="4" fill="currentColor"/>' +
      '<path fill="var(--wp-plate)" d="M33 18.8a1 1 0 0 1 1.5-.9l9 5.2a1 1 0 0 1 0 1.8l-9 5.2a1 1 0 0 1-1.5-.9Z"/></g>' :
      '<g fill="currentColor"><rect x="11" y="5" width="17" height="20" rx="3.3" opacity=".92"/>' +
      '<rect x="32" y="5" width="17" height="10" rx="3.3" opacity=".48"/>' +
      '<rect x="32" y="19" width="17" height="18" rx="3.3" opacity=".76"/>' +
      '<rect x="11" y="29" width="17" height="8" rx="3.3" opacity=".32"/></g>';
    return '<svg class="liuli-we-art" width="56" height="40" viewBox="0 0 60 42" aria-hidden="true" fill="none">' + shape + '</svg>';
  }

  // Native keyboard and screen reader semantics under a common visual switch.
  function switchMarkup(label) {
    return '<label class="liuli-wui-switch"><input type="checkbox" aria-label="' + label + '">' +
      '<span class="liuli-wui-track" aria-hidden="true"></span></label>';
  }
  function intervalMarkup(label) {
    return '<div class="liuli-wui-stepper">' +
      '<button type="button" aria-label="减少间隔" data-step="-1">' + icon('minus', 14) + '</button>' +
      '<input type="number" aria-label="' + label + '" min="1" max="10080" step="1" inputmode="numeric">' +
      '<span>分钟</span><button type="button" aria-label="增加间隔" data-step="1">' + icon('plus', 14) + '</button></div>';
  }
  function bindStepper(root) {
    const input = root.querySelector('input[type="number"]');
    const steps = [1, 5, 10, 15, 30, 60, 120, 240, 480, 720, 1440, 2880, 4320, 10080];
    const buttons = [...root.querySelectorAll('button[data-step]')];
    const refresh = () => {
      buttons[0].disabled = input.disabled || input.valueAsNumber <= 1;
      buttons[1].disabled = input.disabled || input.valueAsNumber >= 10080;
    };
    for (const btn of buttons) btn.addEventListener('click', () => {
      if (input.disabled) return;
      const n = input.valueAsNumber;
      const value = btn.dataset.step === '1' ? steps.find(v => v > n) : steps.findLast(v => v < n);
      input.value = String(value ?? 1);
      input.dispatchEvent(new Event('change', { bubbles:true }));
      refresh();
    });
    input.addEventListener('input', refresh);
    return refresh;
  }
  window.LiuliWallpaperUI = {icon, button, landscape, sourceArt, switchMarkup, intervalMarkup, bindStepper};
})();
