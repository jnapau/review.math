// App shell: routing + views.
import * as store from './store.js';
import { state, commit } from './store.js';
import { buildRoutine, counts, topicWeight, mastery, srsOf, weakest, pickForPractice, itemWeight } from './srs.js';
import { parse, serialize, itemKey, TYPES, FORMAT_HELP, AI_PROMPT } from './parser.js';
import { fmt, esc } from './mathx.js';
import { startSession, renderSession, hasSession, endSessionNow, renderFull, miniLabel } from './games.js';
import { sfx, burst, shake } from './fx.js';
import { h, $, $$, toast, confirmBox, promptBox, download, modal, openCalendar, formatDate } from './ui.js';

const view = document.getElementById('view');

const MODES = [
  { id: 'mix', name: 'Mixed', types: null, desc: 'Reviewable items, interleaved' },
  { id: 'flash', name: 'Flashcards', types: ['def', 'q'], desc: 'Definitions' },
  { id: 'quest', name: 'Theorem Fluency', types: ['thm'], desc: 'Assumptions · implications · equivalent forms', hearts: true },
  { id: 'verdict', name: 'Verdict', types: ['tf'], desc: 'True/false + justification' },
  { id: 'proof', name: 'Proof Builder', types: ['proof'], desc: 'Order proof lines' },
  { id: 'neg', name: 'Negation', types: ['neg'], desc: 'Negate quantified statements' },
  { id: 'sort', name: 'Sort', types: ['sort'], desc: 'Examples vs non-examples' },
  { id: 'exam', name: 'Exam Simulation', types: null, desc: 'Timed, no second chances' },
];

// ---------- routing ----------
function route() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, qs] = raw.split('?');
  const parts = path.split('/').filter(Boolean);
  const q = Object.fromEntries(new URLSearchParams(qs || ''));
  return { name: parts[0] || 'home', id: parts[1], q };
}

let lastRoute = '';
function render() {
  if (!store.auth.checked) {
    document.body.classList.add('auth-locked');
    view.className = 'view';
    view.innerHTML = `<div class="auth-wrap"><div class="auth-brand">review<span>.math</span></div><p class="muted small">Loading…</p></div>`;
    return;
  }
  if (store.auth.configured && !store.auth.authenticated) {
    document.body.classList.add('auth-locked');
    document.body.classList.remove('playing');
    if (hasSession()) endSessionNow();
    view.className = 'view';
    return loginView();
  }
  document.body.classList.remove('auth-locked');
  const r = route();
  document.body.classList.toggle('playing', r.name === 'play');
  $$('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === (r.name === 'course' || r.name === 'topic' ? 'library' : r.name === 'practice' ? 'home' : r.name)));
  if (r.name !== 'play' && hasSession()) endSessionNow();
  const key = location.hash;
  if (key !== lastRoute) window.scrollTo({ top: 0 });
  lastRoute = key;
  view.className = 'view';
  switch (r.name) {
    case 'play': if (!hasSession()) { location.hash = '#/'; return; } return renderSession(view);
    case 'library': return libraryView();
    case 'course': return courseView(r.id);
    case 'topic': return topicView(r.id, r.q);
    case 'add': return addView(r.q);
    case 'practice': return practiceView(r.q);
    case 'stats': return statsView();
    case 'settings': return settingsView();
    default: return homeView();
  }
}

window.addEventListener('hashchange', render);

// ---------- helpers ----------
function phase(c) {
  const today = store.todayStr();
  let idx = c.exams.findIndex((e) => !store.isExamPast(e, today));
  if (idx < 0) return { text: 'All exams done', ex: null };
  const ex = c.exams[idx];
  let when = '';
  if (ex.date) {
    const d = store.daysBetween(today, ex.date);
    when = d === 0 ? ' · today!' : d === 1 ? ' · tomorrow' : ` · in ${d} days`;
  }
  return { text: `${ex.name} phase${when}`, ex, idx };
}

function avgMastery(items) {
  if (!items.length) return 0;
  return items.reduce((a, it) => a + mastery(it), 0) / items.length;
}

function bar(v, cls = '') {
  return `<div class="bar ${cls}"><div style="width:${Math.round(v * 100)}%"></div></div>`;
}

function typeCounts(items) {
  const c = {};
  items.forEach((i) => (c[i.type] = (c[i.type] || 0) + 1));
  return Object.entries(c).map(([t, n]) => `<span class="type-chip t-${t}">${n} ${TYPES[t]}</span>`).join('');
}

function referenceUrl(path) { return `/api/assets?path=${encodeURIComponent(path)}`; }

async function deleteReferenceFiles(references) {
  for (const ref of references) {
    if (!ref.path) continue;
    const res = await fetch(`/api/assets?path=${encodeURIComponent(ref.path)}`, { method: 'DELETE', credentials: 'same-origin' });
    if (!res.ok) throw new Error('Could not remove all stored photos. Check your connection and try again.');
  }
}

async function compressReference(file) {
  if (!file.type.startsWith('image/')) throw new Error('Choose an image file.');
  const bitmap = await createImageBitmap(file);
  const maxSide = 1800, scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  let blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.82));
  if (!blob || !['image/webp', 'image/jpeg'].includes(blob.type)) blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
  if (!blob || !['image/webp', 'image/jpeg'].includes(blob.type)) throw new Error('This browser cannot compress the photo format. Try a JPG or PNG image.');
  if (!blob || blob.size > 2_800_000) throw new Error('That image is too large after compression. Try a smaller photo.');
  const base64 = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(new Error('Could not read that image.'));
    reader.readAsDataURL(blob);
  });
  return { base64, type: blob.type || 'image/webp', size: blob.size };
}

function greeting() {
  const hr = new Date().getHours();
  return hr < 5 ? 'Late night review' : hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
}

function keepGoing(courseId) {
  const go = () => {
    const more = buildRoutine({ courseId, size: 10 });
    if (!more.length) { location.hash = '#/'; return; }
    startSession(more.map((i) => i.id), { mode: 'routine', onMore: go });
  };
  return go;
}

