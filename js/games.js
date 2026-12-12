// Session player + all game modes.
import { state, commit, item, courseOfItem, itemsOfCourse, logReview } from './store.js';
import { rate, srsOf } from './srs.js';
import { fmt, esc, checkAnswer, previewInput, showAnswer } from './mathx.js';
import { sfx, rightFx, wrongFx, burst, haptic, shake, pop } from './fx.js';
import { h, $, $$, toast } from './ui.js';

let S = null;
export const hasSession = () => !!S && !S.ended;
export const endSessionNow = () => { if (S) { clearInterval(S.timer); S = null; } };

const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const norm = (s) => String(s).replace(/\s+/g, ' ').trim().toLowerCase();
const GRADE_LABEL = ['Again', 'Hard', 'Good', 'Easy'];

// opts: { title, mode: 'routine'|'practice'|'exam', hearts: bool, timeLimit: seconds, onMore: fn }
export function startSession(ids, opts = {}) {
  endSessionNow();
  S = {
    queue: ids.slice(), pos: 0, mode: opts.mode || 'routine', title: opts.title || 'Review',
    hearts: opts.hearts ? 3 : null, timeLimit: opts.timeLimit || null, start: Date.now(),
    results: [], combo: 0, maxCombo: 0, xp: 0, requeued: {}, intro: {}, keys: {}, ended: false, onMore: opts.onMore || null,
  };
  if (location.hash === '#/play') renderSession(document.getElementById('view'));
  else location.hash = '#/play';
}

let viewEl = null;
export function renderSession(view) {
  viewEl = view;
  view.innerHTML = `
    <div class="play">
      <div class="play-head">
        <button class="icon-btn" id="quit" title="End session (Esc)" aria-label="End session"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
        <div class="progress"><div class="progress-bar" id="pbar"></div></div>
        <div class="play-meta">
          <span class="combo" id="combo"></span>
          <span class="hearts" id="hearts"></span>
          <span class="timer" id="timer"></span>
        </div>
      </div>
      <div class="stage" id="stage"></div>
      <div class="feedback" id="feedback"></div>
    </div>`;
  $('#quit').onclick = () => end(true);
  if (S.timeLimit) {
    clearInterval(S.timer);
    S.timer = setInterval(() => {
      const left = S.timeLimit - Math.floor((Date.now() - S.start) / 1000);
      const el = $('#timer');
      if (el) { el.textContent = `${Math.floor(Math.max(0, left) / 60)}:${String(Math.max(0, left) % 60).padStart(2, '0')}`; el.classList.toggle('low', left <= 60); }
      if (left <= 0) { clearInterval(S.timer); end(false, 'Time is up!'); }
    }, 500);
  }
  showCurrent();
}

function updateHead() {
  const pb = $('#pbar'); if (!pb) return;
  pb.style.width = `${Math.min(100, (S.pos / Math.max(1, S.queue.length)) * 100)}%`;
  const c = $('#combo');
  c.textContent = S.combo >= 2 ? `×${S.combo}` : '';
  c.classList.toggle('hot', S.combo >= 5);
  const hs = $('#hearts');
  hs.innerHTML = S.hearts == null ? '' : [0, 1, 2].map((i) => `<svg viewBox="0 0 24 24" class="heart ${i < S.hearts ? 'full' : ''}"><path d="M12 21s-7.5-4.6-9.7-9.3C.7 8.2 3 4.5 6.6 4.5c2.1 0 3.6 1.2 5.4 3.2 1.8-2 3.3-3.2 5.4-3.2 3.6 0 5.9 3.7 4.3 7.2C19.5 16.4 12 21 12 21z"/></svg>`).join('');
}

function showCurrent() {
  if (!S) return;
  S.keys = {};
  $('#feedback').className = 'feedback';
  $('#feedback').innerHTML = '';
  updateHead();
  if (S.pos >= S.queue.length || S.hearts === 0) return end(false);
  const it = item(S.queue[S.pos]);
  if (!it) { S.pos++; return showCurrent(); }
  const stage = $('#stage');
  stage.innerHTML = '';
  stage.className = 'stage enter';
  requestAnimationFrame(() => stage.classList.remove('enter'));
  const ctx = { it, stage, finish: (g, ok, fb) => finish(it, g, ok, fb) };
  const isNew = !srsOf(it).seen;
  if (S.mode !== 'exam' && isNew && ['thm', 'proof', 'neg'].includes(it.type) && !S.intro[it.id]) return intro(ctx);
  (RENDER[it.type] || flashcard)(ctx);
  window.scrollTo({ top: 0 });
}

function finish(it, grade, correct, fb = {}) {
  if (!S || S.ended) return;
  S.keys = {};
  const wasNew = rate(it, grade);
  logReview(correct, wasNew);
  S.results.push({ id: it.id, grade, correct });
  if (correct) { S.combo++; S.maxCombo = Math.max(S.maxCombo, S.combo); S.xp += 10 + Math.min(S.combo, 10) * 2; }
  else {
    S.combo = 0;
    if (S.hearts != null && grade === 0) { S.hearts--; sfx.heart(); }
  }
  if (grade === 0 && S.mode !== 'exam' && (S.requeued[it.id] || 0) < 2) {
    S.requeued[it.id] = (S.requeued[it.id] || 0) + 1;
    const at = Math.min(S.queue.length, S.pos + 3 + Math.floor(Math.random() * 3));
    S.queue.splice(at, 0, it.id);
  }
  state.meta.xp = (state.meta.xp || 0) + (correct ? 10 : 2);
  commit({ silent: true });
  updateHead();
  if (fb.auto) return next();
  const box = $('#feedback');
  const kind = fb.kind || (correct ? (grade === 1 ? 'meh' : 'good') : 'bad');
  box.className = `feedback show ${kind}`;
  box.innerHTML = `
    <div class="fb-inner">
      <div class="fb-text">
        <div class="fb-title">${esc(fb.title || (correct ? pickPraise() : 'Not quite'))}</div>
        ${fb.html ? `<div class="fb-body">${fb.html}</div>` : ''}
      </div>
      <button class="btn ${kind === 'bad' ? 'danger' : 'primary'} fb-next" id="next">Continue <kbd>↵</kbd></button>
    </div>`;
  const nb = $('#next');
  nb.onclick = next;
  setTimeout(() => nb.focus({ preventScroll: true }), 50);
  S.keys = { Enter: next, ' ': next };
}

