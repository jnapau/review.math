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
