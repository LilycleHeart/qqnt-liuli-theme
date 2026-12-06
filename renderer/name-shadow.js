(() => {
  const ranges = {
    opacity: { min: 0, max: 100, step: 1, value: 55 },
    blur: { min: 0, max: 12, step: 0.5, value: 3 },
    angle: { min: 0, max: 360, step: 5, value: 45 },
    distance: { min: 0, max: 8, step: 0.5, value: 1.5 }
  };
  const settingsKeys = {
    mode: 'nameShadowMode',
    colorMode: 'nameShadowColorMode',
    color: 'nameShadowColor',
    opacity: 'nameShadowOpacity',
    blur: 'nameShadowBlur',
    angle: 'nameShadowAngle',
    distance: 'nameShadowDistance'
  };

  function normalize(raw = {}) {
    const { mode, colorMode, color } = raw;
    const shadow = {
      mode: ['custom', 'off'].includes(mode) ? mode : 'default',
      colorMode: colorMode === 'custom' ? 'custom' : 'auto',
      color: typeof color === 'string' && /^#[a-f\d]{6}$/i.test(color.trim())
        ? color.trim().toLowerCase() : '#000000'
    };
    for (const [key, { min, max, step, value }] of Object.entries(ranges)) {
      const input = raw[key];
      const number = typeof input === 'number' || (typeof input === 'string' && input.trim())
        ? Number(input) : NaN;
      shadow[key] = Number.isFinite(number)
        ? Math.round(Math.max(min, Math.min(max, number)) / step) * step : value;
    }
    return shadow;
  }

  function fromSettings(settings) {
    return Object.fromEntries(Object.entries(settingsKeys).map(([key, setting]) => [key, settings[setting]]));
  }

  function toSettings(raw) {
    const shadow = normalize(raw);
    return Object.fromEntries(Object.entries(settingsKeys).map(([key, setting]) => [setting, shadow[key]]));
  }

  function toCss(raw, { chatStyle, dark } = {}) {
    const { mode, colorMode, color, opacity, blur, angle, distance } = normalize(raw);
    if (mode === 'default') return '';
    if (mode === 'off' || opacity === 0) return 'none';
    const radians = angle * Math.PI / 180;
    const offsetX = Math.round(distance * Math.cos(radians) * 100) / 100;
    const offsetY = Math.round(distance * Math.sin(radians) * 100) / 100;
    const rgb = colorMode === 'custom'
      ? [1, 3, 5].map(start => parseInt(color.slice(start, start + 2), 16)).join(', ')
      : chatStyle === 'classic' || dark ? '0, 0, 0' : 'var(--ll-halo-rgb, 255, 255, 255)';
    return `${offsetX}px ${offsetY}px ${blur}px rgba(${rgb}, ${opacity / 100})`;
  }

  const api = { normalize, fromSettings, toSettings, toCss, settingsKeys, ranges };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.__liuliNameShadow = api;
})();
