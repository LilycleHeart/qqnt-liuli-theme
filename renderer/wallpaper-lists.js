// Lists hold stable media references only. File/blob lifecycle belongs to the
// library. Removing a list must never delete its wallpapers or other lists.
(() => {
  'use strict';
  const KEY = 'liuli-dsh-wallpaper-lists';
  const FAVORITES = 'favorites';
  const HISTORY_LIMIT = 256;
  const fields = ['title', 'fit', 'area', 'brightness', 'blur', 'saturation', 'speed'];
  const listeners = new Set();
  const empty = () => ({ lists: [], favorites: [], custom: {} });
  const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
  const text = value => typeof value === 'string' ? value.trim() : '';
  const array = value => Array.isArray(value) ? value : [];
  const asKey = value => typeof value === 'string' && /^(?:local|we):[a-f0-9]{64}$/i.test(value)
    ? value.toLowerCase() : '';
  const unique = values => [...new Set(values.filter(Boolean))];

  function requireKey(value) {
    const key = asKey(value);
    if (!key) throw new Error('壁纸标识无效，请重新选择');
    return key;
  }

  function customValue(name, value) {
    if (name === 'title') return text(value) || undefined;
    if (name === 'fit') return ['cover', 'contain', 'stretch'].includes(value) ? value : undefined;
    if (name === 'area') {
      if (value === null) return null;
      if (!object(value)) return;
      const { x, y, w, h } = value;
      if ([x, y, w, h].every(Number.isFinite) && x >= 0 && y >= 0 && w > 0 && h > 0 &&
          x + w <= 1 + Number.EPSILON && y + h <= 1 + Number.EPSILON) return { x, y, w, h };
      return;
    }
    if (name === 'speed') return Number.isFinite(value) && value >= 0.5 && value <= 2 ? value : undefined;
    if (!Number.isInteger(value)) return;
    if ((name === 'brightness' && value >= 50 && value <= 150) ||
        (name === 'blur' && value >= 0 && value <= 24) ||
        (name === 'saturation' && value >= 0 && value <= 200)) return value;
  }

  function customFields(input, strict) {
    const result = {};
    if (object(input)) {
      for (const name of fields) {
        if (!Object.hasOwn(input, name)) continue;
        const value = customValue(name, input[name]);
        if (value === undefined) {
          if (strict) throw new Error('壁纸设置超出范围或格式无效');
        } else result[name] = value;
      }
    }
    if (strict && !Object.keys(result).length) throw new Error('没有有效的壁纸设置');
    return result;
  }

  function parse(raw) {
    if (raw === null) return empty();
    const data = JSON.parse(raw);
    if (!object(data) || (data.lists != null && !Array.isArray(data.lists)) ||
        (data.favorites != null && !Array.isArray(data.favorites)) ||
        (data.custom != null && !object(data.custom))) throw new Error('格式无效');
    const result = empty();
    const ids = new Set([FAVORITES]);
    for (const row of array(data.lists)) {
      const id = text(row?.id), title = text(row?.title);
      if (!id || !title || ids.has(id)) continue;
      ids.add(id);
      result.lists.push({ id, title, items: unique(array(row.items).map(asKey)) });
    }
    result.favorites = unique(array(data.favorites).map(asKey));
    for (const [name, value] of Object.entries(data.custom || {})) {
      const key = asKey(name);
      if (!key) continue;
      const prefs = customFields(value, false);
      if (Object.keys(prefs).length) result.custom[key] = prefs;
    }
    return result;
  }

  function read() {
    try { return parse(localStorage.getItem(KEY)); } catch { return empty(); }
  }
  function announce() {
    for (const fn of [...listeners]) {
      try { fn(read()); } catch { /* A stale view cannot undo an already saved edit. */ }
    }
  }
  function changed(event) {
    if (event.key === KEY || event.key === null) announce();
  }
  function subscribe(fn) {
    if (typeof fn !== 'function') throw new Error('请提供列表更新回调');
    if (!listeners.size) window.addEventListener('storage', changed);
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
      if (!listeners.size) window.removeEventListener('storage', changed);
    };
  }

  // Never turn an unreadable settings record into a new empty one on write.
  function edit(mutate) {
    let raw, data;
    try {
      raw = localStorage.getItem(KEY);
      data = parse(raw);
    } catch { throw new Error('无法读取已保存的壁纸列表，未覆盖原数据'); }
    const before = JSON.stringify(data);
    mutate(data);
    const next = JSON.stringify(data);
    if (before === next) return false;
    try {
      if (localStorage.getItem(KEY) !== raw) throw new Error();
      localStorage.setItem(KEY, next);
    } catch { throw new Error('无法保存壁纸列表，请检查存储空间或刷新后重试'); }
    announce();
    return true;
  }
  function getList(data, id) {
    const found = data.lists.find(row => row.id === id);
    if (!found) throw new Error('找不到该播放列表，请刷新后重试');
    return found;
  }
  function items(data, id) {
    return id === FAVORITES ? data.favorites : getList(data, id).items;
  }
  function requireTitle(title) {
    if (!text(title)) throw new Error('请输入播放列表名称');
    return text(title);
  }
  function create(title) {
    const label = requireTitle(title);
    const id = crypto.randomUUID();
    edit(data => data.lists.push({ id, title: label, items: [] }));
    return id;
  }
  function rename(id, title) {
    return edit(data => { getList(data, id).title = requireTitle(title); });
  }
  function remove(id) {
    return edit(data => {
      const row = getList(data, id);
      data.lists.splice(data.lists.indexOf(row), 1);
    });
  }
  function updateItems(id, keys, adding) {
    if (!Array.isArray(keys)) throw new Error('请选择要操作的壁纸');
    const selection = new Set(keys.map(requireKey));
    return edit(data => {
      const list = items(data, id);
      if (adding) {
        for (const key of list) selection.delete(key);
        for (const key of selection) list.push(key);
      } else {
        const keep = list.filter(key => !selection.has(key));
        list.length = 0;
        for (const key of keep) list.push(key);
      }
    });
  }
  const add = (id, keys) => updateItems(id, keys, true);
  const drop = (id, keys) => updateItems(id, keys, false);
  function favorite(key, enabled) {
    if (typeof enabled !== 'boolean') throw new Error('收藏状态无效');
    return updateItems(FAVORITES, [key], enabled);
  }
  function move(id, key, destinationIndex) {
    const item = requireKey(key);
    if (!Number.isInteger(destinationIndex)) throw new Error('目标位置无效');
    return edit(data => {
      const list = items(data, id);
      const source = list.indexOf(item);
      if (source < 0) throw new Error('该壁纸已不在此列表中');
      list.splice(source, 1);
      list.splice(Math.max(0, destinationIndex), 0, item);
    });
  }
  function customize(value, patch) {
    const key = requireKey(value);
    return edit(data => {
      if (patch === null) delete data.custom[key];
      else data.custom[key] = { ...data.custom[key], ...customFields(patch, true) };
    });
  }
  function rememberTitles(pairs) {
    if (!Array.isArray(pairs)) throw new Error('壁纸名称列表无效');
    return edit(data => {
      for (const pair of pairs) {
        if (!Array.isArray(pair)) throw new Error('壁纸名称格式无效');
        const key = requireKey(pair[0]), title = text(pair[1]);
        if (!title || data.custom[key]?.title) continue;
        data.custom[key] = { ...data.custom[key], title };
      }
    });
  }
  function forgetMany(keys) {
    if (!Array.isArray(keys)) throw new Error('请选择要移除的壁纸');
    const removed = new Set(keys.map(requireKey));
    const keep = key => !removed.has(key);
    return edit(data => {
      data.favorites = data.favorites.filter(keep);
      for (const row of data.lists) row.items = row.items.filter(keep);
      for (const key of removed) delete data.custom[key];
    });
  }
  const forget = key => forgetMany([key]);

  // The queue is returned to the caller. No timer, cursor or media is owned
  // here. A failed import can discard the result without advancing playback.
  function choose(keys, options = {}, random = Math.random) {
    const all = unique(array(keys).filter(k => typeof k === 'string'));
    if (all.length < 2) return { key: all[0] || '', history: [], remaining: [] };
    const valid = new Set(all);
    const current = valid.has(options.current) ? options.current : '';
    const backwards = options.direction === -1;
    const shuffle = options.order === 'shuffle';
    const history = array(options.history).filter(k => valid.has(k)).slice(-HISTORY_LIMIT);
    let remaining = shuffle ? unique(array(options.remaining).filter(k => valid.has(k) && k !== current)) : [];
    const index = all.indexOf(current);
    if (backwards) {
      while (history.length && history[history.length - 1] === current) history.pop();
      const key = history.pop() || all[index <= 0 ? all.length - 1 : index - 1];
      remaining = remaining.filter(k => k !== key);
      if (shuffle && current) remaining.unshift(current);
      return { key, history, remaining };
    }

    let key;
    if (!shuffle) key = all[(index + 1) % all.length];
    else {
      if (!remaining.length) {
        // The initial current item counts as played. At later cycle boundaries
        // include it again, but do not draw it first from the new bag.
        remaining = all.filter(candidate => candidate !== current);
        if (current && history.length) remaining.push(current);
        for (let i = 0; i < remaining.length - 1; i++) {
          const end = i === 0 && remaining[remaining.length - 1] === current
            ? remaining.length - 1 : remaining.length;
          const pick = Math.min(end - i - 1, Math.max(0, Math.floor(random() * (end - i)) || 0)) + i;
          [remaining[i], remaining[pick]] = [remaining[pick], remaining[i]];
        }
      }
      key = remaining.shift();
    }
    if (current) history.push(current);
    return { key, history: history.slice(-HISTORY_LIMIT), remaining };
  }

  window.LiuliWallpaperLists = Object.freeze({
    KEY, read, subscribe, create, rename, remove, add, drop, move, favorite, customize,
    rememberTitles, forget, forgetMany, choose
  });
})();