const PRAISE = ['Correct!', 'Nice!', 'Exactly.', 'Well done!', 'Sharp!', 'Yes!', 'Nailed it.'];
const pickPraise = () => (S.combo >= 5 ? `On fire — ${S.combo} in a row!` : PRAISE[Math.floor(Math.random() * PRAISE.length)]);

function next() {
  if (!S) return;
  sfx.whoosh();
  S.pos++;
  showCurrent();
}

function end(quit = false, reason = '') {
  if (!S || S.ended) return;
  clearInterval(S.timer);
  S.ended = true;
  S.keys = {};
  const done = S.results.length;
  if (!done) { S = null; location.hash = '#/'; return; }
  const firstTry = {};
  S.results.forEach((r) => { if (!(r.id in firstTry)) firstTry[r.id] = r.correct; });
  const ids = Object.keys(firstTry);
  const okCount = ids.filter((k) => firstTry[k]).length;
  const pct = Math.round((okCount / ids.length) * 100);
  const missed = ids.filter((k) => !firstTry[k]).map(item).filter(Boolean);
  const mins = Math.max(1, Math.round((Date.now() - S.start) / 60000));
  if (pct >= 60) { sfx.done(); burst(110); } else sfx.tap();
  const R = 52, C = 2 * Math.PI * R;
  const title = reason || (S.hearts === 0 ? 'Out of hearts' : quit ? 'Session ended' : pct >= 90 ? 'Excellent!' : pct >= 70 ? 'Great work!' : pct >= 50 ? 'Good effort' : 'Keep at it — repetition wins');
  $('#stage').innerHTML = `
    <div class="end">
      <div class="ring-wrap">
        <svg viewBox="0 0 120 120" class="ring"><circle cx="60" cy="60" r="${R}" class="ring-bg"/><circle cx="60" cy="60" r="${R}" class="ring-fg" style="stroke-dasharray:${C};stroke-dashoffset:${C}" id="ringfg"/></svg>
        <div class="ring-label"><b>${pct}%</b><span>first try</span></div>
      </div>
      <h2>${esc(title)}</h2>
      <div class="end-stats">
        <div><b>${ids.length}</b><span>items</span></div>
        <div><b>${S.maxCombo}</b><span>best combo</span></div>
        <div><b>+${S.xp}</b><span>XP</span></div>
        <div><b>${mins}</b><span>min</span></div>
      </div>
      ${missed.length ? `<div class="missed"><h3>Review these again</h3>${missed.slice(0, 8).map((m) => `<div class="missed-item">${miniLabel(m)}</div>`).join('')}<p class="muted small">They'll come back soon in your routine.</p></div>` : ''}
      <div class="row center gap wrap">
        ${S.onMore ? '<button class="btn primary" id="more">Keep going <kbd>↵</kbd></button>' : ''}
        <a class="btn ghost" href="#/">Home</a>
      </div>
    </div>`;
  $('#feedback').className = 'feedback';
  $('#pbar').style.width = '100%';
  requestAnimationFrame(() => setTimeout(() => { const r = $('#ringfg'); if (r) r.style.strokeDashoffset = C * (1 - pct / 100); }, 60));
  const onMore = S.onMore;
  if (onMore) { $('#more').onclick = () => onMore(); S.keys = { Enter: () => onMore() }; }
  else S.keys = { Enter: () => (location.hash = '#/') };
}

export function miniLabel(it) {
  const d = it.data;
  const head = { def: d.term, q: d.q, thm: d.name || d.concl, tf: d.stmt, solve: d.prob, proof: d.stmt, neg: d.stmt, sort: d.prompt }[it.type];
  return `<span class="type-dot t-${it.type}"></span><span>${fmt(head)}</span>`;
}

// global keys
document.addEventListener('keydown', (e) => {
  if (!S || location.hash !== '#/play') return;
  if (e.key === 'Escape') { if (!S.ended) end(true); return; }
  const tag = (e.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea') return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const fn = S.keys[e.key] || S.keys[e.key.toLowerCase()];
  if (fn) { e.preventDefault(); fn(e); }
});

// ---------- shared pieces ----------
function tag(text, cls = '') { return `<div class="mode-tag ${cls}">${esc(text)}</div>`; }

function poolOf(it, type) {
  const c = courseOfItem(it);
  const pool = c ? itemsOfCourse(c.id) : state.items;
  const same = pool.filter((x) => x.type === type && x.id !== it.id);
  return shuffle(same).sort((a, b) => (b.topicId === it.topicId) - (a.topicId === it.topicId));
}

function distinct(cands, n, exclude) {
  const seen = new Set(exclude.map(norm));
  const out = [];
  for (const c of cands) { const k = norm(c); if (!c || seen.has(k)) continue; seen.add(k); out.push(c); if (out.length >= n) break; }
  return out;
}

// single-choice options; onPick(index, button)
function options(container, opts, onPick) {
  const wrap = h('<div class="opts"></div>');
  opts.forEach((o, i) => {
    const b = h(`<button class="opt"><span class="opt-key">${i + 1}</span><span class="opt-body">${fmt(o)}</span></button>`);
    b.onclick = () => { if (wrap.dataset.locked) return; wrap.dataset.locked = 1; onPick(i, b, wrap); };
    wrap.appendChild(b);
    S.keys[String(i + 1)] = () => b.click();
  });
  container.appendChild(wrap);
  return wrap;
}

function selfRate(container, onRate, { labels = GRADE_LABEL, show = [0, 1, 2, 3] } = {}) {
  const wrap = h('<div class="rate"></div>');
  show.forEach((g, i) => {
    const b = h(`<button class="rate-btn g${g}"><span>${labels[g]}</span><kbd>${i + 1}</kbd></button>`);
    b.onclick = () => { sfx.tap(); onRate(g); };
    wrap.appendChild(b);
    S.keys[String(i + 1)] = () => b.click();
  });
  container.appendChild(wrap);
  return wrap;
}

// ---------- full item view (intro cards + library) ----------
export function renderFull(it) {
  const d = it.data;
  const note = d.note ? `<div class="note">${fmt(d.note)}</div>` : '';
  switch (it.type) {
    case 'def': return `<div class="full"><div class="full-head">${fmt(d.term)}</div><div>${fmt(d.def)}</div>${note}</div>`;
    case 'q': return `<div class="full"><div class="full-head">${fmt(d.q)}</div><div>${fmt(d.a)}</div>${note}</div>`;
    case 'thm': return `<div class="full">${thmBlock(d)}${d.uses?.length ? `<div class="muted small">Uses: ${d.uses.map(fmt).join(', ')}</div>` : ''}${note}</div>`;
    case 'tf': return `<div class="full"><div class="full-head">${fmt(d.stmt)}</div><div><span class="pill ${d.ans ? 'good' : 'bad'}">${d.ans ? 'True' : 'False'}</span> ${fmt(d.why)}</div>${note}</div>`;
    case 'solve': return `<div class="full"><div class="full-head">${fmt(d.prob)}</div>${d.ans.length ? `<div><span class="lbl">Answer</span> ${showAnswer(d.ans[0])}</div>` : ''}${d.steps.length ? `<ol class="steps">${d.steps.map((s) => `<li>${fmt(s)}</li>`).join('')}</ol>` : ''}${note}</div>`;
    case 'proof': return `<div class="full"><div class="full-head">${fmt(d.stmt)}</div><ol class="steps">${d.steps.map((s) => `<li>${fmt(s)}</li>`).join('')}</ol>${note}</div>`;
    case 'neg': return `<div class="full"><div class="full-head">${fmt(d.stmt)}</div><div><span class="lbl">Negation</span> ${fmt(d.ans)}</div>${note}</div>`;
    case 'sort': return `<div class="full"><div class="full-head">${fmt(d.prompt)}</div><div class="sort-cols"><div><span class="lbl">${esc(d.labels[0])}</span>${d.yes.map((y) => `<div>${fmt(y)}</div>`).join('')}</div><div><span class="lbl">${esc(d.labels[1])}</span>${d.no.map((y) => `<div>${fmt(y)}</div>`).join('')}</div></div></div>`;
  }
  return '';
}

function thmBlock(d, { hideHyp = -1, hideConcl = false, hideHyps = false } = {}) {
  return `<div class="thm">
    ${d.name ? `<div class="thm-name">${fmt(d.name)}</div>` : ''}
    ${d.hyps.length ? `<div class="thm-sec"><span class="lbl">If</span><ul>${hideHyps ? '<li class="blank">?</li>' : d.hyps.map((x, i) => (i === hideHyp ? '<li class="blank">?</li>' : `<li>${fmt(x)}</li>`)).join('')}</ul></div>` : ''}
    <div class="thm-sec"><span class="lbl">Then</span><div>${hideConcl ? '<span class="blank">?</span>' : fmt(d.concl)}</div></div>
  </div>`;
}

function intro(ctx) {
  const { it, stage } = ctx;
  S.intro[it.id] = true;
  stage.innerHTML = `${tag('New — read it, then you\'ll be quizzed', 'new')}<div class="card big">${renderFull(it)}</div>`;
  const b = h('<button class="btn primary wide">Got it <kbd>↵</kbd></button>');
  stage.appendChild(b);
  const go = () => {
    sfx.tap();
    const at = Math.min(S.queue.length, S.pos + 2 + Math.floor(Math.random() * 2));
    S.queue.splice(at, 0, it.id);
    S.pos++;
    showCurrent();
  };
  b.onclick = go;
  S.keys = { Enter: go, ' ': go };
}

// ---------- FLASHCARD (def, q) ----------
function flashcard(ctx) {
  const { it, stage } = ctx, d = it.data;
  const isDef = it.type === 'def';
  const reverse = isDef && srsOf(it).reps >= 2 && Math.random() < 0.3;
  const front = isDef ? (reverse ? d.def : d.term) : d.q;
  const back = isDef ? (reverse ? d.term : d.def) : d.a;
  stage.innerHTML = `${tag(isDef ? (reverse ? 'Name the term' : 'Definition') : 'Flashcard')}
    <div class="flip" id="card" tabindex="0">
      <div class="flip-inner">
        <div class="face front"><div class="face-body">${fmt(front)}</div><div class="face-hint">tap or space to flip</div></div>
        <div class="face back"><div class="face-label">${isDef ? (reverse ? 'Term' : 'Definition') : 'Answer'}</div><div class="face-body">${fmt(back)}</div>${d.note ? `<div class="note">${fmt(d.note)}</div>` : ''}</div>
      </div>
      <div class="swipe-tag left">Again</div><div class="swipe-tag right">Good</div>
    </div>
    <div id="rateSlot" class="rate-slot"><p class="muted small center">Try to recall it first — then flip.</p></div>`;
  const card = $('#card');
  let flipped = false;
  const rateIt = (g, dir) => {
    card.classList.add(dir || (g === 0 ? 'fly-left' : 'fly-right'));
    if (g === 0) { sfx.wrong(); haptic(30); } else sfx.correct(S.combo);
    setTimeout(() => ctx.finish(g, g >= 2, { auto: true }), 260);
  };
  const flip = () => {
    if (flipped) return;
    flipped = true; card.classList.add('flipped'); sfx.flip();
    const slot = $('#rateSlot'); slot.innerHTML = '';
    selfRate(slot, (g) => rateIt(g));
    S.keys[' '] = () => rateIt(2);
    S.keys.Enter = () => rateIt(2);
  };
  S.keys[' '] = flip; S.keys.Enter = flip;
  // tap + swipe
  let sx = null, dx = 0, moved = false;
  card.addEventListener('pointerdown', (e) => { sx = e.clientX; dx = 0; moved = false; card.setPointerCapture(e.pointerId); });
  card.addEventListener('pointermove', (e) => {
    if (sx == null) return; dx = e.clientX - sx;
    if (Math.abs(dx) > 8) moved = true;
    if (flipped && moved) { card.style.transform = `translateX(${dx}px) rotate(${dx / 25}deg)`; card.classList.toggle('lean-left', dx < -60); card.classList.toggle('lean-right', dx > 60); }
  });
  const up = () => {
    if (sx == null) return; sx = null;
    if (!moved) { flip(); return; }
    if (flipped && Math.abs(dx) > 90) { card.style.transform = ''; rateIt(dx < 0 ? 0 : 2, dx < 0 ? 'fly-left' : 'fly-right'); }
    else { card.style.transform = ''; card.classList.remove('lean-left', 'lean-right'); }
  };
  card.addEventListener('pointerup', up);
  card.addEventListener('pointercancel', up);
}

// ---------- THEOREM QUEST (thm) ----------
function theorem(ctx) {
  const { it, stage } = ctx, d = it.data;
  const others = poolOf(it, 'thm');
  const otherConcl = distinct(others.map((o) => o.data.concl), 3, [d.concl]);
  const otherHyps = distinct([...shuffle(d.traps || []), ...others.flatMap((o) => o.data.hyps)], 4, d.hyps);
  const otherNames = distinct(others.map((o) => o.data.name).filter(Boolean), 3, [d.name]);
  const rephrases = d.rephrases || [], follows = d.follows || [], notFollow = d.not || [];
  const otherRephrases = distinct(others.flatMap((o) => o.data.rephrases || []), 3, rephrases);
  const variants = [];
  if (otherConcl.length >= 1) variants.push('concl');
  if (d.hyps.length >= 1 && otherHyps.length >= 1) variants.push('need');
  if (d.hyps.length >= 2 && otherHyps.length >= 1) variants.push('missing');
  if (d.name && otherNames.length >= 1) variants.push('name');
  if (d.hyps.length >= 1) variants.push('direction', 'contrapositive');
  if (rephrases.length) variants.push('rephrase');
  if (follows.length && notFollow.length) variants.push('implication');
  if (!variants.length) return recallThm(ctx);
  const v = variants[Math.floor(Math.random() * variants.length)];
  const correctFb = { html: `<div class="fb-thm">${thmBlock(d)}</div>` };

  if (v === 'concl') {
    stage.innerHTML = `${tag('Theorem Fluency · What follows?')}<div class="card big">${thmBlock(d, { hideConcl: true })}</div>`;
    const opts = shuffle([d.concl, ...otherConcl]);
    options(stage, opts, (i, b, wrap) => judge(opts[i] === d.concl, b, wrap, opts.indexOf(d.concl)));
  } else if (v === 'name') {
    stage.innerHTML = `${tag('Theorem Fluency · Name this result')}<div class="card big">${thmBlock({ ...d, name: '' })}</div>`;
    const opts = shuffle([d.name, ...otherNames]);
    options(stage, opts, (i, b, wrap) => judge(opts[i] === d.name, b, wrap, opts.indexOf(d.name)));
  } else if (v === 'missing') {
    const hide = Math.floor(Math.random() * d.hyps.length);
    stage.innerHTML = `${tag('Theorem Fluency · Missing hypothesis')}<div class="card big">${thmBlock(d, { hideHyp: hide })}</div>`;
    const opts = shuffle([d.hyps[hide], ...otherHyps.slice(0, 3)]);
    options(stage, opts, (i, b, wrap) => judge(opts[i] === d.hyps[hide], b, wrap, opts.indexOf(d.hyps[hide])));
  } else if (v === 'direction') {
    const assumptions = d.hyps.join('; ');
    const forward = `If ${assumptions}, then ${d.concl}.`;
    const reverse = `If ${d.concl}, then ${assumptions}.`;
    stage.innerHTML = `${tag('Theorem Fluency · Which direction is guaranteed?')}<div class="card big">${thmBlock(d)}</div>`;
    const opts = shuffle([forward, reverse]);
    options(stage, opts, (i, b, wrap) => judge(opts[i] === forward, b, wrap, opts.indexOf(forward)));
  } else if (v === 'contrapositive') {
    const correct = 'If the conclusion fails, at least one of the hypotheses must fail.';
    stage.innerHTML = `${tag('Theorem Fluency · Contrapositive')}<div class="card big">${thmBlock(d)}<p class="muted small">Suppose the conclusion is false. What must be true?</p></div>`;
    const opts = shuffle([correct, 'All the hypotheses must be false.', 'The conclusion can fail even when every hypothesis holds.']);
    options(stage, opts, (i, b, wrap) => judge(opts[i] === correct, b, wrap, opts.indexOf(correct)));
  } else if (v === 'rephrase') {
    const correct = rephrases[Math.floor(Math.random() * rephrases.length)];
    const reverse = `If ${d.concl}, then ${d.hyps.join('; ')}.`;
    const distractors = distinct([...otherRephrases, reverse, ...notFollow], 3, [correct]);
    const opts = shuffle([correct, ...distractors]);
    stage.innerHTML = `${tag('Theorem Fluency · Equivalent wording')}<div class="card big">${thmBlock(d)}<p class="muted small">Which wording expresses the same result?</p></div>`;
    options(stage, opts, (i, b, wrap) => judge(opts[i] === correct, b, wrap, opts.indexOf(correct)));
  } else if (v === 'implication') {
    const correct = follows[Math.floor(Math.random() * follows.length)];
    const distractors = distinct(notFollow, 3, [correct]);
    const opts = shuffle([correct, ...distractors]);
    stage.innerHTML = `${tag('Theorem Fluency · What else follows?')}<div class="card big">${thmBlock(d)}<p class="muted small">Which additional statement is guaranteed by this theorem?</p></div>`;
    options(stage, opts, (i, b, wrap) => judge(opts[i] === correct, b, wrap, opts.indexOf(correct)));
  } else if (v === 'need') {
    stage.innerHTML = `${tag('Theorem Fluency · Select a sufficient hypothesis set')}<div class="card big">${thmBlock(d, { hideHyps: true })}</div>`;
    const opts = shuffle([...d.hyps, ...otherHyps.slice(0, Math.max(2, 6 - d.hyps.length))]);
    const wrap = h('<div class="chips"></div>');
    const sel = new Set();
    opts.forEach((o, i) => {
      const b = h(`<button class="chip"><span class="opt-key">${i + 1}</span><span>${fmt(o)}</span></button>`);
      b.onclick = () => { if (wrap.dataset.locked) return; sfx.tap(); sel.has(i) ? sel.delete(i) : sel.add(i); b.classList.toggle('on', sel.has(i)); };
      wrap.appendChild(b);
      S.keys[String(i + 1)] = () => b.click();
    });
    stage.appendChild(wrap);
    const check = h('<button class="btn primary wide">Check <kbd>↵</kbd></button>');
    stage.appendChild(check);
    const doCheck = () => {
      if (wrap.dataset.locked) return;
      wrap.dataset.locked = 1;
      const need = new Set(d.hyps.map(norm));
      let ok = true;
      [...wrap.children].forEach((b, i) => {
        const isNeed = need.has(norm(opts[i])), picked = sel.has(i);
        if (isNeed && picked) b.classList.add('right');
        else if (isNeed && !picked) { b.classList.add('missed'); ok = false; }
        else if (!isNeed && picked) { b.classList.add('wrong'); ok = false; }
      });
      check.remove();
      if (ok) { rightFx(stage, S.combo + 1); ctx.finish(2, true, correctFb); }
      else { wrongFx(stage); ctx.finish(0, false, { title: 'Not exactly — the theorem’s hypotheses form a sufficient set', html: correctFb.html }); }
    };
    check.onclick = doCheck;
    S.keys.Enter = doCheck;
  }

  function judge(ok, btn, wrap, rightIdx) {
    const btns = [...wrap.children];
    btns[rightIdx].classList.add('right');
    if (ok) { rightFx(btn, S.combo + 1); ctx.finish(2, true, correctFb); }
    else { btn.classList.add('wrong'); wrongFx(stage); ctx.finish(0, false, correctFb); }
  }
}

function recallThm(ctx) {
  const { it, stage } = ctx, d = it.data;
  stage.innerHTML = `${tag('Theorem · State it fully')}<div class="card big"><div class="thm">${d.name ? `<div class="thm-name">${fmt(d.name)}</div>` : ''}<p class="muted">Recall every hypothesis and the conclusion.</p></div><div id="reveal" class="reveal"></div></div><div id="slot"></div>`;
  const show = h('<button class="btn primary wide">Reveal <kbd>↵</kbd></button>');
  $('#slot').appendChild(show);
  const go = () => {
    sfx.flip();
    $('#reveal').innerHTML = thmBlock({ ...d, name: '' });
    $('#slot').innerHTML = '<p class="muted small center">Did you get every hypothesis?</p>';
    selfRate($('#slot'), (g) => ctx.finish(g, g >= 2, { auto: true }));
  };
  show.onclick = go; S.keys.Enter = go; S.keys[' '] = go;
}

// ---------- VERDICT (tf) ----------
function verdict(ctx) {
  const { it, stage } = ctx, d = it.data;
  stage.innerHTML = `${tag('Verdict · True or false?')}<div class="card big statement">${fmt(d.stmt)}</div>
    <div class="tf-row"><button class="tf-btn t" id="bt"><kbd>T</kbd>True</button><button class="tf-btn f" id="bf"><kbd>F</kbd>False</button></div><div id="why"></div>`;
  let locked = false;
  const pick = (val) => {
    if (locked) return; locked = true;
    const btn = val ? $('#bt') : $('#bf');
    btn.classList.add('chosen');
    $('#bt').disabled = $('#bf').disabled = true;
    const whyHtml = d.why ? `<b>${d.ans ? 'True' : 'False'}.</b> ${fmt(d.why)}` : `<b>${d.ans ? 'True' : 'False'}.</b>`;
    if (val !== d.ans) {
      btn.classList.add('wrong'); (d.ans ? $('#bt') : $('#bf')).classList.add('right');
      wrongFx(stage);
      return ctx.finish(0, false, { title: `It's ${d.ans ? 'true' : 'false'}`, html: whyHtml });
    }
    btn.classList.add('right'); sfx.correct(S.combo); pop(btn);
    if (!d.why) { rightFx(stage, S.combo + 1); return ctx.finish(2, true, {}); }
    // step 2: justification
    const pool = poolOf(it, 'tf');
    const distract = distinct([...shuffle(d.wrong || []), ...pool.filter((p) => p.data.ans === d.ans).map((p) => p.data.why), ...pool.map((p) => p.data.why)], 3, [d.why]);
    const whyEl = $('#why');
    if (distract.length >= 1) {
      whyEl.innerHTML = `<div class="step2">Correct verdict! Now — <b>why?</b></div>`;
      const opts = shuffle([d.why, ...distract]);
      options(whyEl, opts, (i, b, wrap) => {
        const ri = opts.indexOf(d.why);
        wrap.children[ri].classList.add('right');
        if (i === ri) { rightFx(b, S.combo + 1); ctx.finish(2, true, { title: 'Verdict and reason — perfect.' }); }
        else { b.classList.add('wrong'); shake(b); sfx.wrong(); haptic(30); ctx.finish(1, false, { kind: 'meh', title: 'Right verdict, wrong reason', html: fmt(d.why) }); }
      });
    } else {
      whyEl.innerHTML = `<div class="step2">Correct verdict! Justify it in your head, then check.</div><div class="card reveal-why">${fmt(d.why)}</div><p class="muted small center">Did your reasoning match?</p>`;
      selfRate(whyEl, (g) => ctx.finish(g, g >= 2, { auto: true }), { labels: ['No', 'Partly', 'Yes', 'Yes'], show: [1, 2] });
    }
  };
  $('#bt').onclick = () => pick(true);
  $('#bf').onclick = () => pick(false);
  S.keys = { t: () => pick(true), f: () => pick(false), ArrowLeft: () => pick(true), ArrowRight: () => pick(false) };
}