// ---------- HOME ----------
function homeView() {
  const today = state.log[store.todayStr()] || { n: 0, ok: 0 };
  const goal = state.settings.goal;
  const prog = Math.min(1, today.n / goal);
  const c = counts();
  const st = store.streak();
  const R = 34, C = 2 * Math.PI * R;
  if (!state.courses.length) {
    view.innerHTML = `
      <section class="hero">
        <h1>${greeting()} 👋</h1>
        <p class="muted">Your personal math reviewer. It builds a daily routine from your notes, brings back what you forget, and fades older exam topics as new ones begin.</p>
      </section>
      <div class="card onboard">
        <h2>Start in 3 steps</h2>
        <ol class="steps-list">
          <li><b>Create a course</b> and set your exam dates.</li>
          <li><b>Add items</b> — paste definitions, theorems, T/F, problems, proofs.</li>
          <li><b>Do your routine</b> every day. That's it.</li>
        </ol>
        <button class="btn primary" id="newCourse">Create a course</button>
      </div>`;
    $('#newCourse').onclick = newCourse;
    return;
  }
  view.innerHTML = `
    <section class="hero row between wrap gap">
      <div>
        <h1>${greeting()}</h1>
        <p class="muted">${new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
      </div>
      <div class="hero-stats">
        <div class="stat-pill ${st ? 'fire' : ''}"><svg viewBox="0 0 24 24"><path d="M12 2c1 4 5 5.5 5 11a5 5 0 0 1-10 0c0-2.5 1.5-4 2.5-5 .3 2 1.3 3 2.5 3 0-3-1.5-5.5 0-9z"/></svg><b>${st}</b> day${st === 1 ? '' : 's'}</div>
        <div class="stat-pill"><b>${state.meta.xp || 0}</b> XP</div>
      </div>
    </section>

    <div class="card routine">
      <div class="routine-ring">
        <svg viewBox="0 0 80 80"><circle cx="40" cy="40" r="${R}" class="ring-bg"/><circle cx="40" cy="40" r="${R}" class="ring-fg" style="stroke-dasharray:${C};stroke-dashoffset:${C * (1 - prog)}"/></svg>
        <div class="ring-label small"><b>${today.n}</b><span>/ ${goal}</span></div>
      </div>
      <div class="routine-body">
        <h2>${today.n >= goal ? 'Routine done — bonus round?' : "Today's routine"}</h2>
        <p class="muted">${c.due} due · ${c.fresh} new${c.total ? '' : ' · no items yet'}</p>
        <div class="row gap wrap">
          <button class="btn primary big" id="go" ${c.total ? '' : 'disabled'}>${today.n >= goal ? 'Keep reviewing' : today.n ? 'Continue' : 'Start'} <kbd>↵</kbd></button>
          ${c.total ? '' : '<a class="btn ghost" href="#/add">Add items</a>'}
        </div>
      </div>
    </div>

    <h3 class="section-title">Courses</h3>
    <div class="grid courses">
      ${state.courses.map((co) => {
        const items = store.itemsOfCourse(co.id).filter(store.isStudyItem), cc = counts(co.id), ph = phase(co);
        return `<div class="card course-card">
          <a class="course-link" href="#/course/${co.id}"><h3>${esc(co.name)}</h3></a>
          <p class="muted small">${esc(ph.text)}</p>
          ${bar(avgMastery(items))}
          <div class="row between small muted"><span>${items.length} items · ${cc.due} due</span><span>${Math.round(avgMastery(items) * 100)}% mastery</span></div>
          <div class="row gap"><button class="btn soft sm" data-review="${co.id}" ${items.length ? '' : 'disabled'}>Review</button><a class="btn ghost sm" href="#/add?course=${co.id}">Add</a></div>
        </div>`;
      }).join('')}
    </div>

    <h3 class="section-title">Practice a mode</h3>
    <div class="grid modes">
      ${MODES.map((m) => {
        const n = state.items.filter((i) => store.isStudyItem(i) && (!m.types || m.types.includes(i.type))).length;
        return `<a class="mode-card ${n ? '' : 'empty'}" href="#/practice?mode=${m.id}"><span class="mode-ico m-${m.id}"></span><b>${m.name}</b><span class="muted small">${m.desc}</span><span class="mode-n">${n}</span></a>`;
      }).join('')}
    </div>`;
  const go = () => startRoutineSafe();
  $('#go').onclick = go;
  $$('[data-review]').forEach((b) => (b.onclick = () => startRoutineSafe(b.dataset.review)));
  homeKeys = (e) => { if (e.key === 'Enter' && route().name === 'home' && document.activeElement === document.body && c.total) go(); };
}
let homeKeys = null;
document.addEventListener('keydown', (e) => homeKeys && homeKeys(e));

function startRoutineSafe(courseId = null) {
  const q = buildRoutine({ courseId });
  if (!q.length) { toast('Nothing to review yet — add some items first.'); return; }
  startSession(q.map((i) => i.id), { title: 'Daily routine', mode: 'routine', onMore: keepGoing(courseId) });
}

async function newCourse() {
  const name = await promptBox('New course', '', { ok: 'Create', placeholder: 'e.g. Math 110.1 — Abstract Algebra I' });
  if (!name) return;
  const c = store.addCourse(name);
  sfx.done(); burst(40);
  location.hash = `#/course/${c.id}`;
}

