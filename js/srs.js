// Spaced repetition + exam-phase weighting.
import { state, course, topic, todayStr, daysBetween, isExamPast, itemsOfCourse, isStudyItem } from './store.js';

const DAY = 86400000;
const MIN = 60000;

// ---------- exam-phase weight ----------
// 1.0 = current exam's topics. Finished exams fade by half every `halfLife` days
// down to `floor`. Before a cumulative final, old topics ramp back up.
export function topicWeight(t, today = todayStr()) {
  const c = course(t.courseId);
  if (!c || !t.examId) return 1;
  const S = state.settings;
  const idx = c.exams.findIndex((e) => e.id === t.examId);
  if (idx < 0) return 1;
  let cur = c.exams.findIndex((e) => !isExamPast(e, today));
  if (cur < 0) cur = c.exams.length; // everything done
  if (idx === cur) return 1;
  if (idx > cur) return 0.6; // added ahead of time
  const e = c.exams[idx];
  const endDate = e.date && e.date <= today ? e.date : (e.doneAt || today);
  const days = Math.max(0, daysBetween(endDate, today));
  let w = Math.max(S.floor, 0.85 * Math.pow(0.5, days / S.halfLife));
  const curEx = c.exams[cur];
  if (curEx && curEx.final && c.cumulativeFinal && curEx.date) {
    const left = daysBetween(today, curEx.date);
    if (left <= S.finalRamp) {
      const p = 1 - Math.max(0, left) / S.finalRamp;
      w = Math.max(w, S.floor + (0.55 - S.floor) * p);
    }
  }
  return w;
}

export function itemWeight(it) {
  const t = topic(it.topicId);
  return t ? topicWeight(t) : 1;
}

// ---------- SRS state ----------
export function srsOf(it) {
  return (it.srs ||= { reps: 0, lapses: 0, ease: 2.0, ivl: 0, due: 0, last: 0, seen: false });
}

export function effectiveDue(it, w = itemWeight(it)) {
  const s = srsOf(it);
  if (!s.seen) return Infinity;
  if (s.ivl === 0) return s.due; // learning step, minutes-based
  return s.last + (s.ivl * DAY) / Math.max(w, 0.05);
}

// grade: 0 again, 1 hard, 2 good, 3 easy
export function rate(it, grade) {
  const s = srsOf(it);
  const S = state.settings;
  const now = Date.now();
  const wasNew = !s.seen;
  s.seen = true;
  s.last = now;
  if (grade === 0) {
    s.lapses++;
    s.reps = 0;
    s.ease = Math.max(1.3, s.ease - 0.2);
    s.ivl = 0;
    s.due = now + 10 * MIN;
  } else {
    if (grade === 1) {
      s.ease = Math.max(1.3, s.ease - 0.15);
      s.ivl = s.reps === 0 ? 0.5 : Math.max(1, s.ivl * 1.2);
    } else if (grade === 2) {
      s.ivl = s.reps === 0 ? 1 : s.reps === 1 ? 2 : s.ivl * s.ease;
    } else {
      s.ease += 0.1;
      s.ivl = s.reps === 0 ? 3 : Math.max(s.ivl * s.ease * 1.3, s.ivl + 1);
    }
    s.ivl = Math.min(s.ivl, S.maxIvl);
    s.reps++;
    s.due = now + s.ivl * DAY;
  }
  it.history ||= [];
  it.history.push([now, grade]);
  if (it.history.length > 30) it.history.shift();
  return wasNew;
}

// 0..1 mastery estimate for display
export function mastery(it) {
  const s = srsOf(it);
  if (!s.seen) return 0;
  const recent = (it.history || []).slice(-5);
  const acc = recent.length ? recent.filter((h) => h[1] >= 2).length / recent.length : 0;
  const ivlScore = Math.min(1, s.ivl / state.settings.maxIvl);
  return Math.min(1, 0.55 * acc + 0.45 * ivlScore);
}

// ---------- daily routine ----------
export function newIntroducedToday() {
  return state.log[todayStr()]?.new || 0;
}

