// Persistent state: localStorage (+ persistent storage request) and optional GitHub Gist sync.
const KEY = 'reviewmath:v1';
const SYNC_KEY = 'reviewmath:sync';
const SNAP_KEY = 'reviewmath:snapshot';

export const DEFAULT_SETTINGS = {
  goal: 30,          // items per daily routine
  newPerDay: 15,     // new items introduced per day
  maxIvl: 14,        // max days between reviews (keeps things coming back)
  halfLife: 10,      // days for a finished exam's topics to drop to half frequency
  floor: 0.12,       // minimum frequency for old exam topics
  finalRamp: 14,     // days before a cumulative final when old topics ramp back
  sound: true,
  volume: 0.6,
  motion: true,
  haptics: true,
  theme: 'auto',
  macros: '',
};

function fresh() {
  return { version: 1, updatedAt: 0, courses: [], topics: [], items: [], log: {}, settings: { ...DEFAULT_SETTINGS }, meta: {} };
}

export let state = fresh();
const listeners = new Set();
export const onChange = (fn) => listeners.add(fn);

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) state = normalize(JSON.parse(raw));
  } catch (e) {
    console.error('Failed to load state', e);
    try { const snap = localStorage.getItem(SNAP_KEY); if (snap) state = normalize(JSON.parse(snap)); } catch {}
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  return state;
}

function normalize(s) {
  const f = fresh();
  const out = { ...f, ...s };
  out.settings = { ...DEFAULT_SETTINGS, ...(s.settings || {}) };
  out.courses ||= []; out.topics ||= []; out.items ||= []; out.log ||= {}; out.meta ||= {};
  return out;
}

let snapTimer = null;
export function commit({ silent = false, sync = true } = {}) {
  state.updatedAt = Date.now();
  writeLocal();
  if (sync) schedulePush();
  if (!silent) listeners.forEach((fn) => fn());
}

function writeLocal() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch (e) {
    console.error(e);
    alert('Could not save — browser storage may be full. Export a backup in Settings.');
  }
  clearTimeout(snapTimer);
  snapTimer = setTimeout(() => { try { localStorage.setItem(SNAP_KEY, JSON.stringify(state)); } catch {} }, 30000);
}

export function replaceState(s) {
  state = normalize(s);
  writeLocal();
  listeners.forEach((fn) => fn());
}

export function exportJSON() {
  return JSON.stringify(state, null, 1);
}

// ---------- lookups ----------
export const course = (id) => state.courses.find((c) => c.id === id);
export const topic = (id) => state.topics.find((t) => t.id === id);
export const item = (id) => state.items.find((i) => i.id === id);
export const topicsOf = (courseId) => state.topics.filter((t) => t.courseId === courseId).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
export const itemsOf = (topicId) => state.items.filter((i) => i.topicId === topicId);
export const itemsOfCourse = (courseId) => {
  const ids = new Set(topicsOf(courseId).map((t) => t.id));
  return state.items.filter((i) => ids.has(i.topicId));
};
export const courseOfItem = (it) => { const t = topic(it.topicId); return t ? course(t.courseId) : null; };

export function addCourse(name) {
  const c = {
    id: uid(), name, createdAt: Date.now(), cumulativeFinal: true,
    exams: [
      { id: uid(), name: 'Exam 1', date: '', done: false },
      { id: uid(), name: 'Exam 2', date: '', done: false },
      { id: uid(), name: 'Exam 3', date: '', done: false },
      { id: uid(), name: 'Final', date: '', done: false, final: true },
    ],
  };
  state.courses.push(c);
  commit();
  return c;
}

export function addTopic(courseId, name, examId = null) {
  const c = course(courseId);
  const t = { id: uid(), courseId, name, examId: examId ?? currentExamId(c), order: topicsOf(courseId).length, createdAt: Date.now() };
  state.topics.push(t);
  commit();
  return t;
}

export function deleteCourse(id) {
  const tIds = new Set(state.topics.filter((t) => t.courseId === id).map((t) => t.id));
  state.items = state.items.filter((i) => !tIds.has(i.topicId));
  state.topics = state.topics.filter((t) => t.courseId !== id);
  state.courses = state.courses.filter((c) => c.id !== id);
  commit();
}