// ---------- PRACTICE ----------
function practiceView(q) {
  const mode = MODES.find((m) => m.id === q.mode) || MODES[0];
  const courseId = q.course || state.courses[0]?.id || '';
  const co = store.course(courseId);
  const topics = co ? store.topicsOf(co.id) : [];
  const curEx = co ? store.currentExamId(co) : null;
  const preTopic = q.topic;
  view.innerHTML = `
    <a class="back" href="#/">← Today</a>
    <h1>${esc(mode.name)}</h1>
    <p class="muted">${esc(mode.desc)}</p>
    <div class="card form">
      <label>Mode</label>
      <div class="seg wrap" id="modes">${MODES.map((m) => `<button class="seg-btn ${m.id === mode.id ? 'on' : ''}" data-m="${m.id}">${m.name}</button>`).join('')}</div>
      <label>Course</label>
      <select class="input" id="course">${state.courses.map((c) => `<option value="${c.id}" ${c.id === courseId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
      <label>Topics <span class="muted small">(<a href="#" id="selAll">all</a> · <a href="#" id="selCur">current exam</a>)</span></label>
      <div class="checks" id="topics">${topics.map((t) => {
        const ex = co.exams.find((e) => e.id === t.examId);
        const n = store.itemsOf(t.id).filter((i) => store.isStudyItem(i) && (!mode.types || mode.types.includes(i.type))).length;
        const on = preTopic ? t.id === preTopic : (t.examId === curEx || !t.examId);
        return `<label class="check ${n ? '' : 'dim'}"><input type="checkbox" value="${t.id}" data-ex="${t.examId || ''}" ${on && n ? 'checked' : ''}><span>${esc(t.name)}</span><span class="muted small">${ex ? esc(ex.name) + ' · ' : ''}${n}</span></label>`;
      }).join('') || '<p class="muted">No topics yet.</p>'}</div>
      <div class="row gap wrap">
        <div><label>Items</label><select class="input" id="count">${[10, 20, 30, 50, 9999].map((n) => `<option value="${n}" ${n === (mode.id === 'exam' ? 30 : 20) ? 'selected' : ''}>${n === 9999 ? 'All' : n}</option>`).join('')}</select></div>
        ${mode.id === 'exam' ? '<div><label>Time (min)</label><input class="input" id="mins" type="number" min="1" value="60"></div>' : ''}
      </div>
      <button class="btn primary big" id="start">Start</button>
      <p class="muted small" id="avail"></p>
    </div>`;
  $$('#modes .seg-btn').forEach((b) => (b.onclick = () => { location.hash = `#/practice?mode=${b.dataset.m}&course=${$('#course').value}`; }));
  $('#course').onchange = (e) => { location.hash = `#/practice?mode=${mode.id}&course=${e.target.value}`; };
  $('#selAll').onclick = (e) => { e.preventDefault(); $$('#topics input').forEach((i) => (i.checked = true)); upd(); };
  $('#selCur').onclick = (e) => { e.preventDefault(); $$('#topics input').forEach((i) => (i.checked = i.dataset.ex === curEx || !i.dataset.ex)); upd(); };
  const pool = () => {
    const ids = new Set($$('#topics input:checked').map((i) => i.value));
    return state.items.filter((i) => ids.has(i.topicId) && store.isStudyItem(i) && (!mode.types || mode.types.includes(i.type)));
  };
  const upd = () => { const n = pool().length; $('#avail').textContent = `${n} matching item${n === 1 ? '' : 's'}`; $('#start').disabled = !n; };
  $('#topics').addEventListener('change', upd);
  upd();
  $('#start').onclick = () => {
    const p = pool();
    const n = Math.min(+$('#count').value, p.length);
    const chosen = pickForPractice(p, n);
    const again = () => startSession(pickForPractice(pool2, Math.min(n, pool2.length)).map((i) => i.id), opts);
    const pool2 = p;
    const opts = {
      title: mode.name, mode: mode.id === 'exam' ? 'exam' : 'practice', hearts: !!mode.hearts,
      timeLimit: mode.id === 'exam' ? Math.max(1, +$('#mins').value) * 60 : null, onMore: mode.id === 'exam' ? null : again,
    };
    startSession(chosen.map((i) => i.id), opts);
  };
}

// ---------- LIBRARY ----------
function libraryView() {
  view.innerHTML = `
    <div class="row between wrap gap"><h1>Library</h1><button class="btn primary" id="nc">New course</button></div>
    <div class="list">
      ${state.courses.map((c) => {
        const items = store.itemsOfCourse(c.id);
        return `<a class="card list-row" href="#/course/${c.id}"><div><h3>${esc(c.name)}</h3><p class="muted small">${store.topicsOf(c.id).length} topics · ${items.length} items · ${esc(phase(c).text)}</p></div><div class="list-side">${bar(avgMastery(items))}<span class="muted small">${Math.round(avgMastery(items) * 100)}%</span></div></a>`;
      }).join('') || '<div class="card empty-state"><p>No courses yet.</p></div>'}
    </div>`;
  $('#nc').onclick = newCourse;
}

// ---------- COURSE ----------
function courseView(id) {
  const c = store.course(id);
  if (!c) { location.hash = '#/library'; return; }
  const topics = store.topicsOf(id);
  const ph = phase(c);
  const groups = [...c.exams.map((e) => ({ e, ts: topics.filter((t) => t.examId === e.id) })), { e: null, ts: topics.filter((t) => !t.examId || !c.exams.some((e) => e.id === t.examId)) }];
  view.innerHTML = `
    <a class="back" href="#/library">← Library</a>
    <div class="row between wrap gap">
      <h1 class="editable" id="cname" title="Rename">${esc(c.name)}</h1>
      <div class="row gap wrap"><button class="btn primary" id="rev">Review course</button><a class="btn ghost" href="#/add?course=${c.id}">Add items</a></div>
    </div>
    <p class="muted">${esc(ph.text)}</p>

    <div class="card">
      <div class="row between wrap"><h3>Exams</h3><button class="btn ghost sm" id="addEx">+ Exam</button></div>
      <p class="muted small">Set dates. The current exam's topics come up most. After an exam, its topics gradually fade (but never disappear)${c.cumulativeFinal ? ', then ramp back up before the final' : ''}.</p>
      <div class="exams">
        ${c.exams.map((e, i) => {
          const past = store.isExamPast(e);
          const isCur = ph.ex && ph.ex.id === e.id;
          return `<div class="exam-row ${past ? 'past' : ''} ${isCur ? 'cur' : ''}" data-i="${i}">
            <input class="input ex-name" value="${esc(e.name)}">
            <button type="button" class="input ex-date date-btn ${e.date ? '' : 'empty'}" aria-label="Pick exam date"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M16 3v4M8 3v4M3 10h18"/></svg><span>${e.date ? esc(formatDate(e.date)) : 'Pick date'}</span></button>
            <label class="check inline"><input type="checkbox" class="ex-done" ${e.done ? 'checked' : ''}><span>Done</span></label>
            <label class="check inline"><input type="checkbox" class="ex-final" ${e.final ? 'checked' : ''}><span>Final</span></label>
            <button class="icon-btn ex-del" title="Remove exam"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
            ${isCur ? '<span class="pill good">current</span>' : ''}
          </div>`;
        }).join('')}
      </div>
      <label class="check"><input type="checkbox" id="cum" ${c.cumulativeFinal ? 'checked' : ''}><span>Final exam is cumulative (old topics ramp back up in the last ${state.settings.finalRamp} days)</span></label>
    </div>

    ${groups.filter((g) => g.e || g.ts.length).map((g) => `
      <div class="row between wrap section-title"><h3>${g.e ? esc(g.e.name) : 'Unassigned'}</h3>${g.e ? `<button class="btn ghost sm" data-addtopic="${g.e.id}">+ Topic</button>` : ''}</div>
      <div class="list">
        ${g.ts.map((t) => {
          const items = store.itemsOf(t.id), w = topicWeight(t);
          return `<a class="card list-row" href="#/topic/${t.id}">
            <div><h4>${esc(t.name)}</h4><div class="chips-row">${typeCounts(items) || '<span class="muted small">empty</span>'}</div></div>
            <div class="list-side"><span class="weight" title="How often this topic appears right now">${Math.round(w * 100)}% freq</span>${bar(avgMastery(items))}</div>
          </a>`;
        }).join('') || '<p class="muted small pad">No topics yet.</p>'}
      </div>`).join('')}

    <div class="danger-zone"><button class="btn danger ghost" id="delC">Delete course</button></div>`;

  $('#cname').onclick = async () => { const n = await promptBox('Rename course', c.name); if (n) { c.name = n; commit(); render(); } };
  $('#rev').onclick = () => startRoutineSafe(c.id);
  $('#addEx').onclick = () => { const finalIdx = c.exams.findIndex((e) => e.final); const ex = { id: store.uid(), name: `Exam ${c.exams.filter((e) => !e.final).length + 1}`, date: '', done: false }; finalIdx >= 0 ? c.exams.splice(finalIdx, 0, ex) : c.exams.push(ex); commit(); render(); };
  $$('.exam-row').forEach((row) => {
    const e = c.exams[+row.dataset.i];
    row.querySelector('.ex-name').onchange = (ev) => { e.name = ev.target.value.trim() || e.name; commit(); render(); };
    const dateBtn = row.querySelector('.ex-date');
    dateBtn.onclick = () => openCalendar(dateBtn, e.date || '', (val) => {
      sfx.tap();
      e.date = val;
      c.exams.sort((a, b) => (a.date && b.date ? a.date.localeCompare(b.date) : 0));
      commit(); render();
    });
    row.querySelector('.ex-done').onchange = (ev) => { e.done = ev.target.checked; e.doneAt = ev.target.checked ? (e.date && e.date <= store.todayStr() ? e.date : store.todayStr()) : null; commit(); render(); if (e.done) toast(`${e.name} done — its topics will now fade gradually.`); };
    row.querySelector('.ex-final').onchange = (ev) => { e.final = ev.target.checked; commit(); render(); };
    row.querySelector('.ex-del').onclick = async () => {
      if (!(await confirmBox(`Remove ${e.name}? Its topics become unassigned (items are kept).`, { ok: 'Remove' }))) return;
      state.topics.forEach((t) => { if (t.examId === e.id) t.examId = null; });
      c.exams.splice(+row.dataset.i, 1); commit(); render();
    };
  });
  $('#cum').onchange = (e) => { c.cumulativeFinal = e.target.checked; commit(); render(); };
  $$('[data-addtopic]').forEach((b) => (b.onclick = async () => {
    const n = await promptBox('New topic', '', { ok: 'Create', placeholder: 'e.g. Groups and subgroups' });
    if (n) { const t = store.addTopic(c.id, n, b.dataset.addtopic); location.hash = `#/topic/${t.id}`; }
  }));
  $('#delC').onclick = async () => {
    if (!(await confirmBox(`Delete "${c.name}" and all its items? This cannot be undone.`))) return;
    const refs = state.topics.filter((t) => t.courseId === c.id).flatMap((t) => t.references || []);
    try { await deleteReferenceFiles(refs); }
    catch (err) { toast(err.message); return; }
    store.deleteCourse(c.id); location.hash = '#/library';
  };
}

// ---------- TOPIC ----------
function topicView(id, q) {
  const t = store.topic(id);
  if (!t) { location.hash = '#/library'; return; }
  const c = store.course(t.courseId);
  const items = store.itemsOf(id);
  if (q.edit) return topicEdit(t, c, items);
  view.innerHTML = `
    <a class="back" href="#/course/${c.id}">← ${esc(c.name)}</a>
    <div class="row between wrap gap">
      <h1 class="editable" id="tname" title="Rename">${esc(t.name)}</h1>
      <div class="row gap wrap">
      <button class="btn primary" id="prac" ${items.some(store.isStudyItem) ? '' : 'disabled'}>Practice</button>
        <a class="btn soft" href="#/add?course=${c.id}&topic=${t.id}">Add items</a>
        <a class="btn ghost" href="#/topic/${t.id}?edit=1">Edit as text</a>
      </div>
    </div>
    <div class="row gap wrap center-y topic-meta">
      <label class="muted small">Belongs to</label>
      <select class="input sm" id="tex">${c.exams.map((e) => `<option value="${e.id}" ${e.id === t.examId ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}<option value="" ${!t.examId ? 'selected' : ''}>Unassigned</option></select>
      <span class="weight">${Math.round(topicWeight(t) * 100)}% frequency now</span>
    </div>
    <section class="card reference-card">
      <div class="row between wrap gap">
        <div><h3>Formula & solution photos</h3><p class="muted small">Keep handwritten work or formula sheets with this topic. Photos sync to your account and stay out of practice.</p></div>
        <label class="btn ghost sm">Add photos<input id="refFiles" type="file" accept="image/*" multiple hidden></label>
      </div>
      <div class="reference-gallery">${(t.references || []).map((ref, i) => {
        const url = referenceUrl(ref.path);
        return `<figure class="reference-image"><a href="${url}" target="_blank" rel="noopener"><img src="${url}" alt="${esc(ref.name || 'Reference photo')}" loading="lazy"></a><figcaption><span title="${esc(ref.name || '')}">${esc(ref.name || 'Reference photo')}</span><button class="icon-btn" type="button" data-ref-delete="${i}" aria-label="Delete ${esc(ref.name || 'reference photo')}" title="Delete photo">×</button></figcaption></figure>`;
      }).join('') || '<p class="muted small ref-empty">No photos yet.</p>'}</div>
    </section>
    <div class="list items">
      ${items.map((it) => `
        <details class="card item-row">
          <summary><span class="type-chip t-${it.type}">${TYPES[it.type]}</span><span class="item-head">${miniLabel(it)}</span><span class="item-m">${srsOf(it).seen ? Math.round(mastery(it) * 100) + '%' : 'new'}</span></summary>
          <div class="item-body">${renderFull(it)}<div class="row end gap">${store.isStudyItem(it) ? `<button class="btn ghost sm" data-drill="${it.id}">Drill</button>` : '<span class="muted small">Saved for reference · not reviewed</span>'}<button class="btn danger ghost sm" data-del="${it.id}">Delete</button></div></div>
        </details>`).join('') || `<div class="card empty-state"><p>No items yet.</p><a class="btn primary" href="#/add?course=${c.id}&topic=${t.id}">Add items</a></div>`}
    </div>
    <div class="danger-zone"><button class="btn danger ghost" id="delT">Delete topic</button></div>`;
  $('#tname').onclick = async () => { const n = await promptBox('Rename topic', t.name); if (n) { t.name = n; commit(); render(); } };
  $('#tex').onchange = (e) => { t.examId = e.target.value || null; commit(); render(); };
  $('#prac').onclick = () => location.hash = `#/practice?mode=mix&course=${c.id}&topic=${t.id}`;
  $('#refFiles').onchange = async (e) => {
    const files = [...e.target.files];
    if (!files.length) return;
    const input = e.target;
    input.disabled = true;
    let added = 0;
    try {
      for (const file of files) {
        const image = await compressReference(file);
        const res = await fetch('/api/assets', {
          method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: file.name, type: image.type, base64: image.base64 }),
        });
        const result = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(result.error || `Upload failed (${res.status}).`);
        t.references.push({ id: result.id, path: result.path, name: file.name, type: image.type, size: image.size });
        added++; commit();
      }
      if (added) toast(`${added} photo${added === 1 ? '' : 's'} saved to this topic`);
    } catch (err) { toast(err.message || 'Could not upload that photo.'); }
    finally { input.disabled = false; input.value = ''; }
    if (added) render();
  };
  $$('[data-ref-delete]').forEach((b) => (b.onclick = async () => {
    const ref = t.references[+b.dataset.refDelete];
    if (!ref || !(await confirmBox(`Delete “${ref.name || 'this photo'}” from this topic?`, { ok: 'Delete' }))) return;
    try {
      const res = await fetch(`/api/assets?path=${encodeURIComponent(ref.path)}`, { method: 'DELETE', credentials: 'same-origin' });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(result.error || `Delete failed (${res.status}).`);
      t.references.splice(+b.dataset.refDelete, 1); commit(); render();
    } catch (err) { toast(err.message || 'Could not delete that photo.'); }
  }));
  $$('[data-del]').forEach((b) => (b.onclick = async () => { if (await confirmBox('Delete this item?')) { state.items = state.items.filter((i) => i.id !== b.dataset.del); commit(); render(); } }));
  $$('[data-drill]').forEach((b) => (b.onclick = () => startSession([b.dataset.drill], { mode: 'practice' })));
  $('#delT').onclick = async () => {
    if (!(await confirmBox(`Delete topic "${t.name}" and its ${items.length} items?`))) return;
    try { await deleteReferenceFiles(t.references || []); }
    catch (err) { toast(err.message); return; }
    store.deleteTopic(t.id); location.hash = `#/course/${c.id}`;
  };
}