export function dueItems(pool = state.items) {
  pool = pool.filter(isStudyItem);
  const now = Date.now();
  const endOfDay = new Date(); endOfDay.setHours(23, 59, 59, 999);
  return pool
    .map((it) => ({ it, w: itemWeight(it) }))
    .filter(({ it, w }) => srsOf(it).seen && effectiveDue(it, w) <= endOfDay.getTime())
    .map(({ it, w }) => {
      const s = srsOf(it);
      const span = Math.max(s.ivl * DAY / Math.max(w, 0.05), 10 * MIN);
      return { it, pr: w * (1 + (now - effectiveDue(it, w)) / span) + s.lapses * 0.05 };
    })
    .sort((a, b) => b.pr - a.pr)
    .map((x) => x.it);
}

export function newItems(pool = state.items) {
  return pool.filter(isStudyItem)
    .filter((it) => !srsOf(it).seen)
    .map((it) => ({ it, w: itemWeight(it) }))
    .sort((a, b) => b.w - a.w || (a.it.createdAt || 0) - (b.it.createdAt || 0))
    .map((x) => x.it);
}

function weightedPick(arr, weightFn, n) {
  const pool = arr.map((x) => ({ x, w: Math.max(0.0001, weightFn(x)) }));
  const out = [];
  while (out.length < n && pool.length) {
    const total = pool.reduce((a, b) => a + b.w, 0);
    let r = Math.random() * total;
    let i = 0;
    for (; i < pool.length - 1; i++) { r -= pool[i].w; if (r <= 0) break; }
    out.push(pool[i].x);
    pool.splice(i, 1);
  }
  return out;
}

// Build today's routine. Always fills to `goal` with reinforcement so questions keep coming.
export function buildRoutine({ courseId = null, size = state.settings.goal } = {}) {
  const pool = (courseId ? itemsOfCourse(courseId) : state.items).filter(isStudyItem);
  const due = dueItems(pool);
  const newLeft = Math.max(0, state.settings.newPerDay - newIntroducedToday());
  const fresh = newItems(pool).filter((it) => itemWeight(it) >= 0.5).slice(0, newLeft);
  let q = [];
  const nNew = Math.min(fresh.length, Math.max(Math.ceil(size * 0.35), size - due.length));
  q.push(...due.slice(0, size - nNew));
  q.push(...fresh.slice(0, nNew));
  if (q.length < size) {
    const used = new Set(q.map((i) => i.id));
    const rest = pool.filter((it) => srsOf(it).seen && !used.has(it.id));
    q.push(...weightedPick(rest, (it) => itemWeight(it) * (1.4 - mastery(it)) * (1 + srsOf(it).lapses * 0.3), size - q.length));
  }
  return interleave(q);
}

export function counts(courseId = null) {
  const pool = courseId ? itemsOfCourse(courseId) : state.items;
  const newLeft = Math.max(0, state.settings.newPerDay - newIntroducedToday());
  return {
    due: dueItems(pool).length,
    fresh: Math.min(newLeft, newItems(pool).filter((it) => itemWeight(it) >= 0.5).length),
    total: pool.filter(isStudyItem).length,
  };
}

// shuffle but keep same-topic items from clumping
export function interleave(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  for (let i = 1; i < a.length; i++) {
    if (a[i].topicId === a[i - 1].topicId) {
      const k = a.findIndex((x, idx) => idx > i && x.topicId !== a[i - 1].topicId);
      if (k > 0) [a[i], a[k]] = [a[k], a[i]];
    }
  }
  return a;
}

// practice selection: favors weak + currently weighted items, any due status
export function pickForPractice(pool, n) {
  return interleave(weightedPick(pool, (it) => (0.25 + itemWeight(it)) * (1.5 - mastery(it)) * (srsOf(it).seen ? 1 : 0.8), n));
}

export function weakest(n = 10, pool = state.items) {
  return pool.filter((it) => isStudyItem(it) && srsOf(it).seen)
    .sort((a, b) => (mastery(a) - srsOf(a).lapses * 0.05) - (mastery(b) - srsOf(b).lapses * 0.05))
    .slice(0, n);
}
