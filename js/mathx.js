// Math rendering (KaTeX) and answer equivalence checking (math.js).
import { state } from './store.js';

const BASE_MACROS = {
  '\\R': '\\mathbb{R}', '\\N': '\\mathbb{N}', '\\Z': '\\mathbb{Z}', '\\Q': '\\mathbb{Q}', '\\C': '\\mathbb{C}', '\\F': '\\mathbb{F}',
  '\\eps': '\\varepsilon', '\\rank': '\\operatorname{rank}', '\\nullity': '\\operatorname{nullity}', '\\tr': '\\operatorname{tr}',
  '\\Span': '\\operatorname{span}', '\\im': '\\operatorname{im}', '\\Hom': '\\operatorname{Hom}', '\\End': '\\operatorname{End}',
  '\\GL': '\\operatorname{GL}', '\\SL': '\\operatorname{SL}', '\\Aut': '\\operatorname{Aut}', '\\adj': '\\operatorname{adj}',
  '\\Col': '\\operatorname{Col}', '\\Row': '\\operatorname{Row}', '\\Nul': '\\operatorname{Nul}', '\\diag': '\\operatorname{diag}',
};

let macroCache = null, macroSrc = null;
function macros() {
  const src = state.settings.macros || '';
  if (macroCache && macroSrc === src) return { ...macroCache };
  const m = { ...BASE_MACROS };
  src.split('\n').forEach((line) => {
    const mm = line.match(/^\s*(\\[a-zA-Z]+)\s*[:=]\s*(.+)$/);
    if (mm) m[mm[1]] = mm[2].trim();
  });
  macroCache = m; macroSrc = src;
  return { ...m };
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function tex(src, display) {
  if (!window.katex) return esc(display ? `$$${src}$$` : `$${src}$`);
  try {
    return window.katex.renderToString(src, { displayMode: display, throwOnError: false, macros: macros(), strict: 'ignore', trust: false });
  } catch { return esc(src); }
}

const MATH_RE = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?:\\\$|[^$])+?\$)/g;

// Text with $math$ -> HTML
export function fmt(text) {
  const s = String(text ?? '');
  let out = '', last = 0;
  s.replace(MATH_RE, (m, _g, idx) => {
    out += plain(s.slice(last, idx));
    if (m.startsWith('$$')) out += tex(m.slice(2, -2), true);
    else if (m.startsWith('\\[')) out += tex(m.slice(2, -2), true);
    else if (m.startsWith('\\(')) out += tex(m.slice(2, -2), false);
    else out += tex(m.slice(1, -1), false);
    last = idx + m.length;
    return m;
  });
  out += plain(s.slice(last));
  return out;
}

function plain(t) {
  return esc(t)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*])\*([^*\n]+?)\*(?!\*)/g, '$1<i>$2</i>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\n/g, '<br>');
}

// ---------- answer checking ----------
const M = () => window.math;

export function normalizeExpr(s) {
  let t = String(s ?? '').trim();
  t = t.replace(/^\$+|\$+$/g, '');
  t = t.replace(/\\left|\\right/g, '')
    .replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '($1)/($2)')
    .replace(/\\sqrt\s*\{([^{}]*)\}/g, 'sqrt($1)')
    .replace(/\\cdot|\\times|×|·/g, '*')
    .replace(/\\pi|π/g, 'pi')
    .replace(/−|–/g, '-')
    .replace(/√\s*\(?([\w.]+)\)?/g, 'sqrt($1)')
    .replace(/\\infty|∞/g, 'Infinity')
    .replace(/[{}]/g, (c) => (c === '{' ? '(' : ')'));
  // strip leading "x =" / "det(A) =" style prefixes
  t = t.replace(/^[a-zA-Z][\w()]*\s*=(?!=)\s*/, '');
  // [1 2; 3 4] -> [1, 2; 3, 4]
  t = t.replace(/\[([^\[\]]*)\]/g, (m, inner) => (inner.includes(',') ? m : '[' + inner.trim().replace(/([\w).])\s+(?=[\w(.\-])/g, '$1, ') + ']'));
  return t;
}

const CONSTS = new Set(['e', 'pi', 'i', 'E', 'PI', 'Infinity', 'NaN', 'true', 'false', 'phi', 'tau']);

function symbols(node) {
  const names = new Set();
  node.traverse((n, path, parent) => {
    if (n.isSymbolNode && !(parent && parent.isFunctionNode && path === 'fn') && !CONSTS.has(n.name) && typeof M()[n.name] !== 'function') names.add(n.name);
  });
  return [...names];
}