function topicEdit(t, c, items) {
  view.innerHTML = `
    <a class="back" href="#/topic/${t.id}">← ${esc(t.name)}</a>
    <h1>Edit “${esc(t.name)}”</h1>
    <p class="muted small">Edit freely. Progress is kept for items whose first line didn't change.</p>
    <div class="editor-wrap">
      <textarea class="input editor" id="ed" spellcheck="false">${esc(serialize(items))}</textarea>
      <div class="editor-side"><div id="pv" class="parse-preview"></div></div>
    </div>
    <div class="row gap"><button class="btn primary" id="save">Save</button><a class="btn ghost" href="#/topic/${t.id}">Cancel</a></div>`;
  const ed = $('#ed');
  const upd = () => { const r = parse(ed.value); $('#pv').innerHTML = previewHtml(r); };
  ed.addEventListener('input', debounce(upd, 300)); upd();
  $('#save').onclick = () => {
    const r = parse(ed.value);
    if (r.errors.length) { toast('Fix the errors first'); return; }
    const old = new Map(items.map((i) => [itemKey(i), i]));
    const next = r.items.map((p) => {
      const prev = old.get(itemKey(p));
      return { id: prev?.id || store.uid(), topicId: t.id, type: p.type, data: p.data, srs: prev?.srs, history: prev?.history, createdAt: prev?.createdAt || Date.now() };
    });
    state.items = state.items.filter((i) => i.topicId !== t.id).concat(next);
    commit(); toast('Saved'); sfx.done();
    location.hash = `#/topic/${t.id}`;
  };
}

