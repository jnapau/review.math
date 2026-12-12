// Plain-text content format -> items. See FORMAT_HELP for the syntax.
export const TYPES = {
  def: 'Definition', q: 'Q & A', thm: 'Theorem', tf: 'True / False', solve: 'Reference problem', proof: 'Proof', neg: 'Negation', sort: 'Sort',
};

const START = new Set(Object.keys(TYPES));
const ALIAS = {
  '::': 'body', def: 'def', if: 'if', given: 'if', hyp: 'if', then: 'then', concl: 'then', uses: 'uses',
  rephrase: 'rephrase', equiv: 'rephrase', follows: 'follows', cor: 'follows', not: 'not',
  ans: 'ans', answer: 'ans', why: 'why', because: 'why', wrong: 'wrong', hint: 'hint', step: 'step',
  trap: 'trap', fake: 'trap', yes: 'yes', no: 'no', labels: 'labels', note: 'note', a: 'body',
};
const MULTI = new Set(['if', 'uses', 'rephrase', 'follows', 'not', 'wrong', 'hint', 'step', 'trap', 'yes', 'no', 'ans']);

export const FORMAT_HELP = `% Lines starting with % are comments. Use $...$ for math.
% Optional: a "## Topic" line puts the items below it into that topic
## Topic name

def: Vector space :: A set $V$ with addition and scalar multiplication satisfying …
def: Subspace
:: A subset $W\\subseteq V$ that is itself a vector space under the same operations.

thm: Rank–Nullity Theorem
if: $T: V\\to W$ is linear
if: $V$ is finite-dimensional
then: $\\dim V = \\operatorname{rank} T + \\operatorname{nullity} T$
rephrase: The dimension of a finite-dimensional domain is the sum of the dimensions of the kernel and image.
follows: If $T$ is injective, then $\\ker T=\\{0\\}$ and $\\dim V=\\dim(\\operatorname{im}T)$.
not: If $\\dim V=\\dim W$, then every linear map $T:V\\to W$ is injective.
% optional trap: a plausible hypothesis that is NOT needed
trap: $W$ is finite-dimensional

tf: Every square matrix is diagonalizable.
ans: false
why: $\\begin{pmatrix}0&1\\\\0&0\\end{pmatrix}$ is not diagonalizable.
% optional wrong: tempting but incorrect justifications
wrong: Every matrix has $n$ eigenvalues counted with multiplicity.

proof: If $AB=I$ for square $A,B$ then $BA=I$.
step: Since $AB=I$, $\\det A\\det B=1$ so $A$ is invertible.
step: Then $B = A^{-1}AB = A^{-1}$.
step: Hence $BA=A^{-1}A=I$.
trap: Since matrix multiplication is commutative, $BA=AB=I$.

neg: $\\forall \\varepsilon>0\\ \\exists \\delta>0: |x-a|<\\delta \\Rightarrow |f(x)-f(a)|<\\varepsilon$
ans: $\\exists \\varepsilon>0\\ \\forall \\delta>0\\ \\exists x: |x-a|<\\delta \\wedge |f(x)-f(a)|\\ge\\varepsilon$

sort: Is it a subspace of $\\mathbb{R}^2$?
labels: Subspace | Not a subspace
yes: $\\{(x,0)\\}$
no: $\\{(x,1)\\}$

q: Any question :: Any answer`;

