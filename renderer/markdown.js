(() => {
  'use strict';

  const { escapeHtml, renderLatex } = typeof module !== 'undefined' && module.exports
    ? require('./latex.js') : window.__liuliLatex;
  // No scan for closing delimiters on the plain-text path.
  const TRIGGER = /[`*$]|~~|\|\||\\[\[(]|(?:^|[\r\n])[ \t]*(?:#{1,6}[ \t]|>|[-+][ \t]|-[ \t]*-|_[ \t]*_|\d{1,9}\.[ \t])/;
  const MAX_BLOCK_DEPTH = 16;
  const HR = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
  const CURRENCY = /^[+-]?(?:\d[\d.,，]*|\.\d+)(?:[%％]|[ \u00a0]?(?:USD|EUR|CNY|RMB|元|美元))?$/i;
  const EMPHASIS = {
    '***': ['<strong><em>', '</em></strong>'], '**': ['<strong>', '</strong>'],
    '*': ['<em>', '</em>'], '~~': ['<del>', '</del>'], '||': ['<span class="ll-spoiler">', '</span>']
  };

  function splitFences(source) {
    const lines = source.split('\n');
    const parts = [];
    let start = 0;
    for (let i = 0; i < lines.length; i++) {
      const open = /^ {0,3}(`{3,}|~{3,})/.exec(lines[i]);
      if (!open || (open[1][0] === '`' && lines[i].includes('`', open[0].length))) continue;
      parts.push(lines.slice(start, i).join('\n'));
      start = i + 1;
      while (++i < lines.length) {
        const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(lines[i]);
        if (close && close[1][0] === open[1][0] && close[1].length >= open[1].length) break;
      }
      const code = lines.slice(start, i).join('\n');
      parts.push({ block: true, html: '<pre class="ll-md-pre"><code>' +
        escapeHtml(code + (i < lines.length && i > start ? '\n' : '')) + '</code></pre>' });
      start = i + 1;
    }
    parts.push(lines.slice(start).join('\n'));
    return parts;
  }

  function inlineCode(source) {
    const markers = [...source.matchAll(/`+|\n/g)];
    const next = new Map();
    const closes = [];
    for (let i = markers.length - 1; i >= 0; i--) {
      const { 0: run, index } = markers[i];
      if (run === '\n') next.clear();
      else {
        closes[i] = next.get(run.length);
        next.set(run.length, i);
        // Escaped backticks may close code, but cannot open it.
        let slash = index;
        while (source[slash - 1] === '\\') slash--;
        markers[i].escaped = (index - slash) % 2 === 1;
      }
    }
    const parts = [];
    let start = 0;
    for (let i = 0; i < markers.length; i++) {
      const open = markers[i];
      const close = markers[closes[i]];
      if (!close || open.escaped) continue;
      const raw = source.slice(open.index + open[0].length, close.index);
      if (!raw) continue;
      const code = raw.startsWith(' ') && raw.endsWith(' ') && /[^ ]/.test(raw)
        ? raw.slice(1, -1) : raw;
      parts.push(source.slice(start, open.index), { html: '<code>' + escapeHtml(code) + '</code>' });
      start = close.index + close[0].length;
      i = closes[i];
    }
    parts.push(source.slice(start));
    return parts;
  }

  function formulas(source, block) {
    const dollars = block ? '$$' : '$';
    const open = block ? '\\[' : '\\(';
    const close = block ? '\\]' : '\\)';
    const markers = [...source.matchAll(/\\[^\n]|\$+|\n/g)].filter(([token]) =>
      token === dollars || token === open || token === close || (!block && token === '\n'));
    const closes = [];
    let nextDollar, nextBracket;
    for (let i = markers.length - 1; i >= 0; i--) {
      const token = markers[i][0];
      if (token === '\n') nextDollar = nextBracket = undefined;
      if (token === close) nextBracket = i;
      if (token === open) closes[i] = nextBracket;
      if (token === dollars) {
        closes[i] = nextDollar;
        nextDollar = i;
      }
    }
    const parts = [];
    let start = 0;
    for (let i = 0; i < markers.length; i++) {
      const end = markers[closes[i]];
      if (!end) continue;
      const { 0: token, index } = markers[i];
      const body = source.slice(index + token.length, end.index);
      if (!body.trim()) continue;
      const after = end.index + end[0].length;
      if (!block && token === '$' &&
          (/\s/.test(body[0]) || /\s/.test(body.at(-1)) || /^\d$/.test(source[after]) || CURRENCY.test(body))) continue;
      parts.push(source.slice(start, index), { block, html: renderLatex(body, block) });
      start = after;
      i = closes[i];
    }
    parts.push(source.slice(start));
    return parts;
  }

  function toLines(parts) {
    const lines = [];
    let line = [];
    for (const part of parts) {
      if (typeof part === 'string') {
        const chunks = part.split('\n');
        line.push(chunks[0]);
        for (let i = 1; i < chunks.length; i++) {
          lines.push(line);
          line = [chunks[i]];
        }
      } else if (part.block) {
        if (!isBlank(line)) lines.push(line);
        lines.push([part]);
        line = [];
      } else {
        line.push(part);
      }
    }
    if (line.length) lines.push(line);
    return lines;
  }

  function isBlank(line) {
    return line.every(part => typeof part === 'string' && !part.trim());
  }

  function inline(parts, state) {
    const tokens = [];
    for (const part of parts) {
      if (typeof part !== 'string') {
        tokens.push(part);
        state.changed = true;
        continue;
      }
      const pattern = /\\([\\`*~|$#_>+.-])|\*{1,3}|~~|\|\|/g;
      let offset = 0;
      for (const match of part.matchAll(pattern)) {
        if (offset < match.index) tokens.push(part.slice(offset, match.index));
        offset = match.index + match[0].length;
        tokens.push(match[1] || { marker: match[0] });
      }
      if (offset < part.length) tokens.push(part.slice(offset));
    }
    const pending = new Map();
    const stack = [];
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (!token.marker) continue;
      const prev = tokens[i - 1];
      const next = tokens[i + 1];
      const canClose = prev !== undefined && (typeof prev !== 'string' || !/\s$/.test(prev));
      const canOpen = next !== undefined && (typeof next !== 'string' || !/^\s/.test(next));
      const opener = pending.get(token.marker);
      if (canClose && opener) {
        let entry;
        do {
          entry = stack.pop();
          pending.set(entry.token.marker, entry.previous);
        } while (entry !== opener);
        if (opener.index + 1 === i) continue;
        [opener.token.html, token.html] = EMPHASIS[token.marker];
        state.changed = true;
      } else if (canOpen) {
        const entry = { token, index: i, previous: opener };
        pending.set(token.marker, entry);
        stack.push(entry);
      }
    }
    return tokens.map(token => typeof token === 'string' ? escapeHtml(token) : token.html ?? token.marker).join('');
  }

  function stripPrefix(line, length) {
    return [line[0].slice(length), ...line.slice(1)];
  }

  function readList(line) {
    if (typeof line[0] !== 'string') return null;
    const marker = /^([ \t]*)([-+*]|\d{1,9}\.)[ \t]+/.exec(line[0]);
    if (!marker || (line.length === 1 && HR.test(line[0]))) return null;
    return {
      indent: marker[1].length,
      ordered: marker[2].endsWith('.'),
      start: Number(marker[2].slice(0, -1)),
      length: marker[0].length
    };
  }

  function listBlock(lines, index, first, state, depth) {
    const tag = first.ordered ? 'ol' : 'ul';
    const start = first.ordered && first.start !== 1 ? ' start="' + first.start + '"' : '';
    const items = [];
    let i = index;
    while (i < lines.length) {
      const marker = readList(lines[i]);
      if (!marker || marker.indent !== first.indent || marker.ordered !== first.ordered) break;
      const item = [stripPrefix(lines[i++], marker.length)];
      while (i < lines.length) {
        if (isBlank(lines[i])) {
          item.push(lines[i++]);
          continue;
        }
        const prefix = typeof lines[i][0] === 'string' ? /^[ \t]*/.exec(lines[i][0])[0].length : 0;
        if (prefix <= first.indent) break;
        item.push(stripPrefix(lines[i++], Math.min(prefix, marker.length)));
      }
      items.push('<li>' + renderBlocks(item, state, depth + 1) + '</li>');
    }
    return { end: i, html: '<' + tag + ' class="ll-md-list"' + start + '>' + items.join('') + '</' + tag + '>' };
  }

  function renderBlocks(lines, state, depth = 0) {
    const output = [];
    let textLines = [];
    function flushText(trim) {
      if (trim) {
        while (textLines.length && isBlank(textLines.at(-1))) textLines.pop();
        const start = textLines.findIndex(line => !isBlank(line));
        if (start > 0) textLines = textLines.slice(start);
      }
      if (textLines.length) output.push(textLines.map(line => inline(line, state)).join('<br>'));
      textLines = [];
    }
    for (let i = 0; i < lines.length;) {
      const line = lines[i];
      const first = line[0];
      if (first?.block) {
        flushText(true);
        output.push(first.html);
        state.hasBlock = state.changed = true;
        i++;
        continue;
      }
      const prefix = typeof first === 'string' ? first : '';
      const heading = /^ {0,3}(#{1,6})[ \t]+/.exec(prefix);
      const divider = line.length === 1 && HR.test(prefix);
      const quote = depth < MAX_BLOCK_DEPTH && /^ {0,3}>[ \t]?/.exec(prefix);
      const list = depth < MAX_BLOCK_DEPTH && !divider && readList(line);
      if (!heading && !divider && !quote && !list) {
        textLines.push(line);
        i++;
        continue;
      }
      flushText(true);
      state.hasBlock = state.changed = true;
      if (heading) {
        const content = stripPrefix(line, heading[0].length);
        const last = content.length - 1;
        if (typeof content[last] === 'string') {
          const tail = content[last].trimEnd();
          let end = tail.length;
          while (end > 0 && tail[end - 1] === '#') end--;
          if (end < tail.length && (end === 0 || /[ \t]/.test(tail[end - 1]))) {
            content[last] = tail.slice(0, end).trimEnd();
          }
        }
        const tag = 'h' + heading[1].length;
        output.push('<' + tag + ' class="ll-md-heading">' + inline(content, state) + '</' + tag + '>');
        i++;
      } else if (divider) {
        output.push('<hr class="ll-md-hr">');
        i++;
      } else if (quote) {
        const quoted = [];
        while (i < lines.length) {
          const lead = lines[i][0];
          const match = typeof lead === 'string' && /^ {0,3}>[ \t]?/.exec(lead);
          if (!match) break;
          quoted.push(stripPrefix(lines[i++], match[0].length));
        }
        output.push('<blockquote class="ll-md-quote">' + renderBlocks(quoted, state, depth + 1) + '</blockquote>');
      } else {
        const block = listBlock(lines, i, list, state, depth);
        output.push(block.html);
        i = block.end;
      }
    }
    flushText(state.hasBlock);
    return output.join('');
  }

  function render(text) {
    if (!TRIGGER.test(text)) return null;
    const parts = splitFences(text.replace(/\r\n?/g, '\n'))
      .flatMap(part => typeof part === 'string' ? inlineCode(part) : part)
      .flatMap(part => typeof part === 'string' ? formulas(part, true) : part)
      .flatMap(part => typeof part === 'string' ? formulas(part, false) : part);
    const state = { changed: false, hasBlock: false };
    const html = renderBlocks(toLines(parts), state);
    return state.changed ? { html, hasBlock: state.hasBlock } : null;
  }

  function markBoxes(el, enabled) {
    const box = enabled
      ? el.closest('.message-content, .msg-content-container, .forward-msg, .message-container') || el.parentElement
      : null;
    const bubble = enabled ? el.closest('.msg-content-container') : null;
    const previous = el.__llMdBoxes || [];
    const boxes = bubble && bubble !== box ? [box, bubble] : box ? [box] : [];
    for (const container of previous) {
      if (!boxes.includes(container) && !container.querySelector?.('.ll-md-rendered')) {
        container.classList.remove('ll-inline-md');
      }
    }
    for (const container of boxes) container.classList.add('ll-inline-md');
    el.__llMdBoxes = boxes.length ? boxes : undefined;
  }

  function renderElement(el, enabled) {
    if (el.__llMdSrc !== undefined) {
      const nodes = el.__llMdNodes;
      const ownsContents = !nodes || (nodes.length === el.childNodes.length &&
        nodes.every((node, i) => node === el.childNodes[i]));
      if (ownsContents && el.textContent === el.__llMdSeen) {
        if (enabled) {
          if (el.__llMdBoxes?.some(box => box.contains && !box.contains(el))) markBoxes(el, true);
          return;
        }
        el.textContent = el.__llMdSrc;
      } else {
        // QQ may reuse the text element or insert its own markup between passes.
        const owned = nodes?.filter(node => node.parentNode === el) || [];
        if (owned.length && owned.length === nodes.length && !ownsContents) {
          owned[0].replaceWith(el.__llMdSrc);
          for (const node of owned.slice(1)) node.remove();
        }
      }
      el.__llMdSrc = el.__llMdSeen = el.__llMdNodes = undefined;
      el.classList.remove('ll-md-has-block');
      el.classList.remove('ll-md-rendered');
      markBoxes(el, false);
    }
    if (!enabled || el.children.length) return;
    const src = el.textContent;
    if (el.__llMdSeen === src) return;
    const result = render(src);
    if (!result || el.closest('a, .text-element--at, .text-link, .text--link')) {
      el.__llMdSeen = src;
      return;
    }
    el.__llMdSrc = src;
    el.innerHTML = result.html;
    if (el.childNodes) el.__llMdNodes = Array.from(el.childNodes);
    el.__llMdSeen = el.textContent;
    el.classList.add('ll-md-rendered');
    if (result.hasBlock) el.classList.add('ll-md-has-block');
    markBoxes(el, true);
  }

  const api = { render, renderElement };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.__liuliMarkdown = api;
})();
