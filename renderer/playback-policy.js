(() => {
  'use strict';

  const MAX_RULES = 32;
  const DEFAULTS = {
    focus: 'play', maximized: 'monitor', fullscreen: 'pause',
    audio: 'play', sleep: 'stop', hidden: 'pause'
  };
  const foreground = ['focus', 'maximized', 'fullscreen'];
  const validAction = (when, action) => action === 'play' || action === 'pause' || action === 'stop' ||
    (action === 'monitor' && foreground.includes(when));

  // Store a basename only. Never turn a user rule into a file path or pattern.
  function normalizeApp(input) {
    if (typeof input !== 'string' || /[<>:"/\\|?*\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/.test(input))
      return '';
    const stem = input.trim().toLowerCase().replace(/\.exe$/, '');
    if (!stem || stem.length > 251 || /[.\s]$/.test(stem) ||
        /^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[1-9¹²³])\s*(?:\.|$)/.test(stem)) return '';
    return stem + '.exe';
  }

  function normalize(input) {
    const config = { ...DEFAULTS, scroll: input?.scroll !== false, rules: [] };
    for (const key of Object.keys(DEFAULTS)) {
      if (validAction(key, input?.[key])) config[key] = input[key];
    }
    if (!Array.isArray(input?.rules)) return config;
    const seen = new Set();
    for (const row of input.rules) {
      const when = row?.when;
      if (when !== 'audio' && !foreground.includes(when)) continue;
      const app = normalizeApp(row.app);
      if (!app || !validAction(when, row.action)) continue;
      const key = when + ':' + app;
      if (seen.has(key)) continue;
      seen.add(key);
      config.rules.push({ app, when, action: row.action });
      if (config.rules.length === MAX_RULES) break;
    }
    return config;
  }

  // Normalize settings once when they change. Samples carry only matching
  // executable names, and the renderer never needs to inspect processes.
  function decide(config, sample) {
    const result = { action: 'play', scroll: config?.scroll !== false, reason: 'none', rule: false };
    const rules = Array.isArray(config?.rules) ? config.rules : [];
    function match(when, name) {
      if (!rules.length || !name) return null;
      const app = normalizeApp(name);
      if (!app) return null;
      let fallback = null;
      for (let i = 0; i < rules.length && i < MAX_RULES; i++) {
        const row = rules[i];
        if (row?.app !== app || !validAction(row.when, row.action)) continue;
        if (row.when === when) return row;
        if (!fallback && when !== 'audio' && row.when === 'focus') fallback = row;
      }
      return fallback;
    }

    // A frame belongs to one foreground condition. Independent causes combine
    // by severity. Equal actions retain the first (most informative) reason.
    function consider(when, rule) {
      let action = rule?.action ?? config?.[when];
      if (!validAction(when, action)) action = DEFAULTS[when];
      if (action === 'monitor') action = sample.sameMonitor === true ? 'pause' : 'play';
      if (action === 'play' || result.action === 'stop' || result.action === action) return;
      result.action = action;
      result.reason = when;
      result.rule = !!rule;
    }
    if (sample?.sleeping === true) consider('sleep');
    if (sample?.hidden === true) consider('hidden');
    if (sample?.external === true) {
      const when = sample.fullscreen === true ? 'fullscreen' : sample.maximized === true ? 'maximized' : 'focus';
      consider(when, match(when, sample.app));
    }
    if (sample?.audio === true) {
      const apps = Array.isArray(sample.audioApps) ? sample.audioApps : [];
      // A named exception must not mask another application's audio.
      if (!apps.length || sample.otherAudio === true) consider('audio');
      for (const app of apps) consider('audio', match('audio', app));
    }
    return result;
  }

  window.LiuliPlaybackPolicy = Object.freeze({ normalize, decide, normalizeApp, MAX_RULES });
})();