export function deleteTopic(id) {
  state.items = state.items.filter((i) => i.topicId !== id);
  state.topics = state.topics.filter((t) => t.id !== id);
  commit();
}

export function currentExamId(c) {
  if (!c) return null;
  const today = todayStr();
  const ex = c.exams.find((e) => !isExamPast(e, today));
  return (ex || c.exams[c.exams.length - 1])?.id ?? null;
}

export function isExamPast(e, today = todayStr()) {
  return !!(e.done || (e.date && e.date < today));
}

// ---------- dates & log ----------
export function todayStr(d = new Date()) {
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}
export function daysBetween(a, b) {
  const pa = new Date(a + 'T00:00:00'), pb = new Date(b + 'T00:00:00');
  return Math.round((pb - pa) / 86400000);
}
export function logReview(correct, isNew) {
  const d = todayStr();
  const L = (state.log[d] ||= { n: 0, ok: 0, new: 0 });
  L.n++; if (correct) L.ok++; if (isNew) L.new++;
}
export function streak() {
  let s = 0; const d = new Date();
  if (!(state.log[todayStr(d)]?.n > 0)) d.setDate(d.getDate() - 1);
  while (state.log[todayStr(d)]?.n > 0) { s++; d.setDate(d.getDate() - 1); }
  return s;
}

// ---------- GitHub Gist sync (optional, cross-device) ----------
export function getSync() {
  try { return JSON.parse(localStorage.getItem(SYNC_KEY)) || {}; } catch { return {}; }
}
export function setSync(s) { localStorage.setItem(SYNC_KEY, JSON.stringify(s)); }

const GIST_FILE = 'review-math-data.json';
let pushTimer = null;
export const syncStatus = { text: '', busy: false };
const syncListeners = new Set();
export const onSync = (fn) => syncListeners.add(fn);
function setStatus(text, busy = false) { syncStatus.text = text; syncStatus.busy = busy; syncListeners.forEach((f) => f()); }

function headers(token) {
  return { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' };
}

function schedulePush() {
  const s = getSync();
  if (!s.token || !s.auto) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => push().catch(() => {}), 4000);
}

export async function push() {
  const s = getSync();
  if (!s.token) throw new Error('No token');
  setStatus('Saving to cloud…', true);
  const body = JSON.stringify({ description: 'review.math data (private)', files: { [GIST_FILE]: { content: JSON.stringify(state) } } });
  let res;
  if (s.gistId) res = await fetch(`https://api.github.com/gists/${s.gistId}`, { method: 'PATCH', headers: headers(s.token), body });
  else res = await fetch('https://api.github.com/gists', { method: 'POST', headers: headers(s.token), body: JSON.stringify({ ...JSON.parse(body), public: false }) });
  if (!res.ok) { setStatus(`Cloud save failed (${res.status})`); throw new Error('push failed ' + res.status); }
  const j = await res.json();
  setSync({ ...getSync(), gistId: j.id, lastSync: Date.now() });
  setStatus('Synced ' + new Date().toLocaleTimeString());
}

export async function pull({ force = false } = {}) {
  const s = getSync();
  if (!s.token || !s.gistId) return false;
  setStatus('Checking cloud…', true);
  const res = await fetch(`https://api.github.com/gists/${s.gistId}`, { headers: headers(s.token), cache: 'no-store' });
  if (!res.ok) { setStatus(`Cloud load failed (${res.status})`); return false; }
  const j = await res.json();
  const f = j.files?.[GIST_FILE];
  if (!f) { setStatus('No data in gist yet'); return false; }
  let content = f.content;
  if (f.truncated) content = await (await fetch(f.raw_url)).text();
  const remote = JSON.parse(content);
  if (force || (remote.updatedAt || 0) > (state.updatedAt || 0)) {
    replaceState(remote);
    setStatus('Loaded latest from cloud');
    return true;
  }
  setStatus('Up to date');
  return false;
}

export async function findExistingGist(token) {
  const res = await fetch('https://api.github.com/gists?per_page=100', { headers: headers(token) });
  if (!res.ok) throw new Error('Token rejected (' + res.status + ')');
  const list = await res.json();
  const g = list.find((x) => x.files && x.files[GIST_FILE]);
  return g ? g.id : null;
}