// ---------- ADD ----------
const DRAFT_KEY = 'reviewmath:draft';
function addView(q) {
  if (!state.courses.length) {
    view.innerHTML = `<h1>Add items</h1><div class="card empty-state"><p>Create a course first.</p><button class="btn primary" id="nc">Create a course</button></div>`;
    $('#nc').onclick = newCourse; return;
  }
  const courseId = q.course && store.course(q.course) ? q.course : state.courses[0].id;
  const co = store.course(courseId);
  const topics = store.topicsOf(courseId);
  const topicId = q.topic && store.topic(q.topic) ? q.topic : topics[topics.length - 1]?.id || '';
  view.innerHTML = `
    <h1>Add items</h1>
    <div class="row gap wrap add-targets">
      <div><label>Course</label><select class="input" id="course">${state.courses.map((c) => `<option value="${c.id}" ${c.id === courseId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
      <div><label>Topic</label><select class="input" id="topic">${topics.map((t) => `<option value="${t.id}" ${t.id === topicId ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}<option value="__new">+ New topic…</option></select></div>
    </div>
    <div class="row gap wrap toolbar">
      <div class="seg" id="ins">${['def', 'thm', 'tf', 'proof', 'neg', 'sort'].map((k) => `<button class="seg-btn" data-k="${k}" title="Insert ${TYPES[k]} template">+ ${TYPES[k]}</button>`).join('')}</div>
      <button class="btn ghost sm" id="help">Format guide</button>
      <button class="btn ghost sm" id="ai">Copy AI prompt</button>
    </div>
    <div class="sym-bar" id="syms">${[['$…$', '$$', 1], ['∀', '\\forall '], ['∃', '\\exists '], ['∈', '\\in '], ['⊆', '\\subseteq '], ['⇒', '\\Rightarrow '], ['⇔', '\\iff '], ['ℝ', '\\R'], ['ε', '\\eps'], ['matrix', '\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}']].map(([l, v, b]) => `<button type="button" class="sym-btn" data-v="${esc(v)}" data-b="${b || 0}">${l}</button>`).join('')}</div>
    <div class="editor-wrap">
      <textarea class="input editor" id="ed" spellcheck="false" placeholder="def: Group :: A set $G$ with an associative binary operation, an identity, and inverses.

tf: Every group of prime order is cyclic.
ans: true
why: By Lagrange, any non-identity element generates $G$.

Tip: use the + buttons above, or “Copy AI prompt” to convert your notes."></textarea>
      <div class="editor-side"><div id="pv" class="parse-preview"><p class="muted small">Live preview appears here.</p></div></div>
    </div>
    <div class="row gap wrap sticky-actions"><button class="btn primary big" id="save" disabled>Save items</button><button class="btn ghost" id="clear">Clear</button><span class="muted small" id="draftNote"></span></div>`;
  const ed = $('#ed');
  ed.value = localStorage.getItem(DRAFT_KEY) || '';
  const upd = () => {
    localStorage.setItem(DRAFT_KEY, ed.value);
    const r = parse(ed.value);
    $('#pv').innerHTML = ed.value.trim() ? previewHtml(r) : '<p class="muted small">Live preview appears here.</p>';
    $('#save').disabled = !r.items.length || !!r.errors.length;
    $('#save').textContent = r.items.length ? `Save ${r.items.length} item${r.items.length === 1 ? '' : 's'}` : 'Save items';
    $('#draftNote').textContent = ed.value.trim() ? 'Draft auto-saved' : '';
  };
  ed.addEventListener('input', debounce(upd, 250));
  upd();
  ed.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') { e.preventDefault(); insertAt(ed, '  '); }
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); $('#save').click(); }
  });
  $('#course').onchange = (e) => (location.hash = `#/add?course=${e.target.value}`);
  $('#topic').onchange = async (e) => {
    if (e.target.value !== '__new') return;
    const n = await promptBox('New topic', '', { ok: 'Create', placeholder: 'e.g. Eigenvalues' });
    if (n) { const t = store.addTopic(co.id, n); location.hash = `#/add?course=${co.id}&topic=${t.id}`; } else e.target.value = topicId;
  };
  const TPL = {
    def: 'def: \n:: ', thm: 'thm: \nif: \nif: \nthen: \nrephrase: \nfollows: \nnot: ', tf: 'tf: \nans: true\nwhy: ',
    proof: 'proof: \nstep: \nstep: \nstep: \ntrap: ', neg: 'neg: \nans: ', sort: 'sort: \nlabels: Yes | No\nyes: \nno: ',
  };
  $$('#ins .seg-btn').forEach((b) => (b.onclick = () => {
    const pre = ed.value && !ed.value.endsWith('\n\n') ? (ed.value.endsWith('\n') ? '\n' : '\n\n') : '';
    ed.focus(); ed.selectionStart = ed.selectionEnd = ed.value.length;
    const tpl = TPL[b.dataset.k];
    insertAt(ed, pre + tpl);
    const pos = ed.value.length - tpl.length + tpl.indexOf(' ') + 1;
    ed.selectionStart = ed.selectionEnd = pos;
    upd();
  }));
  $$('#syms .sym-btn').forEach((b) => (b.onclick = () => {
    ed.focus();
    insertAt(ed, b.dataset.v);
    if (+b.dataset.b) ed.selectionStart = ed.selectionEnd = ed.selectionStart - +b.dataset.b;
    upd();
  }));
  $('#help').onclick = () => {
    const m = modal(`<h3>Format guide</h3><p class="muted small">One item starts with its type keyword. Use <code>$...$</code> for math. Lines without a keyword continue the previous line.</p><pre class="code">${esc(FORMAT_HELP)}</pre><div class="row end"><button class="btn primary" id="hclose">Close</button></div>`);
    m.el.classList.add('wide'); m.el.querySelector('#hclose').onclick = () => m.close();
  };
  $('#ai').onclick = async () => {
    try { await navigator.clipboard.writeText(AI_PROMPT); toast('AI prompt copied — paste it into ChatGPT/Gemini with your notes'); }
    catch { const m = modal(`<h3>AI prompt</h3><textarea class="input" rows="12">${esc(AI_PROMPT)}</textarea><div class="row end"><button class="btn primary" id="hclose">Close</button></div>`); m.el.querySelector('#hclose').onclick = () => m.close(); }
  };
  $('#clear').onclick = async () => { if (!ed.value.trim() || (await confirmBox('Clear the editor?', { ok: 'Clear' }))) { ed.value = ''; upd(); } };
  $('#save').onclick = () => {
    const r = parse(ed.value);
    if (r.errors.length || !r.items.length) return;
    let tId = $('#topic').value;
    const byName = {};
    let added = 0;
    for (const p of r.items) {
      let target = tId;
      if (p._topic) {
        const key = p._topic.toLowerCase();
        if (!byName[key]) {
          const ex = store.topicsOf(co.id).find((t) => t.name.toLowerCase() === key);
          byName[key] = (ex || store.addTopic(co.id, p._topic)).id;
        }
        target = byName[key];
      }
      if (!target || target === '__new') { target = store.addTopic(co.id, 'General').id; tId = target; }
      state.items.push({ id: store.uid(), topicId: target, type: p.type, data: p.data, createdAt: Date.now() + added });
      added++;
    }
    commit();
    localStorage.removeItem(DRAFT_KEY);
    sfx.done(); burst(60);
    toast(`Added ${added} item${added === 1 ? '' : 's'} — they'll appear in your routine`);
    ed.value = ''; upd();
  };
}

