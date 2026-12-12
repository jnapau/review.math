// Small DOM helpers: element creation, toast, modal dialogs.
import { esc } from './mathx.js';

export function h(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

let toastTimer;
export function toast(msg, ms = 2200) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

export function modal(inner, { onClose } = {}) {
  const back = h(`<div class="modal-back"><div class="modal card">${inner}</div></div>`);
  document.body.appendChild(back);
  requestAnimationFrame(() => back.classList.add('open'));
  const close = (v) => { back.classList.remove('open'); setTimeout(() => back.remove(), 180); onClose && onClose(v); };
  back.addEventListener('mousedown', (e) => { if (e.target === back) close(null); });
  back._close = close;
  return { el: back.firstElementChild, close };
}

export function confirmBox(msg, { ok = 'Delete', danger = true } = {}) {
  return new Promise((res) => {
    const m = modal(`<p class="modal-msg">${esc(msg)}</p><div class="row end gap"><button class="btn ghost" data-v="0">Cancel</button><button class="btn ${danger ? 'danger' : 'primary'}" data-v="1">${esc(ok)}</button></div>`, { onClose: (v) => res(!!v) });
    m.el.querySelectorAll('button').forEach((b) => b.onclick = () => m.close(b.dataset.v === '1'));
    m.el.querySelector('[data-v="1"]').focus();
  });
}

export function promptBox(title, value = '', { ok = 'Save', placeholder = '' } = {}) {
  return new Promise((res) => {
    const m = modal(`<h3>${esc(title)}</h3><input class="input" value="${esc(value)}" placeholder="${esc(placeholder)}"><div class="row end gap"><button class="btn ghost" data-v="0">Cancel</button><button class="btn primary" data-v="1">${esc(ok)}</button></div>`, { onClose: (v) => res(v) });
    const inp = m.el.querySelector('input');
    inp.focus(); inp.select();
    const submit = () => { const v = inp.value.trim(); m.close(v || null); };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); if (e.key === 'Escape') m.close(null); });
    m.el.querySelector('[data-v="1"]').onclick = submit;
    m.el.querySelector('[data-v="0"]').onclick = () => m.close(null);
  });
}

export function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const pad2 = (n) => String(n).padStart(2, '0');
const iso = (y, m, d) => `${y}-${pad2(m + 1)}-${pad2(d)}`;

export function formatDate(str) {
  if (!str) return '';
  const [y, m, d] = str.split('-').map(Number);
  if (!y || !m || !d) return str;
  return `${MONTHS_SHORT[m - 1]} ${d}, ${y}`;
}

let activeCal = null;
export function closeCalendar() {
  if (activeCal) { activeCal.close(); activeCal = null; }
}