// ---------- WORKBENCH (solve) ----------
function workbench(ctx) {
  const { it, stage } = ctx, d = it.data;
  const auto = d.ans.length > 0;
  stage.innerHTML = `${tag('Workbench · Solve')}<div class="card big">${fmt(d.prob)}</div>
    <div id="hints" class="hints"></div>
    ${auto ? `<div class="answer-box"><input class="input answer" id="ans" placeholder="Your answer  e.g. -2, 3/4, [1,2;3,4], {1,2}" autocomplete="off" autocapitalize="off" spellcheck="false"><div class="preview" id="prev"></div></div><div class="row gap wrap" id="actions"><button class="btn primary" id="check">Check <kbd>↵</kbd></button>` : '<div class="row gap wrap" id="actions">'}
      ${d.hints.length ? `<button class="btn ghost" id="hint">Hint (${d.hints.length})</button>` : ''}
      <button class="btn ghost" id="paper">${auto ? 'Solved on paper' : 'Show solution'}</button>
      ${auto ? '<button class="btn ghost subtle" id="giveup">Give up</button>' : ''}
    </div>`;
  let hintsUsed = 0, attempts = 0, done = false;
  const solHtml = () => `${d.ans.length ? `<div><span class="lbl">Answer</span> ${showAnswer(d.ans[0])}</div>` : ''}${d.steps.length ? `<ol class="steps">${d.steps.map((s) => `<li>${fmt(s)}</li>`).join('')}</ol>` : ''}${d.note ? `<div class="note">${fmt(d.note)}</div>` : ''}`;
  const hb = $('#hint');
  if (hb) hb.onclick = () => {
    if (hintsUsed >= d.hints.length || done) return;
    sfx.hint();
    $('#hints').appendChild(h(`<div class="hint"><span class="lbl">Hint ${hintsUsed + 1}</span> ${fmt(d.hints[hintsUsed])}</div>`));
    hintsUsed++;
    hb.textContent = hintsUsed < d.hints.length ? `Hint (${d.hints.length - hintsUsed})` : 'No more hints';
    hb.disabled = hintsUsed >= d.hints.length;
  };
  const paper = () => {
    if (done) return; done = true;
    sfx.flip();
    $('#actions').remove();
    const inp = $('#ans'); if (inp) inp.disabled = true;
    const box = h(`<div class="card solution">${solHtml()}<p class="muted small center">How did you do?</p></div>`);
    stage.appendChild(box);
    selfRate(box, (g) => ctx.finish(g, g >= 2, { auto: true }));
  };
  $('#paper').onclick = paper;
  if (!auto) { S.keys.Enter = paper; return; }
  const inp = $('#ans');
  setTimeout(() => inp.focus({ preventScroll: true }), 80);
  inp.addEventListener('input', () => { $('#prev').innerHTML = previewInput(inp.value); inp.classList.remove('bad'); });
  const check = () => {
    if (done || !inp.value.trim()) return;
    attempts++;
    if (checkAnswer(inp.value, d.ans)) {
      done = true; inp.classList.add('good'); inp.disabled = true; $('#actions').remove();
      rightFx(inp, S.combo + 1);
      const g = hintsUsed === 0 && attempts === 1 ? 2 : 1;
      ctx.finish(g, true, { title: g === 2 ? pickPraise() : 'Correct (with help)', html: solHtml() });
    } else {
      inp.classList.add('bad'); shake(inp, true); sfx.wrong(); haptic([30, 30, 30]);
      if (attempts >= 3) {
        done = true; inp.disabled = true; $('#actions').remove();
        wrongFx(stage);
        ctx.finish(0, false, { title: 'Here\'s the solution', html: solHtml() });
      } else { $('#prev').innerHTML = `<span class="bad-text">Not quite — ${3 - attempts} ${3 - attempts === 1 ? 'try' : 'tries'} left</span>`; }
    }
  };
  $('#check').onclick = check;
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); check(); } });
  $('#giveup').onclick = () => { if (done) return; done = true; $('#actions').remove(); inp.disabled = true; sfx.wrong(); ctx.finish(0, false, { title: 'Solution', html: solHtml() }); };
}

