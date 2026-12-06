(() => {
  'use strict';

  const escapeHtml = value => value.replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
  const text = value => '<mtext>' + escapeHtml(value) + '</mtext>';
  const row = value => '<mrow>' + value + '</mrow>';
  const operator = (value, attributes = '') => '<mo' + attributes + '>' + escapeHtml(value) + '</mo>';
  const normal = value => '<mi mathvariant="normal">' + escapeHtml(value) + '</mi>';
  const MAX_DEPTH = 32;
  const INVALID = Symbol('Invalid TeX');

  const greek = {
    alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε',
    zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ', varkappa: 'ϰ',
    lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', omicron: 'ο', pi: 'π', varpi: 'ϖ',
    rho: 'ρ', varrho: 'ϱ', sigma: 'σ', varsigma: 'ς', tau: 'τ', upsilon: 'υ',
    phi: 'ϕ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
    Alpha: 'Α', Beta: 'Β', Gamma: 'Γ', Delta: 'Δ', Epsilon: 'Ε', Zeta: 'Ζ',
    Eta: 'Η', Theta: 'Θ', Iota: 'Ι', Kappa: 'Κ', Lambda: 'Λ', Mu: 'Μ', Nu: 'Ν',
    Xi: 'Ξ', Omicron: 'Ο', Pi: 'Π', Rho: 'Ρ', Sigma: 'Σ', Tau: 'Τ', Upsilon: 'Υ',
    Phi: 'Φ', Chi: 'Χ', Psi: 'Ψ', Omega: 'Ω',
    infty: '∞', partial: '∂', nabla: '∇', ell: 'ℓ', hbar: 'ℏ', imath: 'ı', jmath: 'ȷ',
    Re: 'ℜ', Im: 'ℑ', aleph: 'ℵ', emptyset: '∅', varnothing: '∅'
  };
  const large = {
    sum: '∑', prod: '∏', coprod: '∐', int: '∫', iint: '∬', iiint: '∭', oint: '∮',
    bigcup: '⋃', bigcap: '⋂', bigvee: '⋁', bigwedge: '⋀'
  };
  const functions = new Set(('sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh coth ' +
    'log ln lg exp max min sup inf det gcd arg deg lim limsup liminf Pr mod').split(' '));
  const limits = new Set(['lim', 'limsup', 'liminf', 'max', 'min', 'sup', 'inf']);
  const symbols = {
    cdot: '⋅', cdotp: '⋅', times: '×', div: '÷', pm: '±', mp: '∓', ast: '∗', star: '⋆',
    circ: '∘', bullet: '•', oplus: '⊕', otimes: '⊗', odot: '⊙', setminus: '∖',
    le: '≤', leq: '≤', leqslant: '⩽', ge: '≥', geq: '≥', geqslant: '⩾',
    ne: '≠', neq: '≠', equiv: '≡', approx: '≈', sim: '∼', simeq: '≃', cong: '≅',
    propto: '∝', ll: '≪', gg: '≫', prec: '≺', succ: '≻',
    to: '→', gets: '←', mapsto: '↦', leftarrow: '←', rightarrow: '→', leftrightarrow: '↔',
    Leftarrow: '⇐', Rightarrow: '⇒', Leftrightarrow: '⇔', implies: '⇒', iff: '⇔',
    longleftarrow: '⟵', longrightarrow: '⟶', longleftrightarrow: '⟷', longmapsto: '⟼',
    Longleftarrow: '⟸', Longrightarrow: '⟹', Longleftrightarrow: '⟺',
    uparrow: '↑', downarrow: '↓', updownarrow: '↕', Uparrow: '⇑', Downarrow: '⇓', Updownarrow: '⇕',
    in: '∈', notin: '∉', ni: '∋', subset: '⊂', supset: '⊃', subseteq: '⊆', supseteq: '⊇',
    nsubseteq: '⊈', nsupseteq: '⊉', cup: '∪', cap: '∩', land: '∧', wedge: '∧',
    lor: '∨', vee: '∨', neg: '¬', lnot: '¬', forall: '∀', exists: '∃', nexists: '∄',
    therefore: '∴', because: '∵', angle: '∠', perp: '⊥', parallel: '∥', mid: '∣',
    triangle: '△', square: '□', prime: '′', dprime: '″', colon: ':',
    dots: '…', ldots: '…', cdots: '⋯', vdots: '⋮', ddots: '⋱',
    langle: '⟨', rangle: '⟩', lbrace: '{', rbrace: '}', lbrack: '[', rbrack: ']',
    lvert: '|', rvert: '|', vert: '|', lVert: '‖', rVert: '‖', Vert: '‖', '|': '‖',
    '%': '%', '_': '_', '&': '&', '#': '#', '$': '$', '{': '{', '}': '}'
  };
  const spaces = { ',': 'thinmathspace', ':': 'mediummathspace', ';': 'thickmathspace',
    '!': '-0.167em', ' ': '0.333em', quad: '1em', qquad: '2em', enspace: '0.5em' };
  const accents = {
    vec: '→', hat: '^', bar: '¯', tilde: '~', dot: '˙', ddot: '¨',
    overline: '¯', underline: '_', overrightarrow: '→'
  };
  const environments = {
    matrix: [], pmatrix: ['(', ')'], bmatrix: ['[', ']'], Bmatrix: ['{', '}'],
    vmatrix: ['|', '|'], Vmatrix: ['‖', '‖'], cases: ['{', ''], aligned: [], align: [],
    'align*': [], gather: [], split: []
  };
  const mathFonts = { mathrm: 'roman', mathbf: 'bold', mathit: 'italic', mathsf: 'sans',
    mathtt: 'mono', mathcal: 'script', mathbb: 'double' };
  const alphabet = {
    bold: [0x1d400, 0x1d41a, 0x1d7ce, {}],
    italic: [0x1d434, 0x1d44e, null, { h: 'ℎ' }],
    sans: [0x1d5a0, 0x1d5ba, 0x1d7e2, {}],
    mono: [0x1d670, 0x1d68a, 0x1d7f6, {}],
    script: [0x1d49c, 0x1d4b6, null,
      { B: 'ℬ', E: 'ℰ', F: 'ℱ', H: 'ℋ', I: 'ℐ', L: 'ℒ', M: 'ℳ', R: 'ℛ', e: 'ℯ', g: 'ℊ', o: 'ℴ' }],
    double: [0x1d538, 0x1d552, 0x1d7d8, { C: 'ℂ', H: 'ℍ', N: 'ℕ', P: 'ℙ', Q: 'ℚ', R: 'ℝ', Z: 'ℤ' }]
  };

  function mathLetters(value, font) {
    const style = alphabet[font];
    if (!style) return value;
    const [upper, lower, digit, exceptions] = style;
    return value.replace(/[A-Za-z0-9]/g, char => {
      if (Object.hasOwn(exceptions, char)) return exceptions[char];
      const code = char.charCodeAt(0);
      if (char >= 'a') return String.fromCodePoint(lower + code - 97);
      if (char >= 'A') return String.fromCodePoint(upper + code - 65);
      return digit ? String.fromCodePoint(digit + code - 48) : char;
    });
  }

  class LatexParser {
    constructor(source) {
      this.tokens = source.match(/\\(?:[A-Za-z]+|[\s\S])|[0-9]+(?:\.[0-9]+)?|[\s\S]/gu) || [];
      this.index = 0;
    }

    peek() {
      return this.tokens[this.index];
    }

    take() {
      return this.tokens[this.index++];
    }

    skipSpace() {
      while (this.peek() !== undefined && /^\s$/u.test(this.peek())) this.index++;
    }

    expect(token) {
      if (this.take() !== token) throw INVALID;
    }

    rawGroup() {
      this.skipSpace();
      this.expect('{');
      const start = this.index;
      let nesting = 1;
      while (this.peek() !== undefined) {
        const token = this.take();
        if (token === '{' && ++nesting > MAX_DEPTH) throw INVALID;
        if (token === '}' && --nesting === 0) return this.tokens.slice(start, this.index - 1).join('');
      }
      throw INVALID;
    }

    argument(depth, font) {
      this.skipSpace();
      const token = this.peek();
      if (token === undefined || ['}', '^', '_', '&', '\\\\', '\\end', '\\right', ']'].includes(token)) throw INVALID;
      // An unbraced TeX argument consumes one token, even in \frac12 or x_12.
      if (/^[0-9]./.test(token)) {
        this.tokens[this.index] = token.slice(1);
        return '<mn>' + escapeHtml(mathLetters(token[0], font)) + '</mn>';
      }
      return this.atom(depth, font)[0];
    }

    sequence(depth, font, stop = []) {
      if (depth > MAX_DEPTH) throw INVALID;
      const result = [];
      this.skipSpace();
      while (this.peek() !== undefined && !stop.includes(this.peek())) {
        let [base, underOver] = this.atom(depth, font);
        this.skipSpace();
        if (this.peek() === '\\limits' || this.peek() === '\\nolimits') {
          underOver = this.take() === '\\limits';
          this.skipSpace();
        }
        let sub, sup;
        while (this.peek() === '_' || this.peek() === '^') {
          const marker = this.take();
          if (marker === '_') {
            if (sub !== undefined) throw INVALID;
            sub = this.argument(depth + 1, font);
          } else {
            if (sup !== undefined) throw INVALID;
            sup = this.argument(depth + 1, font);
          }
          this.skipSpace();
        }
        if (sub !== undefined || sup !== undefined) {
          const tag = sub === undefined ? (underOver ? 'mover' : 'msup')
            : sup === undefined ? (underOver ? 'munder' : 'msub')
            : underOver ? 'munderover' : 'msubsup';
          base = '<' + tag + '>' + base + (sub ?? '') + (sup ?? '') + '</' + tag + '>';
        }
        result.push(base);
      }
      return result.join('');
    }

    atom(depth, font) {
      if (depth > MAX_DEPTH) throw INVALID;
      const token = this.take();
      if (token === '{') {
        const value = this.sequence(depth + 1, font, ['}']);
        this.expect('}');
        return [row(value)];
      }
      if (token.startsWith('\\') && token.length > 1) return this.command(token.slice(1), depth, font);
      if (/^\d/.test(token)) return ['<mn>' + escapeHtml(mathLetters(token, font)) + '</mn>'];
      if (/^\p{L}$/u.test(token)) {
        const letter = mathLetters(token, font);
        return [font === 'roman' || letter !== token ? normal(letter) : '<mi>' + escapeHtml(letter) + '</mi>'];
      }
      if (token === '}' || token === '^' || token === '_') throw INVALID;
      return [operator(token === '-' ? '−' : token)];
    }

    delimiter() {
      this.skipSpace();
      const token = this.take();
      if (!token) throw INVALID;
      if (token === '.' || token === '\\.') return '';
      return operator(Object.hasOwn(symbols, token.slice(1)) && token.startsWith('\\')
        ? symbols[token.slice(1)] : token, ' fence="true" stretchy="true"');
    }

    environment(depth, font) {
      const name = this.rawGroup();
      if (!Object.hasOwn(environments, name)) throw INVALID;
      const [left, right] = environments[name];
      const rows = [];
      let cells = [];
      while (this.peek() !== undefined) {
        const content = this.sequence(depth + 1, font, ['&', '\\\\', '\\end']);
        cells.push('<mtd>' + (content || '<mrow></mrow>') + '</mtd>');
        const separator = this.take();
        if (separator === '&') continue;
        if (separator !== '\\\\' && separator !== '\\end') throw INVALID;
        // A trailing row separator before \end does not create an empty row.
        if (content || cells.length > 1 || separator === '\\\\' || !rows.length) {
          rows.push('<mtr>' + cells.join('') + '</mtr>');
        }
        cells = [];
        if (separator === '\\end') {
          if (this.rawGroup() !== name) throw INVALID;
          const className = name === 'cases' ? 'll-math-cases' : ['aligned', 'align', 'align*', 'split'].includes(name)
            ? 'll-math-aligned' : 'll-math-matrix';
          const fence = value => value ? operator(value, ' fence="true" stretchy="true"') : '';
          return row(fence(left) + '<mtable class="' + className + '">' + rows.join('') + '</mtable>' + fence(right));
        }
      }
      throw INVALID;
    }

    command(name, depth, font) {
      const arg = () => this.argument(depth + 1, font);
      if (Object.hasOwn(greek, name)) return ['<mi>' + greek[name] + '</mi>'];
      if (Object.hasOwn(large, name)) {
        return [operator(large[name], ' largeop="true" movablelimits="true"'), true];
      }
      if (functions.has(name)) return [normal(name), limits.has(name)];
      if (Object.hasOwn(symbols, name)) return [operator(symbols[name])];
      if (Object.hasOwn(spaces, name)) {
        const width = { thinmathspace: '0.167em', mediummathspace: '0.222em', thickmathspace: '0.278em' };
        return ['<mspace width="' + (width[spaces[name]] || spaces[name]) + '"></mspace>'];
      }
      if (['frac', 'dfrac', 'tfrac', 'cfrac'].includes(name)) {
        return ['<mfrac>' + arg() + arg() + '</mfrac>'];
      }
      if (name === 'sqrt') {
        this.skipSpace();
        if (this.peek() !== '[') return ['<msqrt>' + arg() + '</msqrt>'];
        this.take();
        const index = row(this.sequence(depth + 1, font, [']']));
        this.expect(']');
        return ['<mroot>' + arg() + index + '</mroot>'];
      }
      if (['text', 'textbf', 'textit', 'operatorname'].includes(name)) {
        const value = this.rawGroup().replace(/\\([%_&#$\{\}])/g, '$1');
        if (name === 'operatorname') return [normal(value)];
        const style = name === 'textbf' ? ' class="ll-math-text-bold"'
          : name === 'textit' ? ' class="ll-math-text-italic"' : '';
        return ['<mtext' + style + '>' + escapeHtml(value) + '</mtext>'];
      }
      if (Object.hasOwn(mathFonts, name)) return [this.argument(depth + 1, mathFonts[name])];
      if (Object.hasOwn(accents, name)) {
        const under = name === 'underline';
        const tag = under ? 'munder accentunder="true"' : 'mover accent="true"';
        const stretch = ['overline', 'underline', 'overrightarrow'].includes(name);
        return ['<' + tag + '>' + arg() + operator(accents[name], ' stretchy="' + stretch + '"') +
          (under ? '</munder>' : '</mover>')];
      }
      if (name === 'left') {
        const left = this.delimiter();
        const content = this.sequence(depth + 1, font, ['\\right']);
        this.expect('\\right');
        return [row(left + content + this.delimiter())];
      }
      if (name === 'begin') return [this.environment(depth, font)];
      if (name === 'end' || name === 'right') throw INVALID;
      // Preserve unsupported commands and their braced arguments as literal text.
      // MathML never receives link targets, arbitrary attributes, or user-supplied markup.
      const literal = ['\\' + name];
      while (true) {
        const start = this.index;
        this.skipSpace();
        if (this.peek() !== '{') {
          this.index = start;
          break;
        }
        literal.push(this.tokens.slice(start, this.index).join(''), '{' + this.rawGroup() + '}');
      }
      return [text(literal.join(''))];
    }
  }

  function renderLatex(source, block) {
    let body;
    try {
      body = new LatexParser(source).sequence(0, '');
    } catch (error) {
      if (error !== INVALID) throw error;
      body = text(source);
    }
    const tag = block ? 'div' : 'span';
    const type = block ? 'block' : 'inline';
    return '<' + tag + ' class="ll-math ll-math-' + type + '" data-latex="' + escapeHtml(source) +
      '"><math xmlns="http://www.w3.org/1998/Math/MathML" display="' + type + '">' +
      row(body) + '</math></' + tag + '>';
  }

  const api = { escapeHtml, renderLatex };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.__liuliLatex = api;
})();