export function parse(text) {
  const lines = text.replace(/\r/g, '').split('\n');
  const items = [];
  const errors = [];
  let cur = null;
  let last = null; // last field for continuation
  let topicName = null;

  const finish = () => {
    if (!cur) return;
    const { item, error } = build(cur);
    if (error) errors.push({ line: cur.line, msg: error });
    else items.push({ ...item, _topic: cur.topic, _line: cur.line });
    cur = null; last = null;
  };

  lines.forEach((raw, i) => {
    const line = raw.replace(/\s+$/, '');
    const n = i + 1;
    if (!line.trim()) return;
    if (/^\s*%/.test(line)) return;
    const h = line.match(/^\s*##\s+(.+)$/);
    if (h) { finish(); topicName = h[1].trim(); return; }
    if (/^\s*#\s/.test(line)) return; // top-level headings ignored
    const m = line.match(/^\s*(::|[a-zA-Z]+)\s*:\s?(.*)$/) || line.match(/^\s*(::)\s?(.*)$/);
    let key = m ? m[1].toLowerCase() : null;
    if (m && m[1] === '::') key = '::';
    if (key && START.has(key)) {
      finish();
      cur = { type: key, line: n, topic: topicName, head: '', f: {} };
      let rest = m[2] || '';
      const split = rest.split(/\s::\s?/);
      cur.head = split[0].trim();
      last = { k: 'head' };
      if (split.length > 1) { cur.f.body = split.slice(1).join(' :: ').trim(); last = { k: 'body' }; }
      return;
    }
    if (key && ALIAS[key] && cur) {
      const k = ALIAS[key];
      const val = (m[2] || '').trim();
      if (MULTI.has(k)) { (cur.f[k] ||= []).push(val); last = { k, multi: true }; }
      else { cur.f[k] = val; last = { k }; }
      return;
    }
    // continuation
    if (!cur) { errors.push({ line: n, msg: 'Text outside an item. Start items with def:, thm:, tf:, solve:, proof:, neg:, sort: or q:' }); return; }
    const t = line.trim();
    if (last.k === 'head') cur.head += '\n' + t;
    else if (last.multi) { const arr = cur.f[last.k]; arr[arr.length - 1] += '\n' + t; }
    else cur.f[last.k] = (cur.f[last.k] ? cur.f[last.k] + '\n' : '') + t;
  });
  finish();
  return { items, errors };
}

function build(c) {
  const f = c.f, h = c.head;
  const need = (cond, msg) => (cond ? null : msg);
  let item, err;
  switch (c.type) {
    case 'def':
      err = need(h && (f.body || f.def), 'Definition needs a term and ":: definition"');
      item = { type: 'def', data: { term: h, def: f.body || f.def || '', note: f.note } };
      break;
    case 'q':
      err = need(h && f.body, 'Q&A needs "q: question" and ":: answer" (or a: answer)');
      item = { type: 'q', data: { q: h, a: f.body || '', note: f.note } };
      break;
    case 'thm':
      err = need(f.then, 'Theorem needs a "then:" line');
      item = { type: 'thm', data: { name: h, hyps: (f.if || []).filter(Boolean), concl: f.then || '', uses: (f.uses || []).filter(Boolean), rephrases: (f.rephrase || []).filter(Boolean), follows: (f.follows || []).filter(Boolean), not: (f.not || []).filter(Boolean), traps: (f.trap || []).filter(Boolean), note: f.note || f.body } };
      break;
    case 'tf': {
      const a = (f.ans || [])[0]?.toLowerCase().trim();
      const val = ['t', 'true', 'yes', '1'].includes(a) ? true : ['f', 'false', 'no', '0'].includes(a) ? false : null;
      err = need(h, 'True/False needs a statement') || need(val !== null, 'True/False needs "ans: true" or "ans: false"');
      item = { type: 'tf', data: { stmt: h, ans: val, why: f.why || '', wrong: f.wrong || [], note: f.note } };
      break;
    }
    case 'solve':
      err = need(h, 'Solve needs a problem');
      item = { type: 'solve', data: { prob: h, ans: f.ans || [], hints: f.hint || [], steps: f.step || [], note: f.note || f.body } };
      break;
    case 'proof':
      err = need(h, 'Proof needs a statement');
      item = { type: 'proof', data: { stmt: h, steps: f.step || [], traps: f.trap || [], note: f.note || f.body } };
      break;
    case 'neg':
      err = need(h && f.ans, 'Negation needs a statement and "ans:"');
      item = { type: 'neg', data: { stmt: h, ans: (f.ans || [])[0] || '', wrong: f.wrong || [], note: f.note } };
      break;
    case 'sort': {
      const labels = (f.labels || 'Yes | No').split('|').map((s) => s.trim());
      err = need((f.yes || []).length + (f.no || []).length >= 2, 'Sort needs at least 2 "yes:"/"no:" lines');
      item = { type: 'sort', data: { prompt: h, labels: [labels[0] || 'Yes', labels[1] || 'No'], yes: f.yes || [], no: f.no || [] } };
      break;
    }
  }
  return { item, error: err };
}

// items -> text (for editing a topic)
export function serialize(items) {
  const out = [];
  for (const it of items) {
    const d = it.data, L = [];
    const multi = (k, arr) => (arr || []).forEach((v) => L.push(`${k}: ${v}`));
    switch (it.type) {
      case 'def': L.push(`def: ${d.term}`, `:: ${d.def}`); if (d.note) L.push(`note: ${d.note}`); break;
      case 'q': L.push(`q: ${d.q}`, `:: ${d.a}`); if (d.note) L.push(`note: ${d.note}`); break;
      case 'thm': L.push(`thm: ${d.name}`); multi('if', d.hyps); L.push(`then: ${d.concl}`); multi('rephrase', d.rephrases); multi('follows', d.follows); multi('not', d.not); multi('uses', d.uses); multi('trap', d.traps); if (d.note) L.push(`note: ${d.note}`); break;
      case 'tf': L.push(`tf: ${d.stmt}`, `ans: ${d.ans ? 'true' : 'false'}`); if (d.why) L.push(`why: ${d.why}`); multi('wrong', d.wrong); if (d.note) L.push(`note: ${d.note}`); break;
      case 'solve': L.push(`solve: ${d.prob}`); multi('ans', d.ans); multi('hint', d.hints); multi('step', d.steps); if (d.note) L.push(`note: ${d.note}`); break;
      case 'proof': L.push(`proof: ${d.stmt}`); multi('step', d.steps); multi('trap', d.traps); if (d.note) L.push(`note: ${d.note}`); break;
      case 'neg': L.push(`neg: ${d.stmt}`, `ans: ${d.ans}`); multi('wrong', d.wrong); if (d.note) L.push(`note: ${d.note}`); break;
      case 'sort': L.push(`sort: ${d.prompt}`, `labels: ${d.labels.join(' | ')}`); multi('yes', d.yes); multi('no', d.no); break;
    }
    out.push(L.join('\n'));
  }
  return out.join('\n\n');
}

// key used to keep progress when an item is edited as text
export function itemKey(it) {
  const d = it.data;
  const head = d.term ?? d.q ?? d.name ?? d.stmt ?? d.prob ?? d.prompt ?? '';
  return it.type + '|' + String(head).replace(/\s+/g, ' ').trim().toLowerCase();
}

export const AI_PROMPT = `Convert my notes below into flashcard items for my reviewer app. Output ONLY the items in this exact plain-text format (no markdown code fences, no commentary). Use LaTeX inside $...$ for all math. For theorem variants, only add logically equivalent rephrasings, valid consequences, and genuinely non-implied distractors when you are certain; otherwise omit those optional lines.

Item types:
- def: <term> then a line ":: <definition>"
- thm: <theorem name>, one "if:" line per hypothesis, one "then:" line for the conclusion; add optional "rephrase:" lines for equivalent wordings, "follows:" lines for further consequences, and "not:" lines for tempting statements that do NOT follow. Add "trap:" lines for plausible hypotheses that are not needed.
- tf: <statement>, "ans: true" or "ans: false", "why: <short justification or counterexample>", 1-3 "wrong:" lines with tempting but incorrect justifications
- proof: <statement>, one "step:" per proof line in order (4-8 steps), 1-2 "trap:" lines that look like proof steps but are subtly wrong
- neg: <statement with quantifiers>, "ans: <its negation>"
- sort: <question>, "labels: <A> | <B>", "yes:" lines for A examples, "no:" lines for B examples
- q: <question> then ":: <answer>"

Separate items with a blank line. Use "## <topic>" lines to group items by topic.

Example:
${FORMAT_HELP.split('\n').filter((l) => !l.startsWith('%')).join('\n')}

My notes:
`;