// ---------- PROOF BUILDER (proof) ----------
function proofBuilder(ctx) {
  const { it, stage } = ctx, d = it.data;
  if (d.steps.length < 2) return writeProof(ctx);
  const lines = shuffle([...d.steps.map((t, i) => ({ t, i })), ...(d.traps || []).map((t) => ({ t, i: -1 }))]);
  stage.innerHTML = `${tag('Proof Builder · Tap lines in order')}<div class="card big statement"><span class="lbl">Prove</span> ${fmt(d.stmt)}</div>
    <div class="proof-area"><div class="proof-list" id="placed"><div class="proof-empty">Your proof (${d.steps.length} lines)</div></div></div>
    <div class="proof-pool" id="pool"></div>
    <div class="row gap wrap"><button class="btn primary" id="pcheck" disabled>Check <kbd>↵</kbd></button><button class="btn ghost" id="write">Write it myself</button><button class="btn ghost subtle" id="pgive">Show proof</button></div>
    ${d.traps?.length ? '<p class="muted small">Careful: some lines are traps that don\'t belong.</p>' : ''}`;
  const placed = []; // indices into lines
  const locked = new Set(); // positions confirmed correct
  let attempts = 0, done = false;
  const draw = () => {
    const P = $('#placed'), Q = $('#pool');
    P.innerHTML = placed.length ? '' : `<div class="proof-empty">Your proof (${d.steps.length} lines)</div>`;
    placed.forEach((li, pos) => {
      const b = h(`<button class="pline placed ${locked.has(pos) ? 'right locked' : ''}"><span class="pnum">${pos + 1}</span><span>${fmt(lines[li].t)}</span></button>`);
      b.onclick = () => { if (done || locked.has(pos)) return; sfx.tap(); placed.splice(pos, 1); draw(); };
      P.appendChild(b);
    });
    Q.innerHTML = '';
    lines.forEach((l, li) => {
      if (placed.includes(li)) return;
      const b = h(`<button class="pline"><span>${fmt(l.t)}</span></button>`);
      b.onclick = () => { if (done || placed.length >= d.steps.length) return; sfx.place(); placed.push(li); draw(); };
      Q.appendChild(b);
    });
    $('#pcheck').disabled = placed.length !== d.steps.length;
  };
  draw();
  const check = () => {
    if (done || placed.length !== d.steps.length) return;
    attempts++;
    const rows = [...$('#placed').children];
    let allOk = true;
    placed.forEach((li, pos) => {
      const ok = lines[li].i === pos;
      rows[pos].classList.add(ok ? 'right' : 'wrong');
      if (lines[li].i === -1) rows[pos].classList.add('trap');
      if (ok) locked.add(pos); else allOk = false;
    });
    if (allOk) {
      done = true; rightFx($('#placed'), S.combo + 1); finishUI();
      ctx.finish(attempts === 1 ? 2 : 1, true, { title: attempts === 1 ? 'Q.E.D. ∎' : 'Q.E.D. — got there!', html: d.note ? fmt(d.note) : '' });
    } else if (attempts >= 3) {
      done = true; wrongFx(stage); finishUI();
      ctx.finish(0, false, { title: 'Study the correct proof', html: `<ol class="steps">${d.steps.map((s) => `<li>${fmt(s)}</li>`).join('')}</ol>` });
    } else {
      shake($('#placed'), true); sfx.wrong(); haptic([30, 30, 30]);
      setTimeout(() => {
        // keep the correct opening lines (locked), send the rest back to the pool
        const prefix = [];
        while (prefix.length < placed.length && lines[placed[prefix.length]].i === prefix.length) prefix.push(placed[prefix.length]);
        placed.length = 0; placed.push(...prefix);
        locked.clear(); prefix.forEach((_, p) => locked.add(p));
        draw();
        toast(`${3 - attempts} ${3 - attempts === 1 ? 'try' : 'tries'} left — correct opening lines are locked`);
      }, 650);
    }
  };
  const finishUI = () => { $('#pool').innerHTML = ''; $('#pcheck').parentElement.remove(); };
  $('#pcheck').onclick = check;
  S.keys.Enter = check;
  $('#write').onclick = () => { if (!done) writeProof(ctx); };
  $('#pgive').onclick = () => {
    if (done) return; done = true; finishUI(); sfx.wrong();
    ctx.finish(0, false, { title: 'The proof', html: `<ol class="steps">${d.steps.map((s) => `<li>${fmt(s)}</li>`).join('')}</ol>` });
  };
}

