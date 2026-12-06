'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { render, renderElement } = require('../renderer/markdown.js');

const html = text => render(text)?.html;
const count = (text, pattern) => [...text.matchAll(pattern)].length;

test('DeepSeek inline and display formulas use MathML, including fractions and text subscripts', () => {
  const equation = String.raw`N = G_{\text{总}} + \frac{mg}{2}`;
  for (const text of ['\\[' + equation + '\\]', '\\[\n' + equation + '\n\\]',
    '$$' + equation + '$$', '$$\n' + equation + '\n$$']) {
    const result = render(text);
    assert.equal(result.hasBlock, true);
    assert.match(result.html, /<math [^>]+display="block"/);
    assert.match(result.html, /<msub><mi>G<\/mi><mrow><mtext>总<\/mtext>/);
    assert.match(result.html, /<mfrac><mrow><mi>m<\/mi><mi>g<\/mi><\/mrow><mrow><mn>2<\/mn>/);
  }
  const inline = html(String.raw`重力 \(N\)，其中 \(F = ma\) 或 $ma$。`);
  assert.equal(count(inline, /display="inline"/g), 3);
  assert.doesNotMatch(inline, /ll-math-block/);
});

test('single dollars do not parse currency, whitespace-adjacent or multiline bodies', () => {
  for (const text of ['$5 和 $10', '$9.9', '$12.34$', '$1,200.50$', '$50元$', '$2 USD$',
    '$ x$', '$x $', '$x$5', '$x\ny$', String.raw`\$x$`, '$x']) assert.equal(render(text), null, text);
  const text = html('$5 和 $10，$9.9 或 $a+b$。');
  assert.match(text, /^\$5 和 \$10，\$9.9 或 /);
  assert.equal(count(text, /<math /g), 1);
});

test('ATX headings parse inline content and horizontal rules require their own line', () => {
  const headings = Array.from({ length: 6 }, (_, index) =>
    '#'.repeat(index + 1) + String.raw` **小节** \(x\)`).join('\n');
  const result = html(headings + '\n\n---\n***\n_ _ _\n\n正文 #话题');
  for (let i = 1; i <= 6; i++) assert(result.includes('<h' + i + ' class="ll-md-heading"><strong>小节</strong>'));
  assert.equal(count(result, /<hr class="ll-md-hr">/g), 3);
  assert.doesNotMatch(result, /<br>/);
  for (const text of ['#话题', '七个 ####### 不是标题', '--- next', '*** x']) assert.equal(render(text), null, text);
  assert.doesNotMatch(html('- * _'), /<hr/);
});

test('lists nest by indentation and leave unindented plain paragraphs outside', () => {
  const result = html('上一段\n\n* **系统**: 物块A\n  - 子项\n  + 另一项\n* 最后\n\n普通段落\n2. 第一项\n3. 第二项\n> 引用\n> > 向内引用');
  assert.match(result, /上一段<ul[^>]+><li><strong>系统<\/strong>: 物块A<ul[^>]+><li>子项<\/li><li>另一项/);
  assert.match(result, /最后<\/li><\/ul>普通段落<ol class="ll-md-list" start="2"><li>第一项<\/li><li>第二项<\/li>/);
  assert.match(result, /<blockquote[^>]+>引用<blockquote[^>]+>向内引用/);
  for (const text of ['1.23', '句中 1. 片段', '3.14 不是列表', '1.不是列表']) assert.equal(render(text), null);
});

test('fences, code spans and math are protected from emphasis and block parsing', () => {
  const input = ['```latex', String.raw`\[a\] and *b*`, '  **c**', '```',
    '``\\[b\\] *x*`` and **`code`**; $a * b$; $\\text{*c*}$;',
    String.raw`\(G_{1_2}\) *em* ~~del~~ ||spoiler||`].join('\n');
  const output = html(input);
  assert.match(output, /<pre class="ll-md-pre"><code>\\\[a\\\] and \*b\*\n  \*\*c\*\*\n<\/code><\/pre>/);
  assert.match(output, /<code>\\\[b\\\] \*x\*<\/code> and <strong><code>code<\/code><\/strong>/);
  assert.equal(count(output, /<math /g), 3);
  assert.match(output, /<mi>a<\/mi><mo>\*<\/mo><mi>b<\/mi>/);
  assert.match(output, /<mtext>\*c\*<\/mtext>/);
  assert.match(output, /<em>em<\/em> <del>del<\/del> <span class="ll-spoiler">spoiler<\/span>/);
});