function previewHtml(r) {
  const errs = r.errors.map((e) => `<div class="perr">Line ${e.line}: ${esc(e.msg)}</div>`).join('');
  const head = `<div class="chips-row">${typeCounts(r.items)}</div>`;
  const list = r.items.slice(-12).reverse().map((it) => `<div class="pv-item"><span class="type-chip t-${it.type}">${TYPES[it.type]}</span>${it._topic ? `<span class="muted small"> → ${esc(it._topic)}</span>` : ''}${renderFull(it)}</div>`).join('');
  return errs + head + list + (r.items.length > 12 ? `<p class="muted small">…and ${r.items.length - 12} more</p>` : '');
}

function insertAt(ta, text) {
  const s = ta.selectionStart, e = ta.selectionEnd;
  ta.value = ta.value.slice(0, s) + text + ta.value.slice(e);
  ta.selectionStart = ta.selectionEnd = s + text.length;
}

function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

// ---------- STATS ----------
function statsView() {
  const days = 7 * 18;
  const end = new Date();
  const cells = [];
  const start = new Date(); start.setDate(end.getDate() - days + 1);
  start.setDate(start.getDate() - start.getDay());
  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    const k = store.todayStr(d), n = state.log[k]?.n || 0;
    const lvl = n === 0 ? 0 : n < 10 ? 1 : n < 25 ? 2 : n < 50 ? 3 : 4;
    cells.push(`<div class="hm l${lvl}" title="${k}: ${n} reviews"></div>`);
  }
  const last7 = [...Array(7)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() - (6 - i)); return state.log[store.todayStr(d)] || { n: 0, ok: 0 }; });
  const tot7 = last7.reduce((a, b) => a + b.n, 0), ok7 = last7.reduce((a, b) => a + b.ok, 0);
  const max7 = Math.max(1, ...last7.map((x) => x.n));
  const weak = weakest(10);
  const studyItems = state.items.filter(store.isStudyItem);
  const seen = studyItems.filter((i) => srsOf(i).seen).length;
  view.innerHTML = `
    <h1>Stats</h1>
    <div class="grid stat-grid">
      <div class="card stat"><b>${store.streak()}</b><span>day streak</span></div>
      <div class="card stat"><b>${studyItems.length}</b><span>review items (${seen} seen)</span></div>
      <div class="card stat"><b>${tot7}</b><span>reviews this week</span></div>
      <div class="card stat"><b>${tot7 ? Math.round((ok7 / tot7) * 100) : 0}%</b><span>accuracy this week</span></div>
    </div>
    <div class="card"><h3>Last 7 days</h3><div class="bars7">${last7.map((x, i) => { const d = new Date(); d.setDate(d.getDate() - (6 - i)); return `<div class="b7"><div class="b7-bar" style="height:${(x.n / max7) * 100}%"><div class="b7-ok" style="height:${x.n ? (x.ok / x.n) * 100 : 0}%"></div></div><span>${d.toLocaleDateString(undefined, { weekday: 'narrow' })}</span></div>`; }).join('')}</div></div>
    <div class="card"><h3>Activity</h3><div class="heatmap">${cells.join('')}</div></div>
    ${state.courses.map((c) => `<div class="card"><h3>${esc(c.name)}</h3>${store.topicsOf(c.id).map((t) => { const its = store.itemsOf(t.id).filter(store.isStudyItem); return `<div class="topic-stat"><span>${esc(t.name)}</span>${bar(avgMastery(its))}<span class="muted small">${Math.round(avgMastery(its) * 100)}%</span></div>`; }).join('') || '<p class="muted small">No topics</p>'}</div>`).join('')}
    <div class="card"><div class="row between wrap"><h3>Weakest items</h3>${weak.length ? '<button class="btn primary sm" id="drillWeak">Drill these</button>' : ''}</div>
      ${weak.map((it) => `<div class="missed-item">${miniLabel(it)}<span class="muted small ml-auto">${srsOf(it).lapses} misses</span></div>`).join('') || '<p class="muted small">Review some items first.</p>'}
    </div>`;
  const dw = $('#drillWeak');
  if (dw) dw.onclick = () => startSession(weak.map((i) => i.id), { mode: 'practice', title: 'Weak spots' });
}