function writeProof(ctx) {
  const { it, stage } = ctx, d = it.data;
  S.keys = {};
  stage.innerHTML = `${tag('Proof · Write it')}<div class="card big statement"><span class="lbl">Prove</span> ${fmt(d.stmt)}</div>
    <textarea class="input proof-write" id="pw" placeholder="Write your proof (LaTeX with $...$ is fine) — or do it on paper."></textarea>
    <div class="preview proof-prev" id="pwp"></div>
    <button class="btn primary wide" id="rev">Compare with model proof</button>`;
  const ta = $('#pw');
  ta.addEventListener('input', () => { $('#pwp').innerHTML = fmt(ta.value); });
  $('#rev').onclick = () => {
    sfx.flip();
    $('#rev').remove();
    const box = h(`<div class="card solution">${d.steps.length ? `<ol class="steps">${d.steps.map((s) => `<li>${fmt(s)}</li>`).join('')}</ol>` : ''}${d.note ? `<div class="note">${fmt(d.note)}</div>` : ''}<p class="muted small center">Every key step present and justified?</p></div>`);
    stage.appendChild(box);
    ta.blur();
    selfRate(box, (g) => ctx.finish(g, g >= 2, { auto: true }));
  };
}

// ---------- NEGATION (neg) ----------
function negation(ctx) {
  const { it, stage } = ctx, d = it.data;
  stage.innerHTML = `${tag('Negation drill')}<div class="card big statement"><span class="lbl">Negate</span> ${fmt(d.stmt)}</div><div id="slot"></div>`;
  const slot = $('#slot');
  if (d.wrong?.length) {
    const opts = shuffle([d.ans, ...d.wrong.slice(0, 3)]);
    options(slot, opts, (i, b, wrap) => {
      const ri = opts.indexOf(d.ans);
      wrap.children[ri].classList.add('right');
      if (i === ri) { rightFx(b, S.combo + 1); ctx.finish(2, true, {}); }
      else { b.classList.add('wrong'); wrongFx(stage); ctx.finish(0, false, { html: fmt(d.ans) }); }
    });
    return;
  }
  slot.innerHTML = `<textarea class="input" id="nw" rows="2" placeholder="Write the negation (optional) — flip ∀↔∃, negate the inner statement"></textarea><div class="preview" id="nwp"></div>`;
  const ta = $('#nw');
  ta.addEventListener('input', () => { $('#nwp').innerHTML = fmt(ta.value.includes('$') ? ta.value : ta.value ? `$${ta.value}$` : ''); });
  const b = h('<button class="btn primary wide">Reveal <kbd>↵</kbd></button>');
  slot.appendChild(b);
  const go = () => {
    sfx.flip(); b.remove(); ta.disabled = true;
    const box = h(`<div class="card solution"><span class="lbl">Negation</span> ${fmt(d.ans)}${d.note ? `<div class="note">${fmt(d.note)}</div>` : ''}</div>`);
    slot.appendChild(box);
    selfRate(slot, (g) => ctx.finish(g, g >= 2, { auto: true }));
  };
  b.onclick = go; S.keys.Enter = go;
}