export function openCalendar(anchor, value, onSelect) {
  if (activeCal && activeCal.anchor === anchor) { closeCalendar(); return; }
  closeCalendar();

  const now = new Date();
  const todayIso = iso(now.getFullYear(), now.getMonth(), now.getDate());
  let viewYear = now.getFullYear(), viewMonth = now.getMonth();
  if (value && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m] = value.split('-').map(Number);
    viewYear = y; viewMonth = m - 1;
  }
  let pickMonthMode = false;

  const back = h('<div class="cal-back"></div>');
  const pop = h('<div class="cal-pop card" role="dialog" aria-label="Choose date"></div>');
  back.appendChild(pop);
  document.body.appendChild(back);

  const place = () => {
    const mobile = window.innerWidth <= 560;
    pop.classList.toggle('cal-mobile', mobile);
    if (mobile) { pop.style.top = ''; pop.style.left = ''; return; }
    const r = anchor.getBoundingClientRect();
    const w = 288, estH = pop.offsetHeight || 320;
    const left = Math.max(12, Math.min(window.innerWidth - w - 12, r.left));
    const spaceBelow = window.innerHeight - r.bottom;
    const top = spaceBelow >= estH + 10 || spaceBelow >= r.top
      ? Math.min(window.innerHeight - estH - 12, r.bottom + 6)
      : Math.max(12, r.top - estH - 6);
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
  };

  const renderCal = () => {
    if (pickMonthMode) {
      pop.innerHTML = `
        <div class="cal-head">
          <button type="button" class="icon-btn cal-prev" aria-label="Previous year"><svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg></button>
          <button type="button" class="cal-title" aria-label="Back to days">${viewYear}</button>
          <button type="button" class="icon-btn cal-next" aria-label="Next year"><svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg></button>
        </div>
        <div class="cal-months">${MONTHS_SHORT.map((mn, i) => `<button type="button" class="cal-m ${i === viewMonth ? 'sel' : ''}" data-m="${i}">${mn}</button>`).join('')}</div>
        <div class="cal-foot">
          <button type="button" class="btn ghost sm cal-today">Today</button>
          ${value ? '<button type="button" class="btn ghost sm cal-clear">Clear</button>' : ''}
        </div>`;
      pop.querySelector('.cal-prev').onclick = () => { viewYear--; renderCal(); };
      pop.querySelector('.cal-next').onclick = () => { viewYear++; renderCal(); };
      pop.querySelector('.cal-title').onclick = () => { pickMonthMode = false; renderCal(); };
      pop.querySelectorAll('.cal-m').forEach((b) => (b.onclick = () => { viewMonth = +b.dataset.m; pickMonthMode = false; renderCal(); }));
    } else {
      const firstDow = new Date(viewYear, viewMonth, 1).getDay();
      const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
      const prevDays = new Date(viewYear, viewMonth, 0).getDate();
      const totalCells = Math.ceil((firstDow + daysInMonth) / 7) * 7;
      const cells = [];
      for (let i = 0; i < totalCells; i++) {
        let y = viewYear, m = viewMonth, d, out = false;
        if (i < firstDow) {
          d = prevDays - firstDow + i + 1; m--; if (m < 0) { m = 11; y--; } out = true;
        } else if (i >= firstDow + daysInMonth) {
          d = i - (firstDow + daysInMonth) + 1; m++; if (m > 11) { m = 0; y++; } out = true;
        } else {
          d = i - firstDow + 1;
        }
        const key = iso(y, m, d);
        const cls = ['cal-d', out ? 'out' : '', key === todayIso ? 'today' : '', key === value ? 'sel' : ''].filter(Boolean).join(' ');
        cells.push(`<button type="button" class="${cls}" data-d="${key}">${d}</button>`);
      }
      pop.innerHTML = `
        <div class="cal-head">
          <button type="button" class="icon-btn cal-prev" aria-label="Previous month"><svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg></button>
          <button type="button" class="cal-title" title="Switch month or year">${MONTHS[viewMonth]} ${viewYear}</button>
          <button type="button" class="icon-btn cal-next" aria-label="Next month"><svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg></button>
        </div>
        <div class="cal-dow">${DAYS.map((d) => `<span>${d}</span>`).join('')}</div>
        <div class="cal-grid">${cells.join('')}</div>
        <div class="cal-foot">
          <button type="button" class="btn ghost sm cal-today">Today</button>
          ${value ? '<button type="button" class="btn ghost sm cal-clear">Clear</button>' : ''}
        </div>`;
      pop.querySelector('.cal-prev').onclick = () => { viewMonth--; if (viewMonth < 0) { viewMonth = 11; viewYear--; } renderCal(); };
      pop.querySelector('.cal-next').onclick = () => { viewMonth++; if (viewMonth > 11) { viewMonth = 0; viewYear++; } renderCal(); };
      pop.querySelector('.cal-title').onclick = () => { pickMonthMode = true; renderCal(); };
      pop.querySelectorAll('.cal-d').forEach((b) => (b.onclick = () => { const picked = b.dataset.d; close(); onSelect(picked); }));
    }
    pop.querySelector('.cal-today').onclick = () => { close(); onSelect(todayIso); };
    const clr = pop.querySelector('.cal-clear');
    if (clr) clr.onclick = () => { close(); onSelect(''); };
    place();
  };

  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const onResize = () => place();
  const onHash = () => close();
  const close = () => {
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('scroll', onResize);
    window.removeEventListener('hashchange', onHash);
    back.classList.remove('open');
    setTimeout(() => back.remove(), 140);
    if (activeCal && activeCal.close === close) activeCal = null;
  };
  back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  window.addEventListener('keydown', onKey);
  window.addEventListener('resize', onResize);
  window.addEventListener('scroll', onResize, { passive: true });
  window.addEventListener('hashchange', onHash);

  activeCal = { anchor, close };
  renderCal();
  requestAnimationFrame(() => { place(); back.classList.add('open'); });
}
