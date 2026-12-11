// Gedeelde helpers: realtime verbinding met automatisch herverbinden en klokcorrectie.

// ?room=test: verbind met de testkamer in plaats van de echte quiz
export const ROOM = new URLSearchParams(location.search).get('room') === 'test' ? 'test' : '';

// ---------- thema ----------
export const THEMES = {
  klassiek: 'Klassiek',
  kerstnacht: 'Kerstnacht',
  noorderlicht: 'Noorderlicht',
  neon: 'Neon disco',
};
export function applyTheme(t) {
  if (!THEMES[t]) t = 'klassiek';
  if (document.documentElement.dataset.theme !== t) {
    document.documentElement.dataset.theme = t;
    dispatchEvent(new CustomEvent('pq-theme', { detail: t }));
  }
  try { localStorage.setItem('pq_theme', t); } catch {}
}
// meteen het thema van de quiz ophalen (ook vóór het inloggen)
// eigen logo (geüpload in het beheer): op elk thema op de plek van het merkje rechtsboven
let curLogo = null;
export function applyLogo(url) {
  url = url || '';
  if (url === curLogo) return;
  curLogo = url;
  const root = document.documentElement;
  if (url) root.dataset.logo = '1'; else delete root.dataset.logo;
  const swap = () => document.querySelectorAll('img.brandLogo').forEach(img => {
    if (url) { if (img.getAttribute('src') !== url) img.setAttribute('src', url); img.classList.add('custom'); }
    else img.removeAttribute('src');
  });
  swap();
  if (!applyLogo.bound) { applyLogo.bound = true; addEventListener('DOMContentLoaded', swap); }
}
fetch('/api/public' + (ROOM ? '?room=test' : '')).then(r => r.json()).then(d => { applyTheme(d.theme); applyLogo(d.logo); }).catch(() => {});
export function connect({ role, params = {}, onState, onMessage, onStatus }) {
  let ws, retry = 0, timer, alive = true;
  const api = { offset: 0, send, close: () => { alive = false; ws?.close(); } };

  function open() {
    const qs = new URLSearchParams({ role, ...params() });
    if (ROOM) qs.set('room', ROOM);
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}/ws?${qs}`);
    ws.onopen = () => { retry = 0; onStatus?.('online'); };
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.now) api.offset = msg.now - Date.now();
      if (msg.theme) applyTheme(msg.theme);
      if (typeof msg.logo === 'string') applyLogo(msg.logo);
      if (msg.t === 'state') onState?.(msg);
      else onMessage?.(msg);
    };
    ws.onclose = (ev) => {
      onStatus?.(ev.code === 1006 && retry > 3 ? 'offline' : 'reconnecting');
      if (!alive) return;
      clearTimeout(timer);
      timer = setTimeout(open, Math.min(5000, 400 * 2 ** retry++));
    };
    ws.onerror = () => {};
  }
  function send(obj) {
    if (ws?.readyState === 1) { ws.send(JSON.stringify(obj)); return true; }
    return false;
  }
  // houd de verbinding warm (sommige netwerken sluiten stille sockets)
  setInterval(() => send({ t: 'ping' }), 25000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && ws?.readyState > 1) { clearTimeout(timer); open(); }
  });
  open();
  return api;
}

export function timeLeft(timer, offset) {
  if (!timer) return null;
  if (!timer.running) return Math.max(0, Math.ceil((timer.left || 0) / 1000));
  return Math.max(0, Math.ceil((timer.endsAt - (Date.now() + offset)) / 1000));
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
// Vraagtekst over meerdere regels: eerste regel als kopje, gewone regels als tekst, regels met • als lijstje feitjes.
export const isRichText = (t) => String(t || '').trim().includes('\n');
export function qTextHtml(text) {
  const lines = String(text || '').split('\n').map(l => l.trim()).filter(Boolean);
  if (lines.length < 2) return esc(text);
  let h = `<span class="qLead">${esc(lines[0])}</span>`, facts = [];
  const flush = () => { if (facts.length) h += `<ul class="qFacts">${facts.map(f => `<li>${esc(f)}</li>`).join('')}</ul>`; facts = []; };
  for (const l of lines.slice(1)) {
    if (/^[•*-]\s/.test(l)) facts.push(l.replace(/^[•*-]\s+/, ''));
    else { flush(); h += `<span class="qBody">${esc(l)}</span>`; }
  }
  flush();
  return h;
}
export const OPTION_COLORS = ['var(--opt0)', 'var(--opt1)', 'var(--opt2)', 'var(--opt3)', 'var(--opt4)', 'var(--opt5)']; // volgen het thema