test('MathML supports environments, nested scripts, roots, limits, fonts and accents', () => {
  const matrix = html(String.raw`\[\left. \begin{pmatrix}1&2\\3&4\end{pmatrix} \right\}\quad
  \begin{cases}x^2&\text{若 }x>0\\0&\text{其他}\end{cases}
  \begin{aligned}a&=e^{-x^2}\\b&=\sqrt[3]{x_1^2}\end{aligned}\]`);
  assert.equal(count(matrix, /<mtr>/g), 6);
  assert.equal(count(matrix, /<mtd>/g), 12);
  for (const tag of ['mroot', 'msubsup', 'msup']) assert(matrix.includes('<' + tag + '>'));
  assert.match(matrix, /<mo fence="true" stretchy="true">}<\/mo>/);
  assert.match(matrix, /class="ll-math-cases"/);
  const limits = html(String.raw`$$\sum_{i=1}^n \prod_{j=1}^m \int_0^1
  \lim_{x\to0} \sin x + \hat{x} + \overrightarrow{AB} + \underline{x} + \mathbb{RNZQC} + \Gamma$$`);
  assert.equal(count(limits, /<munderover>/g), 3);
  assert.match(limits, /<munder><mi mathvariant="normal">lim<\/mi>/);
  assert.match(limits, /<mi mathvariant="normal">sin<\/mi>/);
  assert.match(limits, /<mover accent="true">/);
  assert.match(limits, /<munder accentunder="true">/);
  assert.match(limits, /ℝ.*ℕ.*ℤ.*ℚ.*ℂ.*Γ/);
});

test('malformed or deeply nested TeX falls back to readable source', () => {
  for (const source of ['{'.repeat(20_000) + 'x' + '}'.repeat(20_000),
    String.raw`\frac{\sqrt{x`, String.raw`\begin{pmatrix}x\end{cases}`]) {
    assert(html('\\[' + source + '\\]').includes('<mtext>' + source + '</mtext>'));
  }
  assert.match(html(String.raw`\(\unknown{value}+\url{javascript:alert(1)}\)`), /<mtext>\\unknown\{value\}<\/mtext>/);
});

test('user strings are escaped in Markdown, code, MathML attributes and MathML text', () => {
  const payload = '" onmouseover="alert(1)"><img src=x onerror=1><script>alert(1)</script>&\'';
  const equation = '\\href{javascript:alert(1)}{\\url{' + payload + '}} + \\text{' + payload + '}';
  const result = html('# ' + payload + '\n```\n' + payload + '\n```\n\\(' + equation + '\\)');
  assert.doesNotMatch(result, /<(?:a |img|script)|" onmouseover="/i);
  assert.match(result, /&quot; onmouseover=&quot;alert\(1\)&quot;&gt;&lt;img/);
  assert.match(result, /<mtext>\\href\{javascript:alert\(1\)\}\{\\url\{&quot;/);
  assert.match(result, /&lt;\/script&gt;&amp;&#39;/);
});

test('message leaves cache plain text, restore original CRLF, and keep mixed DOM intact', () => {
  const makeElement = text => {
    const classes = new Set();
    return {
      textContent: text, children: [], classList: {
        add: key => classes.add(key), remove: key => classes.delete(key), contains: key => classes.has(key)
      },
      closest: () => null
    };
  };
  const plain = makeElement('正常消息 #话题，$9.9');
  renderElement(plain, true);
  assert.equal(plain.__llMdSeen, plain.textContent);
  assert.equal(plain.innerHTML, undefined);
  const source = '### 标题\r\n\r\n\\[\r\nx+1\r\n\\]';
  const el = makeElement(source);
  el.parentElement = makeElement('');
  renderElement(el, true);
  assert(el.classList.contains('ll-md-has-block'));
  assert(el.parentElement.classList.contains('ll-inline-md'));
  renderElement(el, false);
  assert.equal(el.textContent, source);
  assert(!el.classList.contains('ll-md-has-block'));
  assert(!el.parentElement.classList.contains('ll-inline-md'));
  const mixed = makeElement('**正文** @示例');
  mixed.children.push(makeElement('@示例'));
  renderElement(mixed, true);
  assert.equal(mixed.innerHTML, undefined);
});

test('long runs of unmatched delimiters and indentation render without backtracking', () => {
  const source = (' '.repeat(500) + '#标签\n').repeat(200) + '\n' +
    ('`' + ' '.repeat(70) + '\n').repeat(1500) + '\\('.repeat(30_000);
  assert.equal(render(source), null);
});
