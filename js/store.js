// Persistent state: localStorage (+ persistent storage request) and cloud sync via /api (Supabase).
const KEY = 'reviewmath:v1';
const SNAP_KEY = 'reviewmath:snapshot';
const USER_KEY = 'reviewmath:user';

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
  out.courses.forEach((c) => { c.references ||= []; });
  out.topics.forEach((t) => { t.references ||= []; });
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
export const isStudyItem = (it) => it.type !== 'solve';
export const topicsOf = (courseId) => state.topics.filter((t) => t.courseId === courseId).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
export const itemsOf = (topicId) => state.items.filter((i) => i.topicId === topicId);
export const itemsOfCourse = (courseId) => {
  const ids = new Set(topicsOf(courseId).map((t) => t.id));
  return state.items.filter((i) => ids.has(i.topicId));
};
export const courseOfItem = (it) => { const t = topic(it.topicId); return t ? course(t.courseId) : null; };

export function addCourse(name) {
  const c = {
    id: uid(), name, createdAt: Date.now(), cumulativeFinal: true, references: [],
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
  const t = { id: uid(), courseId, name, examId: examId ?? currentExamId(c), order: topicsOf(courseId).length, createdAt: Date.now(), references: [] };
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

// ---------- Cloud Auth & Sync (/api/auth + /api/data -> Supabase) ----------
export const auth = { checked: false, configured: false, authenticated: false, user: '', offline: false };
export const syncStatus = { text: '', busy: false, lastSync: 0, error: false };

const syncListeners = new Set();
const authListeners = new Set();
export const onSync = (fn) => syncListeners.add(fn);
export const onAuth = (fn) => authListeners.add(fn);

function setStatus(text, { busy = false, error = false, synced = false } = {}) {
  syncStatus.text = text;
  syncStatus.busy = busy;
  syncStatus.error = error;
  if (synced) syncStatus.lastSync = Date.now();
  syncListeners.forEach((f) => f());
}
function notifyAuth() { authListeners.forEach((f) => f()); }

let pushTimer = null;
let dirty = false;

export async function checkAuth() {
  if (location.protocol === 'file:') {
    Object.assign(auth, { checked: true, configured: false, authenticated: false, user: '', offline: false });
    return auth;
  }
  try {
    const res = await fetch('/api/auth', { credentials: 'same-origin', cache: 'no-store' });
    const ct = res.headers.get('content-type') || '';
    if (!res.ok || !ct.includes('application/json')) {
      Object.assign(auth, { checked: true, configured: false, authenticated: false, user: '', offline: false });
      return auth;
    }
    const j = await res.json();
    Object.assign(auth, { checked: true, configured: !!j.configured, authenticated: !!j.authenticated, user: j.user || '', offline: false });
    if (auth.authenticated && auth.user) localStorage.setItem(USER_KEY, auth.user);
    return auth;
  } catch {
    // Offline fallback: if user already signed in previously on this device, allow offline review.
    const savedUser = localStorage.getItem(USER_KEY) || '';
    Object.assign(auth, { checked: true, configured: !!savedUser, authenticated: !!savedUser, user: savedUser, offline: true });
    if (savedUser) setStatus('Offline — saved locally, will sync when back online');
    return auth;
  }
}

export async function login(username, password) {
  const res = await fetch('/api/auth', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || `Sign in failed (${res.status})`);
  Object.assign(auth, { checked: true, configured: true, authenticated: true, user: j.user || username, offline: false });
  localStorage.setItem(USER_KEY, auth.user);
  return auth;
}

export async function logout() {
  if (dirty) { try { await push(); } catch {} }
  clearTimeout(pushTimer);
  dirty = false;
  try { await fetch('/api/auth', { method: 'DELETE', credentials: 'same-origin' }); } catch {}
  localStorage.removeItem(KEY);
  localStorage.removeItem(SNAP_KEY);
  localStorage.removeItem(USER_KEY);
  localStorage.removeItem('reviewmath:draft');
  state = fresh();
  Object.assign(auth, { authenticated: false, user: '', offline: false });
  setStatus('');
  notifyAuth();
}

function schedulePush() {
  if (!auth.configured || !auth.authenticated) return;
  dirty = true;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => push().catch(() => {}), 1500);
}

export function flushPush() {
  if (!dirty || !auth.configured || !auth.authenticated) return;
  clearTimeout(pushTimer);
  const body = JSON.stringify(state);
  const keepalive = body.length < 60000;
  dirty = false;
  fetch('/api/data', {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body,
    keepalive,
  }).then((res) => {
    if (res.ok) setStatus('Synced ' + new Date().toLocaleTimeString(), { synced: true });
    else dirty = true;
  }).catch(() => { dirty = true; });
}

export async function push() {
  if (!auth.configured || !auth.authenticated) return false;
  clearTimeout(pushTimer);
  setStatus('Saving to cloud…', { busy: true });
  let res;
  try {
    res = await fetch('/api/data', {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(state),
    });
  } catch {
    dirty = true;
    setStatus('Offline — saved locally', { error: true });
    return false;
  }
  if (res.status === 401) {
    auth.authenticated = false;
    setStatus('Session expired — please sign in again', { error: true });
    notifyAuth();
    return false;
  }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    dirty = true;
    setStatus(j.error || `Cloud save failed (${res.status})`, { error: true });
    throw new Error(j.error || 'push failed');
  }
  dirty = false;
  auth.offline = false;
  setStatus('Synced ' + new Date().toLocaleTimeString(), { synced: true });
  return true;
}

export async function pull({ force = false } = {}) {
  if (!auth.configured || !auth.authenticated) return false;
  setStatus('Syncing…', { busy: true });
  let res;
  try {
    res = await fetch('/api/data', { credentials: 'same-origin', cache: 'no-store' });
  } catch {
    setStatus('Offline — using local copy');
    return false;
  }
  if (res.status === 401) {
    auth.authenticated = false;
    notifyAuth();
    return false;
  }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    setStatus(j.error || `Cloud load failed (${res.status})`, { error: true });
    return false;
  }
  auth.offline = false;
  const remote = j.data;
  const remoteAt = Number(j.updatedAt || remote?.updatedAt || 0);
  const localAt = Number(state.updatedAt || 0);
  const hasLocalData = state.courses.length > 0 || state.items.length > 0 || Object.keys(state.log || {}).length > 0;

  if (!remote) {
    if (hasLocalData) {
      await push();
      return false;
    }
    setStatus('Synced ' + new Date().toLocaleTimeString(), { synced: true });
    return false;
  }
  if (force || remoteAt > localAt) {
    dirty = false;
    replaceState(remote);
    setStatus('Synced ' + new Date().toLocaleTimeString(), { synced: true });
    return true;
  }
  if (localAt > remoteAt && hasLocalData) {
    await push();
    return false;
  }
  setStatus('Synced ' + new Date().toLocaleTimeString(), { synced: true });
  return false;
}
