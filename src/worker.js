// Pubquiz app — Cloudflare Worker + Durable Object
// Eén quiz-instantie ("main") houdt alle state bij en praat realtime via WebSockets met:
// het grote scherm (/scherm), de teamtelefoons (/), de beheeromgeving (/beheer),
// de jury (/jury) en de redactie die vragen bijhoudt (/redactie).

import { DEMO_QUIZ } from './demo.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/ws' || url.pathname.startsWith('/api/')) {
      const main = env.QUIZ.get(env.QUIZ.idFromName('main'));
      // headers die alleen de worker zelf mag zetten
      const headers = new Headers(request.headers);
      headers.delete('x-pq-room'); headers.delete('x-pq-tester');
      // testkamer: een losse quiz-instantie om alles uit te proberen zonder de echte quiz te raken.
      // Media (foto's, muziek) komt altijd uit de echte quiz.
      if (url.searchParams.get('room') === 'test' && !url.pathname.startsWith('/api/media')) {
        headers.set('x-pq-room', 'test');
        const role = url.searchParams.get('role');
        if (url.pathname === '/ws' && ['admin', 'judge', 'editor'].includes(role)) {
          // in de testkamer mag de redactie ook bedienen: pincode controleren bij de echte quiz
          const pin = url.searchParams.get('pin') || '';
          const r = await main.fetch(new Request(`https://quiz/api/check-pin?role=editor&pin=${encodeURIComponent(pin)}`)).then(r => r.json()).catch(() => ({}));
          if (!r.ok) return new Response('Onjuiste pincode', { status: 401 });
          headers.set('x-pq-tester', '1');
        }
        return env.QUIZ.get(env.QUIZ.idFromName('test')).fetch(new Request(request, { headers }));
      }
      return main.fetch(new Request(request, { headers }));
    }
    return env.ASSETS.fetch(request);
  },
};