function plainVal(v) {
  const m = M();
  if (m.isMatrix(v)) v = v.toArray();
  if (Array.isArray(v)) return v.map(plainVal);
  if (m.isComplex(v)) return { re: v.re, im: v.im };
  if (m.isFraction(v) || m.isBigNumber(v)) return Number(v);
  if (typeof v === 'boolean') return v ? 1 : 0;
  return v;
}

function close(a, b) {
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((x, i) => close(x, b[i]));
  }
  if (typeof a === 'object' || typeof b === 'object') {
    const A = typeof a === 'object' ? a : { re: a, im: 0 }, B = typeof b === 'object' ? b : { re: b, im: 0 };
    return close(A.re, B.re) && close(A.im, B.im);
  }
  if (typeof a !== 'number' || typeof b !== 'number') return false;
  if (!isFinite(a) || !isFinite(b)) return a === b;
  return Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));
}

function exprEqual(inp, ans) {
  const m = M();
  if (!m) return null;
  let a, b;
  try { a = m.parse(normalizeExpr(inp)); b = m.parse(normalizeExpr(ans)); } catch { return null; }
  let vars;
  try { vars = [...new Set([...symbols(a), ...symbols(b)])]; } catch { return null; }
  const ca = a.compile(), cb = b.compile();
  if (!vars.length) {
    try { return close(plainVal(ca.evaluate({})), plainVal(cb.evaluate({}))); } catch { return null; }
  }
  let ok = 0;
  for (let t = 0; t < 12 && ok < 5; t++) {
    const scope = {};
    vars.forEach((v) => (scope[v] = Math.round((Math.random() * 4 - 2) * 1000) / 1000 + 0.137));
    let x, y;
    try { x = plainVal(ca.evaluate(scope)); y = plainVal(cb.evaluate(scope)); } catch { continue; }
    if (!close(x, y)) return false;
    ok++;
  }
  return ok >= 3 ? true : null;
}

function splitTop(s) {
  const parts = []; let depth = 0, cur = '';
  for (const ch of s) {
    if ('([{'.includes(ch)) depth++;
    if (')]}'.includes(ch)) depth--;
    if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  if (cur.trim()) parts.push(cur);
  return parts.map((p) => p.trim()).filter(Boolean);
}

function textNorm(s) {
  return String(s).toLowerCase().replace(/\$|\\,|\\ /g, '').replace(/\s+/g, '').replace(/[.。]+$/, '');
}

function single(inp, ans) {
  const A = String(ans).trim(), I = String(inp).trim();
  if (!I) return false;
  if (textNorm(I) === textNorm(A)) return true;
  // sets {a, b, c}: order-insensitive
  const setRe = /^\\?\{([\s\S]*)\\?\}$/;
  const sa = A.match(setRe), si = I.match(setRe);
  if (sa && si) {
    const ea = splitTop(sa[1].replace(/\\$/, '')), ei = splitTop(si[1].replace(/\\$/, ''));
    if (ea.length !== ei.length) return false;
    const used = new Array(ei.length).fill(false);
    return ea.every((x) => { const k = ei.findIndex((y, j) => !used[j] && single(y, x)); if (k < 0) return false; used[k] = true; return true; });
  }
  // tuples / lists of answers "1, 2" compared in order
  if (!A.startsWith('[') && splitTop(A).length > 1) {
    const pa = splitTop(A), pi = splitTop(I);
    return pa.length === pi.length && pa.every((x, i) => single(pi[i], x));
  }
  const r = exprEqual(I, A);
  return r === true;
}

export function checkAnswer(input, answers) {
  return answers.some((a) => single(input, a));
}

// typed input -> TeX preview HTML
export function previewInput(s) {
  const m = M();
  if (!s.trim()) return '';
  if (/\\|\$/.test(s)) return fmt(s.includes('$') ? s : `$${s}$`);
  try { return tex(m.parse(normalizeExpr(s)).toTex({ parenthesis: 'auto', implicit: 'hide' }), false); } catch { return esc(s); }
}

// stored answer -> display HTML
export function showAnswer(a) {
  if (/\$/.test(a)) return fmt(a);
  if (/\\/.test(a)) return fmt(`$${a}$`);
  const m = M();
  try {
    if (m && /[\d\[\]^*/()]/.test(a)) return tex(m.parse(normalizeExpr(a)).toTex({ parenthesis: 'auto', implicit: 'hide' }), false);
  } catch {}
  return fmt(a);
}