// ---------- LOGIN ----------
function loginView() {
  view.innerHTML = `
    <div class="auth-wrap">
      <div class="card auth-card">
        <div class="auth-brand">review<span>.math</span></div>
        <p class="muted small center">Sign in to sync your courses &amp; progress across devices.</p>
        <form id="loginForm" class="auth-form">
          <label for="lu">Username</label>
          <input class="input" id="lu" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required>
          <label for="lp">Password</label>
          <div class="pass-wrap">
            <input class="input" id="lp" name="password" type="password" autocomplete="current-password" required>
            <button type="button" class="pass-toggle" id="lshow" aria-label="Show password">Show</button>
          </div>
          <p class="auth-err" id="lerr" role="alert"></p>
          <button type="submit" class="btn primary wide" id="lbtn">Sign in</button>
        </form>
      </div>
    </div>`;
  const u = $('#lu'), p = $('#lp'), err = $('#lerr'), btn = $('#lbtn'), card = $('.auth-card');
  $('#lshow').onclick = () => {
    const show = p.type === 'password';
    p.type = show ? 'text' : 'password';
    $('#lshow').textContent = show ? 'Hide' : 'Show';
    p.focus();
  };
  setTimeout(() => u.focus(), 40);
  $('#loginForm').onsubmit = async (e) => {
    e.preventDefault();
    err.textContent = '';
    btn.disabled = true; btn.textContent = 'Signing in…';
    try {
      await store.login(u.value.trim(), p.value);
      store.load();
      await store.pull();
      applyTheme();
      sfx.done();
      render();
    } catch (ex) {
      err.textContent = String(ex.message || 'Sign in failed');
      sfx.wrong(); shake(card, true);
      btn.disabled = false; btn.textContent = 'Sign in';
      p.select();
    }
  };
}