// ---------- SORT (example / non-example) ----------
function sorter(ctx) {
  const { it, stage } = ctx, d = it.data;
  const cards = shuffle([...d.yes.map((t) => ({ t, b: 0 })), ...d.no.map((t) => ({ t, b: 1 }))]).slice(0, 8);
  stage.innerHTML = `${tag('Sort · Swipe or tap a side')}<div class="card statement">${fmt(d.prompt)}</div>
    <div class="sort-stage"><div class="sort-count" id="scount"></div><div class="sort-card" id="scard"></div></div>
    <div class="sort-bins"><button class="bin b0" id="b0"><kbd>←</kbd>${esc(d.labels[0])}</button><button class="bin b1" id="b1">${esc(d.labels[1])}<kbd>→</kbd></button></div>`;
  let i = 0, right = 0, busy = false;
  const wrongs = [];
  const show = () => {
    if (i >= cards.length) return done();
    $('#scount').textContent = `${i + 1} / ${cards.length}`;
    const c = $('#scard'); c.className = 'sort-card in'; c.style.transform = '';
    c.innerHTML = fmt(cards[i].t);
  };
  const choose = (bin) => {
    if (busy || i >= cards.length) return; busy = true;
    const c = $('#scard'), ok = cards[i].b === bin;
    c.classList.add(bin === 0 ? 'out-left' : 'out-right', ok ? 'ok' : 'no');
    if (ok) { right++; sfx.correct(Math.min(right, 8)); haptic(10); }
    else { wrongs.push(cards[i]); sfx.wrong(); haptic([30, 30]); shake($('#b' + cards[i].b)); $('#b' + cards[i].b).classList.add('hint-bin'); }
    setTimeout(() => { i++; busy = false; $$('.bin').forEach((b) => b.classList.remove('hint-bin')); show(); }, ok ? 280 : 700);
  };
  const done = () => {
    const acc = right / cards.length;
    const g = acc === 1 ? 2 : acc >= 0.7 ? 1 : 0;
    const html = wrongs.length ? `Missed: ${wrongs.map((w) => `${fmt(w.t)} → <b>${esc(d.labels[w.b])}</b>`).join('; ')}` : '';
    $('.sort-bins')?.remove();
    if (g === 2) { rightFx(stage, S.combo + 1); ctx.finish(2, true, { title: `Perfect sort — ${right}/${cards.length}` }); }
    else if (g === 1) ctx.finish(1, true, { kind: 'meh', title: `${right}/${cards.length} sorted correctly`, html });
    else { wrongFx(stage); ctx.finish(0, false, { title: `${right}/${cards.length} — needs work`, html }); }
  };
  $('#b0').onclick = () => choose(0);
  $('#b1').onclick = () => choose(1);
  S.keys = { ArrowLeft: () => choose(0), ArrowRight: () => choose(1), '1': () => choose(0), '2': () => choose(1) };
  const card = $('#scard');
  let sx = null, dx = 0;
  card.addEventListener('pointerdown', (e) => { sx = e.clientX; dx = 0; card.setPointerCapture(e.pointerId); });
  card.addEventListener('pointermove', (e) => { if (sx == null) return; dx = e.clientX - sx; card.style.transform = `translateX(${dx}px) rotate(${dx / 20}deg)`; });
  const up = () => { if (sx == null) return; sx = null; if (Math.abs(dx) > 80) choose(dx < 0 ? 0 : 1); else card.style.transform = ''; };
  card.addEventListener('pointerup', up); card.addEventListener('pointercancel', up);
  show();
}

const RENDER = { def: flashcard, q: flashcard, thm: theorem, tf: verdict, solve: workbench, proof: proofBuilder, neg: negation, sort: sorter };