const THEMES = ['klassiek', 'kerstnacht', 'noorderlicht', 'neon'];
// Achtergrondmuziek: een radiostream (standaard Sky Radio Christmas), een YouTube-link of eigen mp3's.
const SKY_CHRISTMAS = 'https://playerservices.streamtheworld.com/api/livestream-redirect/SRGSTR08.mp3';
const BGM_DEFAULT = { on: false, volume: 0.35, source: 'radio', radio: SKY_CHRISTMAS, youtube: '', tracks: [], skip: 0 };
const httpUrl = (u) => { const s = String(u || '').trim().slice(0, 500); return /^https?:\/\/[^\s"'<>]+$/.test(s) ? s : ''; };
function normBgm(m) {
  const b = { ...BGM_DEFAULT, ...(m || {}) };
  if (!['radio', 'youtube', 'files'].includes(b.source)) b.source = b.tracks?.length ? 'files' : 'radio';
  if (!b.radio) b.radio = SKY_CHRISTMAS;
  return b;
}
const uid = () => crypto.randomUUID().replace(/-/g, '').slice(0, 12);
const TYPES = ['mc', 'open', 'estimate', 'duo', 'older'];
const MEDIA_CHUNK = 1024 * 1024;          // 1 MB per opslagblok
const MEDIA_MAX = 25 * 1024 * 1024;       // max 25 MB per bestand

// ---------- tekstvergelijking voor open vragen ----------
const ARTICLES = /^(the|de|het|een|a|an|le|la|les|el|der|die|das)\s+/;
export function normalize(s) {
  return String(s ?? '')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' en ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(ARTICLES, '');
}
function lev(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m) return n; if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}
// geeft { auto: true|false, near: bool, score: 0..1 }
export function judgeOpen(given, accepted) {
  const g = normalize(given);
  if (!g) return { auto: false, near: false, score: 0 };
  let best = 0, near = false;
  for (const acc of accepted || []) {
    const a = normalize(acc);
    if (!a) continue;
    if (a === g) return { auto: true, near: false, score: 1 };
    const sim = 1 - lev(a, g) / Math.max(a.length, g.length);
    best = Math.max(best, sim);
    if (a.length >= 4 && g.length >= 4 && (g.includes(a) || a.includes(g))) near = true;
  }
  if (best >= 0.8) return { auto: true, near: true, score: best }; // typfoutje: automatisch goed, wel gemarkeerd
  if (best >= 0.6 || near) return { auto: false, near: true, score: Math.max(best, 0.6) }; // lijkt erop: ter beoordeling
  return { auto: false, near: false, score: best };
}
// Twee antwoorden: volgorde maakt niet uit, elk antwoord telt één keer
export function judgeDuo(values, q) {
  const lists = [q.answers || [], q.answers2 || []];
  const v = Array.isArray(values) ? values : [values, ''];
  const j = (i, l) => judgeOpen(v[i], lists[l]);
  const straight = [j(0, 0), j(1, 1)];
  const swapped = [j(0, 1), j(1, 0)];
  const rate = (p) => p.reduce((s, x) => s + (x.auto ? 2 : 0) + x.score, 0);
  return rate(swapped) > rate(straight) ? swapped : straight;
}

// ---------- vraag-helpers ----------
// Is de vraag compleet genoeg om in de quiz te komen?
export function isComplete(q) {
  if (q.type === 'older') { const b = rival(q); return !!(q.song?.title && q.song?.date && b.name && b.date); }
  if (!String(q.text || '').trim()) return false;
  if (q.type === 'mc') return (q.options || []).filter(Boolean).length >= 2;
  if (q.type === 'open') return (q.answers || []).filter(Boolean).length > 0;
  if (q.type === 'duo') return (q.answers || []).filter(Boolean).length > 0 && (q.answers2 || []).filter(Boolean).length > 0;
  return true;
}
export const isPlayable = (q) => !q.draft && isComplete(q);
// Wie is ouder: A = het nummer, B = de tegenstander (een collega, of een ander nummer als vs === 'song')
function rival(q) {
  if (q.vs === 'song') return { kind: 'song', name: q.song2?.title || '', artist: q.song2?.artist || '', date: q.song2?.date || '', photo: '' };
  return { kind: 'person', name: q.person?.name || '', artist: '', date: q.person?.birthdate || '', photo: q.person?.photo || '' };
}
// datums mogen ook alleen jaar (1978) of jaar-maand (1975-12) zijn
const dateKey = (d) => { const [y, m = '07', dd = '01'] = String(d || '').split('-'); return `${y}-${m}-${dd}`; };
export function olderIndex(q) {
  return dateKey(q.song?.date) <= dateKey(rival(q).date) ? 0 : 1;
}
function olderOptions(q) {
  return [q.song?.title || 'Nummer', rival(q).name || (q.vs === 'song' ? 'Nummer B' : 'Collega')];
}

// ---------- stappen van de quiz ----------
// spelregels: eerste slide na de QR-code, vóór ronde 1
export const RULES = [
  'Geen telefoon of laptop gebruiken om antwoorden op te zoeken. Je telefoon is alleen om antwoorden in te vullen.',
  'Overleggen mag binnen je eigen team, niet met andere teams. Niet voorzeggen en niet afkijken.',
  'Tijd om? Dan gaat het antwoordveld dicht. Wat dan niet is ingestuurd, telt niet.',
  'Spelling hoeft niet perfect. Is je antwoord herkenbaar, dan keurt de quizmaster het goed.',
  'De quizmaster heeft altijd gelijk.',
  'Stil bij de muziekfragmenten, zodat iedereen het kan horen.',
  'Gelijke stand? Dan beslist de quizmaster.',
  'Plezier gaat boven winnen!',
];
export function buildSteps(quiz) {
  const steps = [];
  if (quiz.showRules !== false && (quiz.rounds || []).some(r => r.questions.some(isPlayable))) steps.push({ type: 'rules' });
  (quiz.rounds || []).forEach((r, ri) => {
    const qs = r.questions.filter(isPlayable);
    if (!qs.length) return; // ronde zonder speelbare vragen slaan we over
    steps.push({ type: 'intro', ri, rid: r.id });
    qs.forEach((q, n) => steps.push({ type: 'question', ri, rid: r.id, qn: n + 1, qid: q.id }));
    if (r.review !== false) qs.forEach((q, n) => steps.push({ type: 'review', ri, rid: r.id, qn: n + 1, qid: q.id }));
    steps.push({ type: 'leaderboard', ri, rid: r.id });
  });
  steps.push({ type: 'final' });
  return steps;
}
// groepen (bv. markten bij Wie zoeken we?) met het aantal speelbare vragen en of ze aan staan
function quizGroups(quiz) {
  const hidden = quiz.hideGroupLabels || [];
  const map = new Map();
  for (const r of quiz.rounds || []) for (const q of r.questions || []) {
    if (!q.group) continue;
    const e = map.get(q.group) || { name: q.group, round: r.title, count: 0, on: !hidden.includes(q.group) };
    if (isPlayable(q)) e.count++;
    map.set(q.group, e);
  }
  return [...map.values()];
}
const stepKey = (s) => s ? `${s.type}:${s.rid || ''}:${s.qid || ''}` : '';

export class QuizRoom {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    ctx.blockConcurrencyWhile(async () => {
      const [quiz, teams, answers, game] = await Promise.all([
        ctx.storage.get('quiz'), ctx.storage.get('teams'), ctx.storage.get('answers'), ctx.storage.get('game'),
      ]);
      this.quiz = quiz || sanitizeQuiz(structuredClone(DEMO_QUIZ));
      this.teams = teams || {};
      this.answers = answers || {};
      this.game = { ...this.freshGame(), ...(game || {}) };
      this.steps = buildSteps(this.quiz);
    });
  }

  freshGame() {
    return {
      scene: 'fire',         // fire | join | quiz
      step: 0,
      closed: {},            // qid -> true
      timer: null,           // { qid, endsAt, left, duration, running }
      revealed: {},          // qid -> true (juiste antwoord getoond in review)
      showAnswers: {},       // qid -> true (teamantwoorden getoond in review)
      audio: null,           // { qid, state: playing|paused|stopped, restart, seq }
      qVolume: 1,            // volume van de muziekfragmenten bij vragen (0.05–1)
      theme: 'klassiek',     // vormgeving, zie THEMES
      bgm: { ...BGM_DEFAULT }, // achtergrondmuziek: radio, YouTube of eigen mp3's
      fireVideo: '',
      logo: '',              // eigen logo (upload); staat op elk thema rechtsboven
      snow: true,
      juryPin: '',
      editorPin: '',
      title: 'Kerstpubquiz',
      subtitle: 'Speel mee met je team!',
    };
  }

  get pin() { return String(this.env.ADMIN_PIN || '').trim(); }
  isAdmin(pin) { return !!this.pin && pin === this.pin; }
  get juryPin() { return this.game.juryPin || this.env.JURY_PIN || ''; }
  get editorPin() { return this.game.editorPin || this.env.EDITOR_PIN || ''; }
  canEdit(pin) { return this.isAdmin(pin) || (!!this.editorPin && pin === this.editorPin); }

  async save(...keys) {
    const obj = {};
    for (const k of keys) obj[k] = this[k];
    await this.ctx.storage.put(obj);
  }

  // ---------- HTTP ----------
  async fetch(request) {
    const url = new URL(request.url);
    const p = url.searchParams;

    if (url.pathname === '/api/public') {
      // openbare weergave-instellingen (thema en titels), zodat pagina's al vóór het inloggen in de juiste stijl staan
      const g = this.game;
      return Response.json({ theme: g.theme || 'klassiek', logo: g.logo || '', title: g.title, subtitle: g.subtitle, snow: g.snow, bgm: normBgm(g.bgm) }, { headers: { 'cache-control': 'no-store' } });
    }
    if (url.pathname === '/api/quiz' && request.method === 'GET') {
      if (!this.canEdit(p.get('pin'))) return new Response('Geen toegang', { status: 401 });
      return Response.json(this.quiz);
    }
    if (url.pathname === '/api/check-pin') {
      const role = p.get('role');
      if (role === 'judge') {
        if (!this.juryPin) return Response.json({ ok: false, message: 'De quizmaster heeft nog geen jury-pincode ingesteld' });
        return Response.json({ ok: p.get('pin') === this.juryPin });
      }
      if (role === 'editor') {
        if (!this.editorPin && !this.isAdmin(p.get('pin'))) return Response.json({ ok: false, message: 'De quizmaster heeft nog geen redactie-pincode ingesteld' });
        return Response.json({ ok: this.canEdit(p.get('pin')) });
      }
      if (!this.pin) return Response.json({ ok: false, message: 'Er is nog geen beheerpincode ingesteld. Zet in Cloudflare de geheime variabele ADMIN_PIN (zie de README).' });
      return Response.json({ ok: this.isAdmin(p.get('pin')) });
    }
    if (url.pathname === '/api/media' && request.method === 'POST') return this.uploadMedia(request, p);
    if (url.pathname.startsWith('/api/media/')) return this.serveMedia(request, url.pathname.split('/').pop());
    if (url.pathname !== '/ws') return new Response('Niet gevonden', { status: 404 });
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Verwacht websocket', { status: 426 });

    const role = p.get('role');
    if (!['screen', 'team', 'admin', 'judge', 'editor'].includes(role)) return new Response('Onbekende rol', { status: 400 });
    // in de testkamer heeft de worker de pincode al gecontroleerd bij de echte quiz
    const tester = request.headers.get('x-pq-room') === 'test' && request.headers.get('x-pq-tester') === '1';
    if (!tester) {
      if (role === 'admin' && !this.isAdmin(p.get('pin'))) return new Response('Onjuiste pincode', { status: 401 });
      if (role === 'judge' && (!this.juryPin || p.get('pin') !== this.juryPin)) return new Response('Onjuiste pincode', { status: 401 });
      if (role === 'editor' && !this.canEdit(p.get('pin'))) return new Response('Onjuiste pincode', { status: 401 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    let teamId = null;
    if (role === 'team') {
      const token = p.get('token');
      const team = Object.values(this.teams).find(t => t.token && t.token === token);
      if (team) teamId = team.id;
    }
    const name = ['judge', 'editor'].includes(role) ? (String(p.get('name') || '').trim().slice(0, 30) || (role === 'judge' ? 'Jury' : 'Redactie')) : null;
    this.ctx.acceptWebSocket(server, [role]);
    server.serializeAttachment({ role, teamId, name, ...(tester ? { tester: true, pin: p.get('pin') } : {}) });
    server.send(JSON.stringify(this.view(role, teamId)));
    if (role === 'admin' || role === 'editor') server.send(JSON.stringify({ t: 'quiz', quiz: this.quiz, demo: demoRounds() }));
    if (teamId || role === 'judge' || role === 'editor') this.broadcast();
    return new Response(null, { status: 101, webSocket: client });
  }

  // ---------- media (foto's en geluid), opgeslagen in de Durable Object ----------
  async uploadMedia(request, p) {
    if (!this.canEdit(p.get('pin'))) return new Response('Geen toegang', { status: 401 });
    const type = (request.headers.get('Content-Type') || 'application/octet-stream').split(';')[0];
    if (!/^(image|audio)\//.test(type)) return Response.json({ error: 'Alleen afbeeldingen of geluidsbestanden' }, { status: 400 });
    const buf = new Uint8Array(await request.arrayBuffer());
    if (!buf.length) return Response.json({ error: 'Leeg bestand' }, { status: 400 });
    if (buf.length > MEDIA_MAX) return Response.json({ error: 'Bestand is te groot (max 25 MB)' }, { status: 413 });
    const id = uid() + uid();
    const chunks = Math.ceil(buf.length / MEDIA_CHUNK);
    for (let i = 0; i < chunks; i++) {
      await this.ctx.storage.put(`m:${id}:${i}`, buf.slice(i * MEDIA_CHUNK, (i + 1) * MEDIA_CHUNK));
    }
    await this.ctx.storage.put(`m:${id}`, { type, size: buf.length, chunks, name: String(p.get('name') || '').slice(0, 120), at: Date.now() });
    return Response.json({ url: `/api/media/${id}`, size: buf.length, type });
  }

  async serveMedia(request, id) {
    const meta = await this.ctx.storage.get(`m:${id}`);
    if (!meta) return new Response('Niet gevonden', { status: 404 });
    const headers = { 'Content-Type': meta.type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=31536000, immutable' };
    let start = 0, end = meta.size - 1, status = 200;
    const range = request.headers.get('Range');
    if (range) {
      const m = /bytes=(\d*)-(\d*)/.exec(range);
      if (m) {
        if (m[1]) start = Number(m[1]);
        if (m[2]) end = Math.min(Number(m[2]), meta.size - 1);
        if (!m[1] && m[2]) { start = Math.max(0, meta.size - Number(m[2])); end = meta.size - 1; }
        if (start > end || start >= meta.size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${meta.size}` } });
        status = 206;
        headers['Content-Range'] = `bytes ${start}-${end}/${meta.size}`;
      }
    }
    const first = Math.floor(start / MEDIA_CHUNK), last = Math.floor(end / MEDIA_CHUNK);
    const keys = [];
    for (let i = first; i <= last; i++) keys.push(`m:${id}:${i}`);
    const got = await this.ctx.storage.get(keys);
    const out = new Uint8Array(end - start + 1);
    let off = 0;
    for (let i = first; i <= last; i++) {
      const chunk = got.get(`m:${id}:${i}`);
      if (!chunk) return new Response('Bestand beschadigd', { status: 500 });
      const cs = i * MEDIA_CHUNK;
      const from = Math.max(start, cs) - cs;
      const to = Math.min(end + 1, cs + chunk.length) - cs;
      out.set(chunk.subarray(from, to), off);
      off += to - from;
    }
    headers['Content-Length'] = String(out.length);
    return new Response(out, { status, headers });
  }

  // ---------- WebSocket ----------
  async webSocketMessage(ws, raw) {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    const att = ws.deserializeAttachment() || {};
    try {
      if (msg.t === 'ping') { ws.send(JSON.stringify({ t: 'pong', now: Date.now() })); return; }
      if (att.role === 'team') await this.onTeam(ws, att, msg);
      else if (att.role === 'admin') await this.onAdmin(ws, msg);
      else if (att.role === 'judge') await this.onJudge(ws, att, msg);
      else if (att.role === 'editor') await this.onEditor(ws, att, msg);
      else if (att.role === 'screen' && msg.t === 'audioStatus') {
        // het grote scherm meldt of het geluid kan afspelen (alleen in het geheugen, niet opgeslagen)
        ws.serializeAttachment({ ...att, audio: { blocked: !!msg.blocked, bg: String(msg.bg || '').slice(0, 20), source: String(msg.source || '').slice(0, 20), url: String(msg.url || '').slice(0, 300), at: Date.now() } });
        this.broadcast();
      }
    } catch (e) {
      ws.send(JSON.stringify({ t: 'error', message: e.message || String(e) }));
    }
  }

  async webSocketClose(ws) {
    try { ws.close(); } catch {}
    const att = ws.deserializeAttachment() || {};
    if (att.teamId || att.role === 'judge' || att.role === 'editor') this.broadcast(ws);
  }
  async webSocketError(ws) { await this.webSocketClose(ws); }

  // ---------- teams ----------
  async onTeam(ws, att, msg) {
    if (msg.t === 'join') {
      const name = String(msg.name || '').trim().replace(/\s+/g, ' ').slice(0, 30);
      if (!name) throw new Error('Vul een teamnaam in');
      if (Object.values(this.teams).some(t => t.name.toLowerCase() === name.toLowerCase()))
        throw new Error('Die teamnaam is al bezet, kies een andere');
      const team = { id: uid(), name, token: uid() + uid(), joinedAt: Date.now(), bonus: 0 };
      this.teams[team.id] = team;
      ws.serializeAttachment({ ...att, teamId: team.id });
      await this.save('teams');
      ws.send(JSON.stringify({ t: 'joined', token: team.token, teamId: team.id }));
      this.broadcast();
      return;
    }
    if (!att.teamId || !this.teams[att.teamId]) throw new Error('Team niet gevonden, meld je opnieuw aan');
    if (msg.t === 'rename') {
      const name = String(msg.name || '').trim().slice(0, 30);
      if (!name) return;
      if (Object.values(this.teams).some(t => t.id !== att.teamId && t.name.toLowerCase() === name.toLowerCase()))
        throw new Error('Die teamnaam is al bezet');
      this.teams[att.teamId].name = name;
      await this.save('teams');
      this.broadcast();
      return;
    }
    if (msg.t === 'answer') {
      const q = this.openQuestion();
      if (!q || q.id !== msg.qid) throw new Error('Deze vraag is gesloten');
      let value = msg.value;
      if (q.type === 'mc' || q.type === 'older') {
        value = Number(value);
        const n = q.type === 'older' ? 2 : q.options.length;
        if (!(value >= 0 && value < n)) throw new Error('Ongeldig antwoord');
      } else if (q.type === 'estimate') {
        value = Number(String(value).replace(',', '.'));
        if (!Number.isFinite(value)) throw new Error('Vul een getal in');
      } else if (q.type === 'duo') {
        value = (Array.isArray(value) ? value : [value, '']).slice(0, 2).map(v => String(v ?? '').trim().slice(0, 120));
        while (value.length < 2) value.push('');
        if (!value[0] && !value[1]) throw new Error('Vul minstens één antwoord in');
      } else {
        value = String(value ?? '').trim().slice(0, 120);
        if (!value) throw new Error('Vul een antwoord in');
      }
      const bucket = (this.answers[q.id] ||= {});
      const prev = bucket[att.teamId];
      const same = prev && JSON.stringify(prev.value) === JSON.stringify(value);
      bucket[att.teamId] = same ? prev : { value, at: Date.now(), judged: q.type === 'duo' ? [null, null] : null };
      await this.save('answers');
      this.broadcast();
    }
  }

  // ---------- beoordelen (beheer én jury) ----------
  async setJudgement(msg, by) {
    const q = this.question(msg.qid);
    const a = this.answers[msg.qid]?.[msg.teamId];
    if (!q || !a) throw new Error('Antwoord niet gevonden');
    const v = msg.value === null ? null : !!msg.value;
    if (q.type === 'duo') {
      const part = msg.part === 1 ? 1 : 0;
      if (!Array.isArray(a.judged)) a.judged = [null, null];
      a.judged[part] = v;
      a.by = Array.isArray(a.by) ? a.by : [null, null];
      a.by[part] = v === null ? null : by;
    } else {
      a.judged = v;
      a.by = v === null ? null : by;
    }
    await this.save('answers');
  }

  async onJudge(ws, att, msg) {
    if (msg.t !== 'judge') return; // jury mag verder niets
    await this.setJudgement(msg, att.name || 'Jury');
    this.broadcast();
  }

  // ---------- vragen bewerken (beheer én redactie) ----------
  async onEditor(ws, att, msg) {
    if (msg.t !== 'edit') return; // redactie mag alleen vragen bewerken
    await this.applyEdit(ws, msg, att.name || 'Redactie');
  }

  async applyEdit(ws, msg, by) {
    const rounds = this.quiz.rounds;
    const round = msg.roundId ? rounds.find(r => r.id === msg.roundId) : null;
    const move = (arr, i, dir) => { const j = i + dir; if (i < 0 || j < 0 || j >= arr.length) return; [arr[i], arr[j]] = [arr[j], arr[i]]; };
    switch (msg.op) {
      case 'q.upsert': {
        if (!round) throw new Error('Ronde niet gevonden (is die net verwijderd?)');
        const q = sanitizeQuestion(msg.question || {}, new Set());
        q.updatedBy = by; q.updatedAt = Date.now();
        // vraag kan van ronde wisselen: eerst overal weghalen
        let idx = -1;
        for (const r of rounds) {
          const i = r.questions.findIndex(x => x.id === q.id);
          if (i >= 0) { if (r === round) idx = i; else r.questions.splice(i, 1); }
        }
        if (idx >= 0) round.questions[idx] = q; else round.questions.push(q);
        break;
      }
      case 'q.delete':
        if (round) round.questions = round.questions.filter(x => x.id !== msg.qid);
        break;
      case 'q.move':
        if (round) move(round.questions, round.questions.findIndex(x => x.id === msg.qid), msg.dir > 0 ? 1 : -1);
        break;
      case 'r.upsert': {
        const meta = msg.round || {};
        let r = rounds.find(x => x.id === meta.id);
        if (!r) { r = { id: meta.id || uid(), questions: [] }; rounds.push(r); }
        r.title = String(meta.title || 'Nieuwe ronde').slice(0, 120);
        r.description = String(meta.description || '').slice(0, 400);
        r.review = meta.review !== false;
        r.updatedBy = by; r.updatedAt = Date.now();
        break;
      }
      case 'r.delete':
        this.quiz.rounds = rounds.filter(r => r.id !== msg.roundId);
        break;
      case 'r.move':
        move(rounds, rounds.findIndex(r => r.id === msg.roundId), msg.dir > 0 ? 1 : -1);
        break;
      case 'r.fromDemo': {
        // een startronde toevoegen, of een bestaande ronde aanvullen met nieuwe vragen uit de basisset.
        // Bestaande vragen (en wat daar al is ingevuld) blijven altijd staan.
        const d = DEMO_QUIZ.rounds.find(r => r.id === msg.roundId);
        if (!d) throw new Error('Startronde niet gevonden');
        mergeDemoRound(rounds, d);
        break;
      }
      default: return;
    }
    this.quiz = sanitizeQuiz(this.quiz);
    await this.quizChanged(by);
    ws.send(JSON.stringify({ t: 'toast', message: 'Opgeslagen' }));
  }

  // stappen opnieuw opbouwen en de huidige stap vasthouden
  rebuildSteps() {
    const cur = stepKey(this.steps?.[this.game.step]);
    this.steps = buildSteps(this.quiz);
    const idx = this.steps.findIndex(s => stepKey(s) === cur);
    this.game.step = idx >= 0 ? idx : Math.max(0, Math.min(this.game.step, this.steps.length - 1));
  }
  // na elke wijziging aan de vragen: stappen opnieuw opbouwen, huidige stap vasthouden
  async quizChanged(by) {
    this.rebuildSteps();
    await this.save('quiz', 'game');
    const msg = JSON.stringify({ t: 'quiz', quiz: this.quiz, by, demo: demoRounds() });
    for (const ws of [...this.ctx.getWebSockets('admin'), ...this.ctx.getWebSockets('editor')]) { try { ws.send(msg); } catch {} }
    this.broadcast();
  }

  // ---------- beheer ----------
  async onAdmin(ws, msg) {
    const g = this.game;
    switch (msg.t) {
      case 'edit': await this.applyEdit(ws, msg, 'Quizmaster'); return;
      case 'testSync': {
        // alleen in de testkamer: vragen en instellingen overnemen uit de echte quiz en opnieuw beginnen
        const me = ws.deserializeAttachment() || {};
        if (!me.tester) throw new Error('Dit kan alleen in de testmodus');
        const pin = me.pin || '';
        const main = this.env.QUIZ.get(this.env.QUIZ.idFromName('main'));
        const r = await main.fetch(new Request(`https://quiz/api/quiz?pin=${encodeURIComponent(pin)}`));
        if (!r.ok) throw new Error('Kon de vragen niet ophalen');
        const data = await r.json();
        this.quiz = sanitizeQuiz(data.quiz || data);
        const pub = await main.fetch(new Request('https://quiz/api/public')).then(r => r.json()).catch(() => ({}));
        this.game = { ...this.freshGame(), title: pub.title ?? g.title, subtitle: pub.subtitle ?? g.subtitle, snow: pub.snow ?? g.snow, theme: pub.theme || g.theme, logo: pub.logo ?? g.logo, bgm: pub.bgm || g.bgm, scene: 'join' };
        this.steps = buildSteps(this.quiz);
        this.answers = {};
        if (msg.teams !== false) {
          this.teams = {};
          for (const sock of this.ctx.getWebSockets('team')) {
            const att = sock.deserializeAttachment() || {};
            sock.serializeAttachment({ ...att, teamId: null });
            sock.send(JSON.stringify({ t: 'removed' }));
          }
        }
        await this.ctx.storage.deleteAlarm();
        await this.save('quiz', 'answers', 'teams', 'game');
        await this.quizChanged('Testmodus');
        ws.send(JSON.stringify({ t: 'toast', message: 'Testmodus klaar: vragen opgehaald' }));
        this.broadcast();
        return;
      }
      case 'bgm': {
        // achtergrondmuziek: loopt op het grote scherm en zwijgt even zodra een vraag eigen muziek afspeelt
        const m = (g.bgm = normBgm(g.bgm));
        if (msg.action === 'toggle') m.on = !m.on;
        else if (msg.action === 'on' || msg.action === 'off') m.on = msg.action === 'on';
        else if (msg.action === 'next') m.skip = (m.skip || 0) + 1;
        else if (msg.action === 'volume') m.volume = Math.max(0.01, Math.min(1, Number(msg.value) || 0.35));
        else if (msg.action === 'source' && ['radio', 'youtube', 'files'].includes(msg.value)) m.source = msg.value;
        else if (msg.action === 'radio') { const u = httpUrl(msg.value); if (!u) throw new Error('Geen geldige stream-link (moet met https:// beginnen)'); m.radio = u; m.source = 'radio'; }
        else if (msg.action === 'youtube') { const u = httpUrl(msg.value); if (!u || !/youtu\.?be/.test(u)) throw new Error('Geen geldige YouTube-link'); m.youtube = u; m.source = 'youtube'; }
        else if (msg.action === 'add') {
          for (const t of (Array.isArray(msg.tracks) ? msg.tracks : []).slice(0, 50)) {
            const url = mediaUrl(t.url);
            if (url && m.tracks.length < 100) m.tracks.push({ id: uid(), url, name: String(t.name || 'Nummer').slice(0, 120) });
          }
        } else if (msg.action === 'remove') m.tracks = m.tracks.filter(t => t.id !== msg.id);
        else if (msg.action === 'move') {
          const i = m.tracks.findIndex(t => t.id === msg.id), j = i + (msg.dir < 0 ? -1 : 1);
          if (i >= 0 && j >= 0 && j < m.tracks.length) [m.tracks[i], m.tracks[j]] = [m.tracks[j], m.tracks[i]];
        }
        break;
      }
      case 'spotlight': {
        // één teamantwoord groot op het scherm (nog een keer klikken = weg)
        const cur = g.spotlight;
        g.spotlight = !msg.teamId || (cur && cur.qid === msg.qid && cur.teamId === msg.teamId) ? null : { qid: msg.qid, teamId: msg.teamId };
        break;
      }
      case 'scene':
        if (!['fire', 'join', 'quiz'].includes(msg.scene)) return;
        g.scene = msg.scene;
        if (g.scene === 'quiz') this.enterStep(g.step);
        else this.stopAudio();
        break;
      case 'goto': {
        const to = Math.max(0, Math.min(this.steps.length - 1, Number(msg.step)));
        this.leaveStep(g.step, to);
        g.step = to;
        g.scene = 'quiz';
        this.enterStep(to);
        break;
      }
      case 'next': {
        // In een reviewstap eerst de teamantwoorden, dan het juiste antwoord tonen, dan pas door
        const s = this.steps[g.step];
        if (g.scene !== 'quiz') { g.scene = 'quiz'; this.enterStep(g.step); break; }
        if (s?.type === 'review' && !msg.skip) {
          if (!g.showAnswers[s.qid] && !g.revealed[s.qid]) { g.showAnswers[s.qid] = true; break; }
          if (!g.revealed[s.qid]) { g.revealed[s.qid] = true; break; }
        }
        const to = Math.min(this.steps.length - 1, g.step + 1);
        this.leaveStep(g.step, to);
        g.step = to;
        this.enterStep(to);
        break;
      }
      case 'prev': {
        const to = Math.max(0, g.step - 1);
        this.leaveStep(g.step, to);
        g.step = to;
        g.scene = 'quiz';
        this.enterStep(to);
        break;
      }
      case 'reveal': g.revealed[msg.qid] = !!msg.on; if (msg.on) g.showAnswers[msg.qid] = true; break;
      case 'showAnswers': g.showAnswers[msg.qid] = !!msg.on; break;
      case 'close': g.closed[msg.qid] = true; if (g.timer?.qid === msg.qid) g.timer.running = false, g.timer.left = 0; break;
      case 'reopen':
        delete g.closed[msg.qid];
        break;
      case 'timer': this.timerCmd(msg); break;
      case 'audio': {
        const s = this.steps[g.step];
        const q = s?.qid ? this.question(s.qid) : null;
        if (!q?.audio && !q?.youtube) return;
        const prev = g.audio?.qid === q.id ? g.audio : null;
        const seq = (g.audio?.seq || 0) + 1;
        if (msg.action === 'play') g.audio = { qid: q.id, state: 'playing', restart: !prev || prev.state === 'stopped', seq };
        else if (msg.action === 'restart') g.audio = { qid: q.id, state: 'playing', restart: true, seq };
        else if (msg.action === 'pause') g.audio = { qid: q.id, state: 'paused', restart: false, seq };
        else if (msg.action === 'stop') g.audio = { qid: q.id, state: 'stopped', restart: false, seq };
        break;
      }
      case 'groups': {
        // markt wel/niet achter de vraag tonen ("Welke mannelijke collega zoeken we? (Finance)")
        const name = String(msg.group || '').slice(0, 40);
        const set = new Set(this.quiz.hideGroupLabels || []);
        if (msg.on) set.delete(name); else set.add(name);
        this.quiz.hideGroupLabels = [...set];
        this.quiz = sanitizeQuiz(this.quiz);
        await this.quizChanged('Quizmaster');
        break;
      }
      case 'qvolume': {
        const v = Number(msg.value);
        if (Number.isFinite(v)) g.qVolume = Math.round(Math.min(1, Math.max(0.05, v)) * 100) / 100;
        break;
      }
      case 'judge':
        await this.setJudgement(msg, 'Quizmaster');
        break;
      case 'bonus': {
        const t = this.teams[msg.teamId];
        if (!t) return;
        t.bonus = (t.bonus || 0) + Number(msg.delta || 0);
        await this.save('teams');
        break;
      }
      case 'renameTeam': {
        const t = this.teams[msg.teamId];
        const name = String(msg.name || '').trim().slice(0, 30);
        if (t && name) { t.name = name; await this.save('teams'); }
        break;
      }
      case 'removeTeam':
        delete this.teams[msg.teamId];
        for (const qid in this.answers) delete this.answers[qid][msg.teamId];
        for (const sock of this.ctx.getWebSockets('team')) {
          const att = sock.deserializeAttachment() || {};
          if (att.teamId === msg.teamId) { sock.serializeAttachment({ ...att, teamId: null }); sock.send(JSON.stringify({ t: 'removed' })); }
        }
        await this.save('teams', 'answers');
        break;
      case 'settings':
        for (const k of ['fireVideo', 'title', 'subtitle']) if (typeof msg[k] === 'string') g[k] = msg[k].slice(0, 300);
        for (const [k, role] of [['juryPin', 'judge'], ['editorPin', 'editor']]) {
          if (typeof msg[k] !== 'string') continue;
          const newPin = msg[k].trim().slice(0, 40);
          if (newPin === g[k]) continue;
          g[k] = newPin;
          for (const sock of this.ctx.getWebSockets(role)) { try { sock.send(JSON.stringify({ t: 'logout' })); sock.close(4001, 'pincode gewijzigd'); } catch {} }
        }
        if (typeof msg.snow === 'boolean') g.snow = msg.snow;
        if (typeof msg.theme === 'string') {
          if (THEMES.includes(msg.theme)) g.theme = msg.theme;
          else ws.send(JSON.stringify({ t: 'toast', message: `Onbekend thema "${msg.theme.slice(0, 30)}". Ververs de pagina (de app is net bijgewerkt).` }));
        }
        if (typeof msg.logo === 'string') g.logo = mediaUrl(msg.logo);
        break;
      case 'saveQuiz': {
        this.quiz = sanitizeQuiz(msg.quiz);
        await this.quizChanged('Quizmaster');
        ws.send(JSON.stringify({ t: 'toast', message: 'Vragen opgeslagen' }));
        return;
      }
      case 'loadDemo':
        this.quiz = sanitizeQuiz(structuredClone(DEMO_QUIZ));
        await this.quizChanged('Quizmaster');
        return;
      case 'resetGame': {
        // antwoorden en voortgang wissen, teams en vragen blijven
        const keep = { qVolume: g.qVolume, fireVideo: g.fireVideo, logo: g.logo, snow: g.snow, title: g.title, subtitle: g.subtitle, juryPin: g.juryPin, editorPin: g.editorPin, theme: g.theme, bgm: g.bgm };
        this.game = { ...this.freshGame(), ...keep };
        this.steps = buildSteps(this.quiz);
        this.answers = {};
        for (const t of Object.values(this.teams)) t.bonus = 0;
        if (msg.teams) {
          this.teams = {};
          for (const sock of this.ctx.getWebSockets('team')) {
            const att = sock.deserializeAttachment() || {};
            sock.serializeAttachment({ ...att, teamId: null });
            sock.send(JSON.stringify({ t: 'removed' }));
          }
        }
        await this.ctx.storage.deleteAlarm();
        await this.save('answers', 'teams', 'game');
        this.broadcast();
        return;
      }
      default: return;
    }
    await this.save('game');
    this.broadcast();
  }

  // ---------- stappen, timer & audio ----------
  question(qid) {
    for (const r of this.quiz.rounds) for (const q of r.questions) if (q.id === qid) return q;
    return null;
  }
  openQuestion() {
    const g = this.game;
    if (g.scene !== 'quiz') return null;
    const s = this.steps[g.step];
    if (s?.type !== 'question' || g.closed[s.qid]) return null;
    return this.question(s.qid);
  }
  stopAudio() {
    const g = this.game;
    if (g.audio && g.audio.state !== 'stopped') g.audio = { ...g.audio, state: 'stopped', restart: false, seq: g.audio.seq + 1 };
  }
  enterStep(i) {
    const s = this.steps[i];
    const g = this.game;
    if (s?.type === 'question' && !g.closed[s.qid]) {
      const q = this.question(s.qid);
      (g.openedAt ||= {})[s.qid] ||= Date.now(); // starttijd voor de snelheid (beslist bij gelijke stand)
      if (q?.time > 0 && g.timer?.qid !== s.qid) {
        g.timer = { qid: s.qid, duration: q.time, endsAt: Date.now() + q.time * 1000, left: q.time * 1000, running: true };
        this.ctx.storage.setAlarm(g.timer.endsAt);
      } else if (!(q?.time > 0)) {
        g.timer = null;
      }
      // vraag met muziek: fragment start automatisch op het grote scherm
      if ((q?.audio || q?.youtube) && g.audio?.qid !== q.id) g.audio = { qid: q.id, state: 'playing', restart: true, seq: (g.audio?.seq || 0) + 1 };
    }
  }
  leaveStep(from, to) {
    const s = this.steps[from];
    if (from !== to) this.game.spotlight = null;
    if (from !== to) this.stopAudio();
    if (from !== to && s?.type === 'question') {
      this.game.closed[s.qid] = true;
      if (this.game.timer?.qid === s.qid) { this.game.timer.running = false; this.game.timer.left = 0; }
    }
  }
  timerCmd(msg) {
    const g = this.game;
    const s = this.steps[g.step];
    if (s?.type !== 'question') return;
    const now = Date.now();
    let t = g.timer?.qid === s.qid ? g.timer : null;
    if (msg.action === 'start') {
      const secs = Number(msg.seconds) || this.question(s.qid)?.time || 30;
      delete g.closed[s.qid];
      t = g.timer = { qid: s.qid, duration: secs, endsAt: now + secs * 1000, left: secs * 1000, running: true };
    } else if (!t) return;
    else if (msg.action === 'pause' && t.running) { t.left = Math.max(0, t.endsAt - now); t.running = false; }
    else if (msg.action === 'resume' && !t.running && t.left > 0) { t.endsAt = now + t.left; t.running = true; delete g.closed[s.qid]; }
    else if (msg.action === 'add') {
      const add = (Number(msg.seconds) || 15) * 1000;
      delete g.closed[s.qid];
      if (t.running) t.endsAt = Math.max(t.endsAt, now) + add;
      else { t.left = t.left + add; t.endsAt = now + t.left; t.running = true; }
      t.duration += add / 1000;
    } else if (msg.action === 'stop') { g.timer = null; }
    if (g.timer?.running) this.ctx.storage.setAlarm(g.timer.endsAt);
    else this.ctx.storage.deleteAlarm();
  }
  async alarm() {
    const t = this.game.timer;
    if (!t || !t.running) return;
    if (Date.now() < t.endsAt - 50) { await this.ctx.storage.setAlarm(t.endsAt); return; }
    t.running = false; t.left = 0;
    this.game.closed[t.qid] = true;
    await this.save('game');
    this.broadcast();
  }

  // ---------- scores ----------
  // per antwoord: array van goed/fout per deel (1 deel, of 2 bij een 'duo'-vraag)
  partsCorrect(q, a, bucket) {
    if (!a) return [false];
    if (q.type === 'duo') {
      const auto = judgeDuo(a.value, q);
      const j = Array.isArray(a.judged) ? a.judged : [null, null];
      return [0, 1].map(i => (j[i] !== null && j[i] !== undefined) ? j[i] : (!!a.value?.[i] && auto[i].auto));
    }
    if (a.judged !== null && a.judged !== undefined) return [a.judged];
    if (q.type === 'mc') return [a.value === q.correct];
    if (q.type === 'older') return [a.value === olderIndex(q)];
    if (q.type === 'open') return [judgeOpen(a.value, q.answers).auto];
    if (q.type === 'estimate') {
      const target = Number(q.number);
      if (!Number.isFinite(target)) return [false];
      const diffs = Object.values(bucket).map(x => Math.abs(Number(x.value) - target));
      return [Math.abs(a.value - target) === Math.min(...diffs)];
    }
    return [false];
  }
  // punten per ronde, plus antwoordtijd per ronde (ms). Bij gelijke punten wint het team dat in totaal
  // het snelst antwoordde; een vraag zonder antwoord telt als de volle tijd, zodat overslaan nooit sneller is.
  scores() {
    const res = {};
    const opened = this.game.openedAt || {};
    for (const t of Object.values(this.teams)) res[t.id] = { total: t.bonus || 0, rounds: [], times: [], time: 0 };
    // per gespeelde ronde tellen (rondes zonder speelbare vragen worden overgeslagen, net als op het scherm)
    const played = this.quiz.rounds.filter(r => r.questions.some(isPlayable));
    played.forEach((r, ri) => {
      for (const q of r.questions) {
        if (!isPlayable(q)) continue;
        const bucket = this.answers[q.id] || {};
        const ats = Object.values(bucket).map(a => a.at).filter(Boolean);
        const start = opened[q.id] || (ats.length ? Math.min(...ats) : null);
        for (const [tid, a] of Object.entries(bucket)) {
          if (!res[tid]) continue;
          const pts = this.partsCorrect(q, a, bucket).filter(Boolean).length * (q.points ?? 1);
          res[tid].rounds[ri] = (res[tid].rounds[ri] || 0) + pts;
          res[tid].total += pts;
        }
        if (start === null) continue; // vraag nog niet geweest
        const full = (q.time > 0 ? q.time : 60) * 1000;
        for (const [tid, sc] of Object.entries(res)) {
          const a = bucket[tid];
          const ms = a?.at ? Math.min(full, Math.max(0, a.at - start)) : full;
          sc.times[ri] = (sc.times[ri] || 0) + ms;
          sc.time += ms;
        }
      }
    });
    return res;
  }

  // antwoorden van alle teams op één vraag, met beoordeling
  answerList(q, teamList) {
    const bucket = this.answers[q.id] || {};
    return teamList.map(t => {
      const a = bucket[t.id];
      if (!a) return { teamId: t.id, name: t.name, value: null, correct: false };
      const parts = this.partsCorrect(q, a, bucket);
      const base = { teamId: t.id, name: t.name, value: a.value, at: a.at, judged: a.judged, by: a.by || null };
      if (q.type === 'duo') {
        const auto = judgeDuo(a.value, q);
        return { ...base, parts, correct: parts.every(Boolean), near: auto.map(x => x.near), auto: auto.map(x => x.auto) };
      }
      const extra = q.type === 'open' ? judgeOpen(a.value, q.answers) : null;
      return { ...base, parts, correct: parts[0], near: extra?.near || false, auto: extra ? extra.auto : null };
    });
  }

  // ---------- views per rol ----------
  connected(role, exclude) {
    const out = [];
    for (const ws of this.ctx.getWebSockets(role)) {
      if (ws === exclude || this.gone?.has(ws)) continue;
      out.push(ws.deserializeAttachment() || {});
    }
    return out;
  }

  publicQuestion(q) {
    const base = {
      id: q.id, type: q.type, text: q.text, image: q.image || '', audio: q.audio || '', youtube: q.youtube || '',
      audioStart: q.audioStart || 0, audioEnd: q.audioEnd || 0, rebus: q.rebus || '', points: q.points ?? 1, unit: q.unit || '',
      options: q.type === 'mc' ? q.options : q.type === 'older' ? olderOptions(q) : [],
      labels: q.type === 'duo' ? duoLabels(q) : [],
    };
    if (q.type === 'older') {
      base.song = { title: q.song.title, artist: q.song.artist || '', year: q.showYear ? String(q.song.date).slice(0, 4) : '' };
      base.vs = q.vs === 'song' ? 'song' : 'person';
      if (base.vs === 'song') base.song2 = { title: q.song2.title, artist: q.song2.artist || '', year: q.showYear ? String(q.song2.date).slice(0, 4) : '' };
      else base.person = { name: q.person.name, photo: q.person.photo || '' };
    }
    return base;
  }

  // memo: gedeelde berekeningen binnen één broadcast (scores, teamlijst, antwoordenlijst), zodat 40+ telefoons geen 40x rekenwerk kosten
  view(role, teamId, exclude, memo = {}) {
    const g = this.game;
    const steps = this.steps;
    const step = steps[g.step] || { type: 'final' };
    const q = step.qid ? this.question(step.qid) : null;
    const round = step.ri !== undefined ? this.quiz.rounds[step.ri] : null;
    const scores = memo.scores ||= this.scores();
    const online = memo.online ||= new Set(this.connected('team', exclude).map(a => a.teamId).filter(Boolean));
    const teamList = memo.teamList ||= Object.values(this.teams)
      .sort((a, b) => a.joinedAt - b.joinedAt)
      .map(t => ({ id: t.id, name: t.name, online: online.has(t.id), total: scores[t.id]?.total || 0, rounds: scores[t.id]?.rounds || [], times: scores[t.id]?.times || [], time: scores[t.id]?.time || 0, bonus: t.bonus || 0 }));
    const bucket = q ? (this.answers[q.id] || {}) : {};
    const answeredIds = Object.keys(bucket).filter(id => this.teams[id]);
    const isOpen = !!this.openQuestion();
    const playedRounds = this.quiz.rounds.filter(r => r.questions.some(isPlayable));
    const roundNo = round ? playedRounds.indexOf(round) : -1;

    const base = {
      t: 'state', now: Date.now(), role,
      scene: g.scene, title: g.title, subtitle: g.subtitle, fireVideo: g.fireVideo, snow: g.snow, theme: g.theme || 'klassiek', logo: g.logo || '',
      step: g.step, stepCount: steps.length, stepType: step.type,
      roundIndex: roundNo >= 0 ? roundNo : null, roundCount: playedRounds.length,
      round: round ? { title: round.title, description: round.description || '', count: round.questions.filter(isPlayable).length } : null,
      qIndex: step.qn ? step.qn - 1 : null,
      timer: g.timer && q && g.timer.qid === q.id ? g.timer : null,
      open: isOpen,
      ...(step.type === 'rules' ? { rules: RULES } : {}),
    };
    const publicQ = q ? this.publicQuestion(q) : null;

    if (role === 'team') {
      const me = teamId ? this.teams[teamId] : null;
      const ranked = memo.ranked ||= [...teamList].sort((a, b) => b.total - a.total || a.time - b.time).map(t => t.id);
      const rank = me ? ranked.indexOf(me.id) + 1 : null;
      return {
        ...base,
        me: me ? { id: me.id, name: me.name, total: scores[me.id]?.total || 0, rank } : null,
        question: isOpen && publicQ ? {
          id: publicQ.id, type: publicQ.type, optionCount: q.type === 'older' ? 2 : publicQ.options.length, unit: publicQ.unit,
          labels: q.type === 'older' ? olderOptions(q) : publicQ.labels, audio: !!(publicQ.audio || publicQ.youtube),
        } : null,
        myAnswer: me && q && bucket[me.id] ? bucket[me.id].value : null,
        teamCount: teamList.length,
      };
    }

    if (role === 'judge') {
      // jury: alle vragen van de huidige ronde, met antwoorden en beoordeling. Geen bediening.
      const r = round || playedRounds[0];
      const qs = (r?.questions || []).filter(isPlayable).map((qq, i) => ({
        id: qq.id, index: i, type: qq.type, text: qq.type === 'older' ? `Wie is ouder: ${qq.song.title} of ${rival(qq).name}?` : qq.text, points: qq.points ?? 1,
        options: qq.type === 'mc' ? qq.options : qq.type === 'older' ? olderOptions(qq) : [], labels: qq.type === 'duo' ? duoLabels(qq) : [],
        solution: solution(qq),
        answers: this.answerList(qq, teamList),
      }));
      return { ...base, currentQid: q?.id || null, questions: qs, teamCount: teamList.length, judges: this.connected('judge', exclude).map(a => a.name) };
    }

    if (role === 'editor') {
      return { ...base, editors: this.connected('editor', exclude).map(a => a.name), teamCount: teamList.length };
    }

    const reveal = step.type === 'review' && g.revealed[step.qid];
    const showAnswers = step.type === 'review' && (g.showAnswers[step.qid] || reveal);
    const list = q ? (memo.list ||= this.answerList(q, teamList)) : null;
    // uitgelicht antwoord
    const sp = g.spotlight && q && g.spotlight.qid === q.id && bucket[g.spotlight.teamId] && this.teams[g.spotlight.teamId] ? g.spotlight : null;
    const spEntry = sp ? list.find(a => a.teamId === sp.teamId) : null;
    const spotlight = spEntry ? { qid: q.id, teamId: sp.teamId, name: spEntry.name, text: answerText(q, spEntry.value), correct: reveal ? !!spEntry.correct : null, parts: reveal ? spEntry.parts : null } : null;

    const screen = {
      ...base,
      teams: teamList.map(t => ({ id: t.id, name: t.name, online: t.online, total: t.total, rounds: t.rounds, times: t.times, time: t.time })),
      question: publicQ,
      answered: answeredIds,
      reveal: !!reveal,
      showAnswers: !!showAnswers,
      solution: reveal && q ? solution(q) : null,
      answers: list && showAnswers ? list.map(a => ({ teamId: a.teamId, name: a.name, value: a.value, correct: reveal ? a.correct : null, parts: reveal ? a.parts : null })) : null,
      audio: g.audio && q && g.audio.qid === q.id ? g.audio : null,
      spotlight,
      bgm: normBgm(g.bgm),
      qVolume: g.qVolume ?? 1,
      groups: quizGroups(this.quiz),
    };
    if (role === 'screen') return screen;

    // admin krijgt alles
    return {
      ...screen,
      // geluidsstatus van de grote-schermvensters (een voorbeeld in het beheer telt niet mee)
      screens: this.connected('screen', exclude).map(a => a.audio).filter(Boolean),
      juryPin: this.juryPin,
      editorPin: this.editorPin,
      judges: this.connected('judge', exclude).map(a => a.name),
      editors: this.connected('editor', exclude).map(a => a.name),
      // sporen van een eerdere sessie (voor de waarschuwing 'opnieuw beginnen')
      closedCount: Object.keys(g.closed || {}).length,
      answerCount: Object.values(this.answers).reduce((n, b) => n + Object.keys(b || {}).length, 0),
      steps: steps.map(s => ({ ...s, label: this.stepLabel(s) })),
      solution: q ? solution(q) : null,
      answers: list,
      closed: q ? !!g.closed[q.id] : false,
      revealedMap: g.revealed, showAnswersMap: g.showAnswers,
    };
  }

  stepLabel(s) {
    const r = this.quiz.rounds[s.ri];
    const q = s.qid ? this.question(s.qid) : null;
    const qt = q ? (q.type === 'older' ? `${q.song.title} of ${rival(q).name}?` : q.text) : '';
    const rn = this.quiz.rounds.filter(x => x.questions.some(isPlayable)).indexOf(r) + 1;
    switch (s.type) {
      case 'intro': return `Ronde ${rn}: ${r.title}`;
      case 'question': return `Vraag ${s.qn}: ${short(qt)}`;
      case 'review': return `Antwoord ${s.qn}: ${short(qt)}`;
      case 'leaderboard': return `Tussenstand na ronde ${rn}`;
      case 'final': return 'Eindstand';
      case 'rules': return 'Spelregels';
    }
    return s.type;
  }

  // Updates worden kort (40 ms) gebundeld: als 40 teams tegelijk antwoorden gaat er niet 40x een
  // volledige update naar iedereen. Gelijke views (scherm, beheer, jury) worden één keer opgebouwd.
  broadcast(exclude) {
    if (exclude) (this.gone ||= new WeakSet()).add(exclude);
    if (this.bTimer) return;
    this.bTimer = setTimeout(() => { this.bTimer = null; this.flush(); }, 40);
  }
  flush() {
    const gone = this.gone || new WeakSet();
    const socks = this.ctx.getWebSockets().filter(ws => !gone.has(ws));
    const anyGone = socks.length !== this.ctx.getWebSockets().length;
    const exclude = anyGone ? this.ctx.getWebSockets().find(ws => gone.has(ws)) : undefined;
    const memo = {}, cache = new Map();
    for (const ws of socks) {
      const att = ws.deserializeAttachment() || {};
      const key = att.role === 'team' ? 't:' + (att.teamId || '') : att.role;
      let json = cache.get(key);
      if (!json) { json = JSON.stringify(this.view(att.role, att.teamId, exclude, memo)); cache.set(key, json); }
      try { ws.send(json); } catch {}
    }
  }
}

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
// een teamantwoord als leesbare tekst (voor het uitlichten op het scherm)
function answerText(q, v) {
  if (v === null || v === undefined) return '';
  if (q.type === 'mc') return `${LETTERS[v] || '?'}: ${q.options[v] ?? ''}`;
  if (q.type === 'older') return `${LETTERS[v] || '?'}: ${olderOptions(q)[v] ?? ''}`;
  if (q.type === 'estimate') return `${Number(v).toLocaleString('nl-NL')}${q.unit ? ' ' + q.unit : ''}`;
  if (q.type === 'duo') { const l = duoLabels(q); return (Array.isArray(v) ? v : [v]).map((x, i) => x ? `${l[i] || ''}${l[i] ? ': ' : ''}${x}` : '').filter(Boolean).join('  ·  '); }
  return String(v);
}

const demoRounds = () => DEMO_QUIZ.rounds.map(r => ({ id: r.id, title: r.title, count: r.questions.length, qids: r.questions.map(q => q.id) }));

// Voeg een ronde uit de basisset toe, of vul een bestaande aan. Wat er al staat blijft staan.
export function mergeDemoRound(rounds, d) {
  const cur = rounds.find(r => r.id === d.id);
  if (!cur) { rounds.push(structuredClone(d)); return; }
  const have = new Set(rounds.flatMap(r => r.questions.map(q => q.id)));
  const mine = new Map(cur.questions.map(q => [q.id, q]));
  const ordered = d.questions.filter(q => mine.has(q.id) || !have.has(q.id)).map(q => mine.get(q.id) || structuredClone(q));
  const extra = cur.questions.filter(q => !d.questions.some(x => x.id === q.id));
  cur.questions = [...ordered, ...extra];
}

function short(s, n = 48) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
function duoLabels(q) { return [q.label1 || 'Antwoord 1', q.label2 || 'Antwoord 2']; }

const MONTHS = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];
export function fmtDate(iso) {
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(String(iso || ''));
  if (!m) return String(iso || '');
  if (m[3]) return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
  if (m[2]) return `${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
  return m[1];
}

function solution(q) {
  let label = '';
  if (q.type === 'mc') label = q.options?.[q.correct] ?? '';
  else if (q.type === 'estimate') label = `${q.number == null ? '' : Number(q.number).toLocaleString('nl-NL')}${q.unit ? ' ' + q.unit : ''}`;
  else if (q.type === 'duo') label = [(q.answers || [])[0], (q.answers2 || [])[0]].filter(Boolean).join(' + ');
  else if (q.type === 'older') label = olderOptions(q)[olderIndex(q)];
  else label = (q.answers || [])[0] || '';
  const out = {
    correct: q.type === 'older' ? olderIndex(q) : (q.correct ?? null), answers: q.answers || [], answers2: q.answers2 || [],
    number: q.number ?? null, note: q.note || '', label,
    parts: q.type === 'duo' ? [(q.answers || [])[0] || '', (q.answers2 || [])[0] || ''] : null,
  };
  if (q.type === 'older') {
    const b = rival(q);
    out.older = {
      vs: b.kind, songDate: dateKey(q.song.date), birthdate: dateKey(b.date),
      exact: /^\d{4}-\d{2}-\d{2}$/.test(q.song.date) && /^\d{4}-\d{2}-\d{2}$/.test(b.date),
      songDateText: fmtDate(q.song.date), birthdateText: fmtDate(b.date),
      index: olderIndex(q),
    };
  }
  return out;
}

const str = (v, n) => String(v ?? '').slice(0, n);
const isoDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : '';
// voor nummers mag ook alleen jaar of jaar-maand
const songDate = (v) => /^\d{4}(-\d{2}(-\d{2})?)?$/.test(String(v || '').trim()) ? String(v).trim() : '';
function ytId(u) {
  const s = String(u || '').trim();
  const m = s.match(/(?:youtu\.be\/|v=|embed\/|shorts\/|live\/)([\w-]{11})/) || s.match(/^([\w-]{11})$/);
  return m ? m[1] : '';
}
function mediaUrl(u) {
  const s = String(u || '').trim().slice(0, 1000);
  return /^(\/api\/media\/[\w]+|\/[\w./-]+|https?:\/\/\S+)$/.test(s) ? s : '';
}

export function sanitizeQuestion(q, seen) {
  let id = String(q.id || uid()).replace(/[^\w-]/g, '').slice(0, 40) || uid();
  if (seen.has(id)) id = uid();
  seen.add(id);
  const type = TYPES.includes(q.type) ? q.type : 'open';
  const list = (arr) => (arr || []).map(a => String(a).trim().slice(0, 120)).filter(Boolean).slice(0, 20);
  const out = {
    id, type,
    text: str(q.text, 600),
    image: mediaUrl(q.image),
    audio: mediaUrl(q.audio),
    youtube: ytId(q.youtube),
    audioStart: Math.max(0, Math.min(3600, Number(q.audioStart) || 0)),
    audioEnd: Math.max(0, Math.min(3600, Number(q.audioEnd) || 0)),
    rebus: str(q.rebus, 160),
    note: str(q.note, 400),
    points: Math.max(0, Math.min(100, Number(q.points ?? 1) || 0)),
    time: Math.max(0, Math.min(600, Number(q.time ?? 0) || 0)),
    draft: !!q.draft,
  };
  if (q.group) out.group = str(q.group, 40);
  if (q.sex === 'm' || q.sex === 'v') out.sex = q.sex;
  if (q.updatedBy) { out.updatedBy = str(q.updatedBy, 40); out.updatedAt = Number(q.updatedAt) || 0; }
  if (type === 'mc') {
    out.options = (q.options || []).map(o => String(o).slice(0, 160)).slice(0, 6);
    while (out.options.length < 2) out.options.push('');
    out.correct = Math.max(0, Math.min(out.options.length - 1, Number(q.correct) || 0));
  } else if (type === 'open') {
    out.answers = list(q.answers);
  } else if (type === 'duo') {
    out.answers = list(q.answers);
    out.answers2 = list(q.answers2);
    out.label1 = str(q.label1, 40);
    out.label2 = str(q.label2, 40);
  } else if (type === 'older') {
    out.song = { title: str(q.song?.title, 120), artist: str(q.song?.artist, 120), date: songDate(q.song?.date) };
    out.vs = q.vs === 'song' ? 'song' : 'person';
    out.song2 = { title: str(q.song2?.title, 120), artist: str(q.song2?.artist, 120), date: songDate(q.song2?.date) };
    out.person = { name: str(q.person?.name, 60), birthdate: isoDate(q.person?.birthdate), photo: mediaUrl(q.person?.photo) };
    out.showYear = !!q.showYear;
    if (!out.text) out.text = 'Wie is ouder?';
  } else {
    out.number = Number(q.number) || 0;
    out.unit = str(q.unit, 30);
  }
  return out;
}

export function sanitizeQuiz(input) {
  if (!input || !Array.isArray(input.rounds)) throw new Error('Ongeldig quizbestand');
  const seen = new Set();
  const out = {
    title: str(input.title || 'Kerstpubquiz', 100),
    rounds: input.rounds.slice(0, 30).map(r => ({
      id: String(r.id || uid()).replace(/[^\w-]/g, '').slice(0, 40) || uid(),
      title: str(r.title || 'Ronde', 120),
      description: str(r.description, 400),
      review: r.review !== false,
      ...(r.updatedBy ? { updatedBy: str(r.updatedBy, 40), updatedAt: Number(r.updatedAt) || 0 } : {}),
      questions: (r.questions || []).slice(0, 60).map(q => sanitizeQuestion(q, seen)),
    })),
  };
  const hide = [...new Set((input.hideGroupLabels || []).map(s => str(s, 40)).filter(Boolean))].slice(0, 30);
  if (hide.length) out.hideGroupLabels = hide;
  // persoonsvragen: de vraagtekst volgt uit man/vrouw en de markt
  for (const r of out.rounds) for (const q of r.questions) if (q.type === 'open' && (q.sex || q.group)) q.text = whoText(q, hide);
  return out;
}
// "Welke mannelijke collega zoeken we? (Finance)": man/vrouw kies je in de redactie, de markt kan per markt uit
export function whoText(q, hide = []) {
  const kind = q.sex === 'v' ? 'vrouwelijke ' : q.sex === 'm' ? 'mannelijke ' : '';
  return `Welke ${kind}collega zoeken we?${q.group && !hide.includes(q.group) ? ` (${q.group})` : ''}`;
}