// ---------- SETTINGS ----------
function settingsView() {
  const s = state.settings;
  const au = store.auth;
  view.innerHTML = `
    <h1>Settings</h1>
    ${au.configured ? `
    <div class="card form">
      <div class="row between wrap gap">
        <div>
          <h3>Account &amp; cloud sync</h3>
          <p class="muted small">Signed in as <b>${esc(au.user)}</b> · saves automatically across your laptop and phone.</p>
        </div>
        <button class="btn ghost sm" id="signout">Sign out</button>
      </div>
      <div class="row gap wrap">
        <button class="btn soft sm" id="syncNow">Sync now</button>
        <button class="btn ghost sm" id="pullB">Reload from cloud</button>
      </div>
      <p class="muted small" id="syncText">${esc(store.syncStatus.text || (store.syncStatus.lastSync ? 'Synced ' + new Date(store.syncStatus.lastSync).toLocaleTimeString() : 'Connected to Supabase'))}</p>
    </div>` : ''}
    <div class="card form">
      <h3>Routine</h3>
      <div class="set-row"><div><b>Daily goal</b><p class="muted small">Items per routine</p></div><input class="input sm num" type="number" min="5" max="300" data-set="goal" value="${s.goal}"></div>
      <div class="set-row"><div><b>New items per day</b><p class="muted small">How fast new material is introduced</p></div><input class="input sm num" type="number" min="0" max="200" data-set="newPerDay" value="${s.newPerDay}"></div>
      <div class="set-row"><div><b>Max days between reviews</b><p class="muted small">Lower = questions come back more often</p></div><input class="input sm num" type="number" min="1" max="120" data-set="maxIvl" value="${s.maxIvl}"></div>
      <div class="set-row"><div><b>Fade half-life (days)</b><p class="muted small">After an exam, its topics' frequency halves every N days</p></div><input class="input sm num" type="number" min="1" max="120" data-set="halfLife" value="${s.halfLife}"></div>
      <div class="set-row"><div><b>Minimum frequency of old topics</b><p class="muted small">Old topics never go below this (%)</p></div><input class="input sm num" type="number" min="1" max="100" data-set="floor" data-pct="1" value="${Math.round(s.floor * 100)}"></div>
    </div>
    <div class="card form">
      <h3>Feel</h3>
      <div class="set-row"><div><b>Sound</b></div><label class="switch"><input type="checkbox" data-set="sound" ${s.sound ? 'checked' : ''}><span></span></label></div>
      <div class="set-row"><div><b>Volume</b></div><input type="range" min="0" max="1" step="0.05" data-set="volume" value="${s.volume}"></div>
      <div class="set-row"><div><b>Motion & shake</b></div><label class="switch"><input type="checkbox" data-set="motion" ${s.motion ? 'checked' : ''}><span></span></label></div>
      <div class="set-row"><div><b>Vibration (phone)</b></div><label class="switch"><input type="checkbox" data-set="haptics" ${s.haptics ? 'checked' : ''}><span></span></label></div>
      <div class="set-row"><div><b>Theme</b></div><select class="input sm" data-set="theme">${['auto', 'light', 'dark'].map((t) => `<option ${s.theme === t ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div class="row gap"><button class="btn ghost sm" id="tGood">Test ✓</button><button class="btn ghost sm" id="tBad">Test ✗</button></div>
    </div>
    <div class="card form">
      <h3>LaTeX macros</h3>
      <p class="muted small">Built in: <code>\\R \\N \\Z \\Q \\C \\F \\eps \\rank \\nullity \\tr \\Span \\im \\GL \\SL \\Aut \\adj \\Col \\Row \\Nul \\diag</code>. Add your own, one per line: <code>\\inv: ^{-1}</code></p>
      <textarea class="input" rows="3" data-set="macros" spellcheck="false">${esc(s.macros)}</textarea>
    </div>
    <div class="card form">
      <h3>Your data</h3>
      <p class="muted small">${au.configured ? 'Everything auto-saves to your browser and syncs to your cloud account. You can also download a local backup file anytime.' : 'Everything is saved automatically in this browser — it stays when you close the site.'}</p>
      ${au.configured ? '<p class="muted small">Reference photo files stay in private cloud storage and are not embedded in JSON backups.</p>' : ''}
      <div class="row gap wrap"><button class="btn soft" id="exp">Download backup</button><label class="btn ghost">Restore backup<input type="file" id="imp" accept=".json,application/json" hidden></label></div>
      <p class="muted small">${state.meta.lastBackup ? 'Last backup: ' + new Date(state.meta.lastBackup).toLocaleDateString() : 'No backup downloaded yet.'}</p>
    </div>
    <div class="danger-zone"><button class="btn danger ghost" id="reset">Erase all data</button></div>
    <p class="muted small center">review.math · made for one math major</p>`;

  $$('[data-set]').forEach((el) => {
    el.addEventListener('change', () => {
      const k = el.dataset.set;
      let v = el.type === 'checkbox' ? el.checked : el.type === 'number' || el.type === 'range' ? +el.value : el.value;
      if (el.dataset.pct) v = Math.min(1, Math.max(0.01, v / 100));
      state.settings[k] = v;
      commit();
      if (k === 'theme') applyTheme();
      if (k === 'sound' && v) sfx.correct();
    });
  });
  $('#tGood').onclick = () => { sfx.correct(3); burst(30); };
  $('#tBad').onclick = () => { import('./fx.js').then((f) => f.wrongFx(view)); };
  $('#exp').onclick = () => { download(`review-math-backup-${store.todayStr()}.json`, store.exportJSON()); state.meta.lastBackup = Date.now(); commit(); };
  $('#imp').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!data.items || !data.courses) throw new Error('bad');
      if (await confirmBox('Replace all current data with this backup?', { ok: 'Restore' })) { store.replaceState(data); commit(); toast('Backup restored'); render(); }
    } catch { toast('That file is not a valid backup'); }
  };
  const sn = $('#syncNow'); if (sn) sn.onclick = () => store.push().then((ok) => ok && toast('Synced to cloud')).catch((err) => toast(err.message || 'Sync failed'));
  const plb = $('#pullB'); if (plb) plb.onclick = async () => {
    if (await confirmBox('Replace this device\'s data with the cloud copy?', { ok: 'Reload', danger: false })) {
      await store.pull({ force: true }); applyTheme(); render(); toast('Loaded from cloud');
    }
  };
  const so = $('#signout'); if (so) so.onclick = async () => {
    if (await confirmBox('Sign out on this device? Your data stays safe in the cloud.', { ok: 'Sign out', danger: false })) {
      await store.logout(); location.hash = '#/'; toast('Signed out'); render();
    }
  };
  $('#reset').onclick = async () => {
    if (!(await confirmBox('Erase ALL courses, items and progress?', { ok: 'Erase everything' }))) return;
    if (!(await confirmBox('Really? Download a backup first if unsure.', { ok: 'Yes, erase' }))) return;
    store.replaceState({ settings: state.settings }); commit(); location.hash = '#/';
  };
}

store.onSync(() => { const el = document.getElementById('syncText'); if (el) el.textContent = store.syncStatus.text; });
store.onAuth(() => render());

function applyTheme() {
  const t = state.settings.theme;
  if (t === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
}

// ---------- boot ----------
store.load();
applyTheme();
render();
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});

const tryPull = () => {
  if (store.auth.configured && store.auth.authenticated && !hasSession() && route().name !== 'add') {
    store.pull().then((changed) => { if (changed) { applyTheme(); render(); } }).catch(() => {});
  }
};

(async () => {
  await store.checkAuth();
  if (!store.auth.configured || store.auth.authenticated) {
    render();
    if (store.auth.configured && store.auth.authenticated) {
      const changed = await store.pull();
      if (changed) { applyTheme(); render(); }
    }
  } else {
    render();
  }
})();

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') store.flushPush();
  else if (document.visibilityState === 'visible') tryPull();
});
window.addEventListener('pagehide', () => store.flushPush());
window.addEventListener('online', () => {
  if (store.auth.configured && store.auth.authenticated) store.push().then(() => tryPull()).catch(() => {});
});
