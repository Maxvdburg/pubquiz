import { ROOM, connect, timeLeft, esc, LETTERS, OPTION_COLORS, qTextHtml, isRichText } from '/common.js';
import { startFire } from '/fire.js';

const $ = (s) => document.querySelector(s);
const content = $('#content');
let S = null, key = '', conn, seenTeams = new Set(), firstJoinRender = true;

// ---------- podium schalen ----------
function fit() {
  const s = Math.min(innerWidth / 1920, innerHeight / 1080);
  $("#stage").style.transform = `translate(-50%, -50%) scale(${s})`;
}
addEventListener('resize', fit); fit();

// ---------- openhaard + sneeuw ----------
const PREVIEW = new URLSearchParams(location.search).has('preview');
const SOUND = new URLSearchParams(location.search).has('sound'); // in de testmodus mag het voorbeeld wél geluid maken
if (PREVIEW) document.body.classList.add('preview');
const fire = startFire($('#fire'), PREVIEW ? { scale: 0.35, maxWidth: 480 } : {});
startSnow($('#snow'));

// ---------- bediening van het venster ----------
const toggleFs = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {});
$('#fsBtn').onclick = toggleFs;
addEventListener('keydown', (e) => { if (e.key === 'f' || e.key === 'F') toggleFs(); });
let idleT;
const wake = () => { document.body.classList.remove('idle'); clearTimeout(idleT); idleT = setTimeout(() => document.body.classList.add('idle'), 2500); };
addEventListener('mousemove', wake); wake();

conn = connect({
  role: 'screen',
  params: () => ({}),
  onState: (st) => { S = st; render(); },
  onStatus: (s) => { const el = $('#conn'); el.textContent = s === 'online' ? '● verbonden' : '● opnieuw verbinden…'; el.className = s === 'online' ? '' : 'bad'; },
});

// ---------- render ----------
function render() {
  const b = document.body.classList;
  ['fire', 'join', 'quiz'].forEach(s => b.toggle('scene-' + s, S.scene === s));
  b.toggle('snow', !!S.snow);
  // dichtheid: bij veel teams worden de naamlabels kleiner (tot ~40+ teams passend)
  const n = S.teams?.length || 0;
  b.toggle('many', n > 14);
  b.toggle('lots', n > 24);
  setFireVideo(S.fireVideo);
  updateFire();

  const k = S.scene === 'quiz' ? `quiz|${S.step}|${S.stepType}|${S.question?.id || ''}` : S.scene;
  if (k !== key) {
    key = k;
    content.innerHTML = '';
    if (S.scene === 'join') buildJoin();
    else if (S.scene === 'quiz') ({ rules: buildRules, intro: buildIntro, question: buildQuestion, review: buildReview, leaderboard: buildBoard, final: buildFinal })[S.stepType]?.();
  }
  patch();
  syncSpot();
  syncAudio();
  syncBg();
  syncYouTube(); syncQVolume();
}

// ---------- uitgelicht antwoord ----------
let spotKey = '';
function syncSpot() {
  const el = $('#spot');
  const sp = S.scene === 'quiz' ? S.spotlight : null;
  const k = sp ? JSON.stringify([sp.teamId, sp.qid, sp.text, sp.correct]) : '';
  if (k === spotKey) return;
  spotKey = k;
  if (!sp) { el.classList.remove('show'); setTimeout(() => { if (!spotKey) el.hidden = true; }, 350); return; }
  const mark = sp.correct === null ? '' : `<div class="spMark ${sp.correct ? 'ok' : 'no'}">${sp.correct ? '✓ goed' : '✗ fout'}</div>`;
  const long = sp.text.length > 60 ? ' long' : sp.text.length > 28 ? ' mid' : '';
  el.innerHTML = `<div class="spCard"><div class="spLbl">Uitgelicht antwoord</div><div class="spTeam">${esc(sp.name)}</div><div class="spText${long}">${esc(sp.text)}</div>${mark}</div>`;
  el.hidden = false;
  requestAnimationFrame(() => el.classList.add('show'));
}

function patch() {
  if (S.scene === 'join') patchJoin();
  if (S.scene === 'quiz' && S.stepType === 'question') patchQuestion();
  if (S.scene === 'quiz' && S.stepType === 'review') patchReview();
}

// ---------- aanmelden ----------
function joinUrl() { return location.origin + '/' + (ROOM ? '?room=test' : ''); }
function buildJoin() {
  const qr = qrcode(0, 'M');
  qr.addData(joinUrl());
  qr.make();
  content.innerHTML = `
    <div class="join">
      <div class="fade-in">
        <h1>${esc(S.title)}</h1>
        <div class="sub">${esc(S.subtitle)}</div>
        <ol>
          <li><span class="n">1</span>Vorm een team van maximaal 4 personen</li>
          <li><span class="n">2</span>Pak één telefoon per team en scan de QR-code</li>
          <li><span class="n">3</span>Kies een teamnaam en wacht op de eerste vraag</li>
        </ol>
      </div>
      <div class="qrCard fade-in" style="animation-delay:.2s">
        <div class="qr">${qr.createSvgTag({ cellSize: 8, margin: 0, scalable: true })}</div>
        <div class="url">${esc(joinUrl().replace(/^https?:\/\//, '').replace(/\/$/, ''))}</div>
      </div>
    </div>
    <div class="teamStrip" id="teamStrip"></div>`;
  firstJoinRender = true;
}
function patchJoin() {
  const el = $('#teamStrip');
  if (!el) return;
  const teams = S.teams;
  el.innerHTML = `<span class="label">${teams.length ? `${teams.length} ${teams.length === 1 ? 'team' : 'teams'} aangemeld:` : 'Nog geen teams aangemeld'}</span>` +
    teams.map(t => `<span class="chip on ${!seenTeams.has(t.id) && !firstJoinRender ? 'new' : ''}">${esc(t.name)}</span>`).join('');
  teams.forEach(t => seenTeams.add(t.id));
  firstJoinRender = false;
}

// ---------- ronde-intro ----------
function buildRules() {
  const rules = S.rules || [];
  content.innerHTML = `
    <div class="rules fade-in">
      <div class="r">Voordat we beginnen</div>
      <h2>Spelregels</h2>
      <ol>${rules.map(r => `<li>${esc(r)}</li>`).join('')}</ol>
    </div>`;
}
function buildIntro() {
  const r = S.round;
  content.innerHTML = `
    <div class="intro fade-in">
      <div class="big">${S.roundIndex + 1}</div>
      <div>
        <div class="r">Ronde ${S.roundIndex + 1} van ${S.roundCount}</div>
        <h2>${esc(r.title)}</h2>
        ${r.description ? `<p>${esc(r.description)}</p>` : ''}
        <div class="meta">${r.count} ${r.count === 1 ? 'vraag' : 'vragen'}</div>
      </div>
    </div>`;
}

// ---------- vraag ----------
function kicker(extra = '') {
  return `<div class="kicker"><b>Ronde ${S.roundIndex + 1}</b><span class="sep"></span>${esc(S.round.title)}${extra}</div>`;
}
function buildQuestion() {
  const q = S.question;
  const n = String(S.qIndex + 1).padStart(2, '0');
  let body = '';
  if (q.type === 'older') {
    body = olderHtml(q, null);
  } else if (q.type === 'mc') {
    body = `<div class="opts">${q.options.map((o, i) => `
      <div class="opt fade-in" style="animation-delay:${.15 + i * .08}s"><span class="l" style="background:${OPTION_COLORS[i]}">${LETTERS[i]}</span>${esc(o)}</div>`).join('')}</div>`;
  } else {
    const hint = q.type === 'estimate'
      ? `<span class="ico">≈</span>Schattingsvraag: wie er het dichtst bij zit, wint${q.unit ? ` (in ${esc(q.unit)})` : ''}`
      : q.type === 'duo'
        ? `<span class="ico">✎</span>Twee antwoorden: elk goed antwoord is ${q.points} ${q.points === 1 ? 'punt' : 'punten'}`
        : `<span class="ico">✎</span>Typ jullie antwoord op de telefoon`;
    body = `<div class="typeHint fade-in" style="animation-delay:.2s"><div>${q.audio ? eqHtml() : ''}<div class="pill">${hint}</div></div></div>`;
  }
  content.innerHTML = `
    ${kicker()}
    <div class="question ${q.image && q.type === 'open' ? 'imgq' : ''}">
      <div class="qhead fade-in"><div class="qnum">${n}</div><div class="qtext ${isRichText(q.text) ? 'rich' : q.text.length > 140 ? 'long' : ''}">${qTextHtml(q.text)}</div></div>
      <div class="qbody ${q.image && q.type === 'open' ? 'big' : ''}">${q.rebus ? `<div class="rebus fade-in">${esc(q.rebus)}</div>` : ''}${q.image ? `<img class="qimg fade-in" src="${esc(q.image)}" alt="">` : ''}${body}</div>
    </div>
    <div id="timerBox"></div>
    <div class="answerBar" id="answerBar"></div>`;
}
function patchQuestion() {
  const bar = $('#answerBar');
  if (!bar) return;
  const done = new Set(S.answered);
  bar.innerHTML = `<span class="count">${done.size}/${S.teams.length}</span>` +
    S.teams.map(t => `<span class="chip ${done.has(t.id) ? 'on' : ''}">${esc(t.name)}</span>`).join('');
  // zoveel teams dat de balk meerdere regels wordt: de vraag (en een foto) schuift mee omhoog, niets valt eroverheen
  const qEl = $('.question');
  if (qEl) { const need = bar.offsetHeight + (parseFloat(getComputedStyle(bar).bottom) || 56) + 40; qEl.style.paddingBottom = need > 210 ? need + 'px' : ''; }
  tickTimer();
}

function tickTimer() {
  const box = $('#timerBox');
  if (!box || !S) return;
  const closed = S.stepType === 'question' && !S.open;
  if (closed) {
    if (!box.querySelector('.closedBanner')) box.innerHTML = `<div class="closedBanner">Tijd is om!</div>`;
    return;
  }
  const left = timeLeft(S.timer, conn.offset);
  if (left === null) { box.innerHTML = ''; return; }
  const total = S.timer.duration || 1;
  const frac = Math.max(0, Math.min(1, left / total));
  const C = 2 * Math.PI * 74;
  box.innerHTML = `<div class="timer ${left <= 5 ? 'low' : ''}">
    <svg viewBox="0 0 170 170"><circle cx="85" cy="85" r="74" fill="rgba(0,0,0,.2)" stroke="rgba(255,255,255,.25)" stroke-width="12"/>
    <circle class="fg" cx="85" cy="85" r="74" fill="none" stroke="#fff" stroke-width="12" stroke-linecap="round"
      stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - frac)}"/></svg>
    <div class="num">${left}</div></div>`;
}
setInterval(() => { if (S?.scene === 'quiz' && S.stepType === 'question') tickTimer(); }, 250);

// ---------- review ----------
function fmtAnswer(q, v) {
  if (v === null || v === undefined) return null;
  if (q.type === 'mc' || q.type === 'older') return `${LETTERS[v]}: ${q.options[v] ?? ''}`;
  if (Array.isArray(v)) return v;
  if (typeof v === 'number') return v.toLocaleString('nl-NL');
  return String(v);
}
function buildReview() {
  const q = S.question;
  const n = String(S.qIndex + 1).padStart(2, '0');
  content.innerHTML = `
    ${kicker('<span class="sep"></span>Antwoorden')}
    <div class="question review">
      <div class="qhead fade-in"><div class="qnum">${n}</div><div class="qtext ${isRichText(q.text) ? 'rich' : ''}">${qTextHtml(q.text)}</div></div>
      <div id="reviewBody" style="display:flex;flex-direction:column;flex:1;min-height:0"></div>
    </div>`;
}
function patchReview() {
  const box = $('#reviewBody');
  if (!box) return;
  const q = S.question;
  const sig = JSON.stringify([S.reveal, S.showAnswers, S.answers?.map(a => [a.teamId, a.value, a.correct, a.parts])]);
  if (box.dataset.sig === sig) return;
  const firstShow = !box.dataset.sig?.includes('true');
  box.dataset.sig = sig;
  let html = '';
  if (S.reveal && S.solution) {
    if (q.type === 'older') {
      html += olderHtml(q, S.solution);
    } else if (q.type === 'mc') {
      html += `<div class="opts" style="margin-top:36px;flex:none">${q.options.map((o, i) => `
        <div class="opt ${i === S.solution.correct ? 'right' : 'dim'}" style="min-height:96px;font-size:38px"><span class="l" style="background:${OPTION_COLORS[i]};width:70px;height:70px;font-size:40px">${LETTERS[i]}</span>${esc(o)}</div>`).join('')}</div>`;
    } else {
      const solHtml = `<div class="solution"><span class="tag">${q.type === 'duo' ? 'Antwoorden' : 'Antwoord'}</span>${esc(S.solution.label)}${S.solution.note ? `<span class="note">${esc(S.solution.note)}</span>` : ''}</div>`;
      const side = q.image ? `<img class="revimg" src="${esc(q.image)}" alt="">` : q.rebus ? `<div class="revrebus">${esc(q.rebus)}</div>` : '';
      html += side ? `<div class="solRow">${side}${solHtml}</div>` : solHtml;
    }
  }
  if (S.showAnswers && S.answers && q.type === 'older') {
    // compact: teamnaam + gekozen letter, zodat de kaarten erboven passen
    html += `<div class="teamChips">${S.answers.map((x, i) => {
      const cls = x.correct === true ? 'good' : x.correct === false ? 'bad' : '';
      const mark = x.correct === true ? '✓ ' : x.correct === false ? '✗ ' : '';
      return `<span class="tc ${cls}" style="animation-delay:${firstShow ? i * .05 : 0}s">${mark}${esc(x.name)} <b>${x.value === null ? '–' : LETTERS[x.value]}</b></span>`;
    }).join('')}</div>`;
  } else if (S.showAnswers && S.answers) {
    const na = S.answers.length;
    const cols = na <= 9 ? 'cols3' : na > 28 ? 'xdense' : na > 16 ? 'dense' : '';
    html += `<div class="teamAnswers ${cols}">${S.answers.map((a, i) => {
      const v = fmtAnswer(q, a.value);
      if (Array.isArray(v)) {
        // twee antwoorden: per regel een vinkje of kruisje
        const n = a.parts ? a.parts.filter(Boolean).length : null;
        const cls = n === null ? '' : n === 2 ? 'good' : n === 1 ? 'half' : 'bad';
        return `<div class="ta duo ${cls}" style="animation-delay:${firstShow ? i * .07 : 0}s">
          <div class="tn">${esc(a.name)}</div>
          ${v.map((x, k) => `<div class="tl"><span class="pm">${a.parts ? (a.parts[k] ? '✓' : '✗') : '♪'}</span><span class="${x ? '' : 'none'}">${x ? esc(x) : '–'}</span></div>`).join('')}
          ${n !== null ? `<div class="mark">${n === 0 ? '0' : '+' + n * q.points}</div>` : ''}</div>`;
      }
      const cls = a.correct === true ? 'good' : a.correct === false ? 'bad' : '';
      const mark = a.correct === true ? '✓' : a.correct === false ? '✗' : '';
      return `<div class="ta ${cls}" style="animation-delay:${firstShow ? i * .07 : 0}s">
        <div class="tn">${esc(a.name)}</div>
        <div class="tv ${v === null ? 'none' : ''}">${v === null ? 'geen antwoord' : esc(v)}</div>
        ${mark ? `<div class="mark">${mark}</div>` : ''}</div>`;
    }).join('')}</div>`;
  }
  box.innerHTML = html;
}

// ---------- ranglijst ----------
// stand tot en met een ronde. Gelijke punten? Dan wint wie in totaal het snelst antwoordde (altijd één winnaar).
function ranked(upToRound) {
  const sum = (arr, n) => (arr || []).slice(0, n + 1).reduce((a, b) => a + (b || 0), 0);
  const list = S.teams.map(t => {
    const later = (t.rounds || []).slice(upToRound + 1).reduce((a, b) => a + (b || 0), 0);
    return { ...t, score: t.total - later, plus: (t.rounds || [])[upToRound] || 0, ms: sum(t.times, upToRound) };
  }).sort((a, b) => b.score - a.score || a.ms - b.ms || a.name.localeCompare(b.name));
  list.forEach((t, i) => {
    const prev = list[i - 1], next = list[i + 1];
    t.rank = prev && prev.score === t.score && prev.ms === t.ms ? prev.rank : i + 1;
    t.bySpeed = (prev?.score === t.score) || (next?.score === t.score); // plek beslist op snelheid
  });
  return list;
}
const secs = (ms) => (ms / 1000).toLocaleString('nl-NL', { maximumFractionDigits: 1 });
function buildBoard() {
  const ri = S.roundIndex;
  const all = ranked(ri);
  // bij veel teams: top 12 als balken, de rest compact in kolommen ernaast
  const split = all.length > 15;
  const list = split ? all.slice(0, 12) : all;
  const rest = split ? all.slice(12) : [];
  const max = Math.max(1, ...all.map(t => t.score));
  const compact = list.length > 12;
  const step = Math.min(.12, 2.6 / list.length); // animatie nooit langer dan ~3 seconden
  content.innerHTML = `
    ${kicker()}
    <div class="board ${split ? 'split' : ''}">
      <h2>Tussenstand <small>na ronde ${ri + 1} van ${S.roundCount}</small>${all.some(t => t.bySpeed && t.score > 0) ? '<small class="tbNote">⏱ gelijke punten: wie sneller antwoordde staat hoger</small>' : ''}</h2>
      <div class="boardBody">
      <div class="rows ${compact ? 'compact' : ''}">${list.map((t, i) => `
        <div class="row ${t.rank <= 3 && t.score > 0 ? 'top' + t.rank : ''}" style="animation-delay:${(list.length - i) * step}s">
          <div class="rk">${t.rank}${t.bySpeed && t.score > 0 ? '<span class="tb" title="Gelijke punten: snelheid beslist">⏱</span>' : ''}</div>
          <div class="bar"><div class="fill" data-w="${Math.max(3, t.score / max * 100)}"></div><div class="nm">${esc(t.name)}</div></div>
          <div class="plus">${t.plus ? '+' + t.plus : ''}</div>
          <div class="tot">${t.score}</div>
        </div>`).join('')}</div>
      ${split ? `<div class="restList" style="--n:${Math.ceil(rest.length / 2)}">${rest.map(t => `<div><span class="rk">${t.rank}.</span><span class="nm">${esc(t.name)}</span><b>${t.score}</b></div>`).join('')}</div>` : ''}
      </div>
    </div>`;
  requestAnimationFrame(() => setTimeout(() => {
    content.querySelectorAll('.fill').forEach((f, i) => {
      setTimeout(() => {
        f.style.width = f.dataset.w + '%';
        const nm = f.nextElementSibling;
        if (Number(f.dataset.w) < 12) nm.classList.add('light'), nm.style.left = `calc(${f.dataset.w}% + 18px)`;
      }, (list.length - i) * step * 1000 + 200);
    });
  }, 50));
}

const MAX_REST = 24; // bij heel veel teams: plek 4 t/m 27 op het scherm, de rest ziet zijn plek op de telefoon
function buildFinal() {
  const list = ranked(S.roundCount - 1);
  const [a, b, c] = list;
  const pod = (t, cls, n) => t ? `<div class="pod ${cls}"><div class="pn">${esc(t.name)}</div><div class="ps">${t.score} ${t.score === 1 ? 'punt' : 'punten'}</div><div class="blk">${n}</div></div>` : `<div class="pod ${cls}"></div>`;
  content.innerHTML = `
    <div class="final">
      <h2 class="fade-in">Eindstand</h2>
      ${a && b && a.score === b.score ? `<div class="tieWin fade-in" style="animation-delay:3s">⏱ Gelijke punten! <b>${esc(a.name)}</b> wint omdat ze sneller antwoordden (${secs(b.ms - a.ms)} seconden sneller in totaal)</div>` : ''}
      <div class="podium">${pod(b, 'p2', 2)}${pod(a, 'p1', 1)}${pod(c, 'p3', 3)}</div>
      <div class="rest">${list.slice(3, MAX_REST + 3).map(t => `<div><span>${t.rank}. ${esc(t.name)}</span><b>${t.score}</b></div>`).join('')}</div>
    ${list.length > MAX_REST + 3 ? `<div class="restMore">…en nog ${list.length - MAX_REST - 3} teams. Jullie eigen plek staat op je telefoon.</div>` : ''}
    </div>
    <canvas id="confetti"></canvas>`;
  setTimeout(() => confetti($('#confetti')), 2600);
}

// vuur pauzeren als het toch niet zichtbaar is (scheelt de laptop veel rekenkracht)
let fireStopT;
function updateFire() {
  const need = S.scene !== 'quiz' && !currentVideo;
  clearTimeout(fireStopT);
  if (need) fire.start?.();
  else fireStopT = setTimeout(() => fire.stop?.(), 1500);
}

// ---------- openhaard-video (optioneel, YouTube) ----------
let currentVideo = null;
function setFireVideo(url) {
  const id = ytId(url || '');
  if (id === currentVideo) return;
  currentVideo = id;
  const box = $('#fireVideo');
  if (!id) { box.innerHTML = ''; document.body.classList.remove('video'); return; }
  box.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${id}?autoplay=1&mute=1&loop=1&playlist=${id}&controls=0&modestbranding=1&rel=0&playsinline=1" allow="autoplay; encrypted-media"></iframe>`;
  document.body.classList.add('video');
}
function ytId(u) {
  const m = u.match(/(?:youtu\.be\/|v=|embed\/|shorts\/|live\/)([\w-]{11})/) || u.match(/^([\w-]{11})$/);
  return m ? m[1] : null;
}

// ---------- sneeuw ----------
function startSnow(cv) {
  const ctx = cv.getContext('2d');
  let flakes = [];
  function size() { cv.width = innerWidth; cv.height = innerHeight; flakes = Array.from({ length: Math.round(innerWidth / 18) }, () => mk(true)); }
  function mk(any) { return { x: Math.random() * cv.width, y: any ? Math.random() * cv.height : -10, r: 1 + Math.random() * 3.2 * (innerWidth / 1920), v: .3 + Math.random() * .9, d: Math.random() * 6 }; }
  addEventListener('resize', size); size();
  (function loop(t) {
    if (document.body.classList.contains('snow') && document.body.classList.contains('scene-quiz')) {
      ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.fillStyle = 'rgba(255,255,255,.75)';
      for (const f of flakes) {
        f.y += f.v * (innerHeight / 1080); f.x += Math.sin(t / 1600 + f.d) * .4;
        if (f.y > cv.height + 5) Object.assign(f, mk(false));
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 7); ctx.fill();
      }
    }
    requestAnimationFrame(loop);
  })(0);
}

// ---------- confetti ----------
function confetti(cv) {
  if (!cv) return;
  const ctx = cv.getContext('2d');
  cv.width = 1920; cv.height = 1080;
  const css = getComputedStyle(document.documentElement);
  const cols = ['--purple', '--clear-purple', '--red', '--orange'].map(v => css.getPropertyValue(v).trim() || '#fff').concat(['#ffffff', css.getPropertyValue('--gold-soft').trim() || '#F9CB99']);
  const ps = Array.from({ length: 260 }, () => ({ x: 960 + (Math.random() - .5) * 400, y: 620, vx: (Math.random() - .5) * 26, vy: -Math.random() * 30 - 8, s: 8 + Math.random() * 12, c: cols[Math.random() * cols.length | 0], r: Math.random() * 6, vr: (Math.random() - .5) * .3 }));
  let n = 0;
  (function loop() {
    if (!cv.isConnected) return;
    ctx.clearRect(0, 0, cv.width, cv.height);
    for (const p of ps) {
      p.vy += .55; p.vx *= .99; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore();
    }
    if (n++ < 400) requestAnimationFrame(loop);
  })();
}

// ---------- audio (muziekvragen) ----------
const player = new Audio();
player.preload = 'auto';
let audioSeq = null, audioSrc = '';
function eqHtml() {
  return `<div class="eq">${Array.from({ length: 9 }, (_, i) => `<span style="animation-delay:${(i * 137) % 900 / 1000}s"></span>`).join('')}<b>Luister goed!</b></div>`;
}
function syncAudio() {
  if (PREVIEW && !SOUND) return; // het voorbeeld in /beheer blijft stil
  const a = S.scene === 'quiz' ? S.audio : null;
  const src = a && S.question?.audio ? S.question.audio : '';
  if (!a || !src) { if (!player.paused) player.pause(); if (!S.question?.youtube) document.body.classList.remove('playing'); return; }
  if (src !== audioSrc) { audioSrc = src; player.src = src; }
  player.volume = qVol();
  if (a.seq === audioSeq) return;
  audioSeq = a.seq;
  const start = S.question.audioStart || 0;
  const end = S.question.audioEnd || 0;
  if (a.state === 'stopped') { player.pause(); player.currentTime = start; }
  else if (a.state === 'paused') player.pause();
  else {
    if (a.restart || (end > start && player.currentTime >= end - 0.05)) player.currentTime = start;
    player.play().catch((e) => playFailed(e, 'q'));
  }
}
player.onplay = () => document.body.classList.add('playing');
// stoppen op de ingestelde seconde (bijv. vlak voor de regel bij "maak de songtekst af")
// (timeupdate komt maar 4x per seconde; met een korte interval stoppen we binnen ~50 ms)
setInterval(() => {
  if (player.paused) return;
  const q = S?.question, end = q?.audioEnd || 0;
  if (end > (q?.audioStart || 0) && player.currentTime >= end) player.pause();
}, 40);
player.onpause = player.onended = () => document.body.classList.remove('playing');
// browsers laten pas geluid toe na een klik of toets in dit venster
const unlock = () => {
  $('#soundHint').hidden = true;
  if (S?.audio?.state === 'playing' && player.src && player.paused) player.play().catch(() => {});
  else { player.muted = true; player.play().then(() => { player.pause(); player.muted = false; }).catch(() => { player.muted = false; }); }
};
addEventListener('click', unlock);
addEventListener('keydown', unlock);

// ---------- geluidsstatus ----------
// Browsers laten pas geluid toe na een klik in het venster (tenzij je dat voor deze site toestaat).
// We onderscheiden: geblokkeerd door de browser (klik nodig) of de muziek/stream laadt niet.
let soundBlocked = false, bgFailed = false, lastReport = '';
function playFailed(e, which) {
  if (e?.name === 'NotAllowedError') {
    soundBlocked = true;
    if (which === 'bg') bgBlocked = true;
    $('#soundHint').hidden = false;
  } else if (e?.name !== 'AbortError' && which === 'bg') {
    bgStreamError();
  }
  report();
}
function report() {
  if (PREVIEW && !SOUND) return; // het voorbeeld in het beheer meldt niets
  const m = S?.bgm;
  let bgState = 'off';
  if (m?.on && bgReady()) bgState = bgFailed ? 'error' : soundBlocked ? 'blocked' : (bgMode === 'youtube' ? 'playing' : (!bg.paused ? 'playing' : 'loading'));
  const st = { t: 'audioStatus', blocked: soundBlocked, bg: bgState, source: m?.source || '', url: bgMode === 'radio' ? bgSrc : '' };
  const k = JSON.stringify(st);
  if (k === lastReport) return;
  lastReport = k;
  conn.send(st);
}
setInterval(report, 2000);

// ---------- achtergrondmuziek ----------
// Drie bronnen: een radiostream (standaard Sky Radio Christmas), een YouTube-video/-playlist of eigen mp3's.
// Zodra een vraag zelf muziek afspeelt fadet de achtergrond weg; daarna komt hij zacht terug.
// Radio speelt stil door (live), mp3's en YouTube pauzeren en gaan verder waar ze waren.
const bg = new Audio();
bg.preload = 'none';
let bgIdx = Number(localStorage.getItem('pq_bg_idx') || 0) || 0, bgSrc = '', bgSkip = null, bgVol = 0, bgBlocked = false, bgMode = '';
const bgTracks = () => S?.bgm?.tracks || [];
function bgLoad(i) {
  const t = bgTracks();
  if (!t.length) { bgSrc = ''; return; }
  bgIdx = ((i % t.length) + t.length) % t.length;
  try { localStorage.setItem('pq_bg_idx', bgIdx); } catch {}
  if (bgSrc !== t[bgIdx].url) { bgSrc = t[bgIdx].url; bg.src = bgSrc; }
}
function questionMusic() {
  // speelt er nu muziek van de vraag zelf?
  if (S?.scene !== 'quiz') return false;
  if (S.stepType === 'question' && (S.question?.audio || S.question?.youtube)) return true;
  return (!!audioSrc && !player.paused && !player.ended && !player.muted) || (S.audio?.state === 'playing' && !!S.question?.youtube);
}
function bgReady() {
  const m = S?.bgm;
  if (!m) return false;
  if (m.source === 'radio') return !!m.radio;
  if (m.source === 'youtube') return !!m.youtube;
  return bgTracks().length > 0;
}
function bgWanted() {
  if (PREVIEW && !SOUND) return false;
  return !!(S?.bgm?.on && bgReady() && !questionMusic());
}

// YouTube als achtergrond: onzichtbare speler, bediend via berichten (volume, pauze, volgende)
let bgYt = null, bgYtUrl = '';
function bgYtCmd(func, args = []) { try { bgYt?.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args }), '*'); } catch {} }
function bgYtSrc(url) {
  const u = new URL(url);
  const list = u.searchParams.get('list');
  const id = ytId(url);
  const common = `enablejsapi=1&autoplay=1&controls=0&playsinline=1&origin=${encodeURIComponent(location.origin)}`;
  if (list) return `https://www.youtube-nocookie.com/embed/videoseries?list=${encodeURIComponent(list)}&loop=1&${common}`;
  return `https://www.youtube-nocookie.com/embed/${id}?loop=1&playlist=${id}&${common}`;
}
function setBgYt(url) {
  if (url === bgYtUrl) return;
  bgYtUrl = url;
  bgYt?.remove(); bgYt = null;
  if (!url) return;
  bgYt = document.createElement('iframe');
  bgYt.id = 'bgYt';
  bgYt.allow = 'autoplay; encrypted-media';
  bgYt.title = 'Achtergrondmuziek';
  bgYt.src = bgYtSrc(url);
  bgYt.onload = () => { bgYtCmd('setVolume', [0]); bgYtCmd(bgWanted() ? 'playVideo' : 'pauseVideo'); };
  document.body.appendChild(bgYt);
}

function syncBg() {
  const m = S?.bgm;
  if (!m) return;
  const mode = PREVIEW && !SOUND ? '' : m.source;
  if (mode !== bgMode) { // bron gewisseld: oude bron stil
    bgMode = mode;
    bg.pause(); bgSrc = ''; bg.removeAttribute('src'); bgVol = 0;
    if (mode !== 'youtube') setBgYt('');
  }
  if (mode === 'youtube') setBgYt(m.on ? m.youtube : '');
  if (mode === 'radio' && bgSrc !== m.radio && !(bgSrc && bgSrc.replace(/\.aac/, '.mp3') === m.radio && radioTries)) { bgSrc = m.radio; bg.src = m.radio; radioTries = 0; bgFailed = false; }
  if (!m.on) { bgFailed = false; radioTries = 0; }
  if (m.skip !== bgSkip) {
    if (bgSkip !== null) {
      if (mode === 'files') { bgLoad(bgIdx + 1); bg.currentTime = 0; }
      if (mode === 'youtube') bgYtCmd('nextVideo');
    }
    bgSkip = m.skip;
  }
  if (mode === 'files' && (!bgSrc || !bgTracks().some(t => t.url === bgSrc))) bgLoad(bgIdx);
}
bg.onended = () => { if (bgMode === 'files') { bgLoad(bgIdx + 1); bg.currentTime = 0; if (bgWanted()) bg.play().catch(() => {}); } };
// radiostream valt weg (netwerk)? Na een paar seconden opnieuw verbinden; bij mp3's door naar het volgende nummer.
let radioTries = 0;
function bgStreamError() {
  if (bgMode === 'radio' && S?.bgm?.on) {
    radioTries++;
    const u = S.bgm.radio;
    // mp3 lukt niet? Probeer de aac-variant van dezelfde zender
    // (Sky/StreamTheWorld: …/SRGSTR08.mp3 → …/SRGSTR08AAC.aac; Joe: …/joe-christmas.mp3 → .aac)
    const alt = /livestream-redirect\/[A-Z0-9_]+\.mp3/i.test(u) ? u.replace(/\/([A-Z0-9_]+)\.mp3/i, '/$1AAC.aac')
      : /\.mp3(\?|$)/.test(u) ? u.replace(/\.mp3(\?|$)/, '.aac$1') : '';
    if (radioTries === 1 && alt) { bgSrc = alt; bg.src = alt; return; }
    if (radioTries <= 4) { setTimeout(() => { if (bgMode === 'radio') { bgSrc = u; bg.src = u + (u.includes('?') ? '&' : '?') + 't=' + Date.now(); bgFailed = false; } }, 4000 * radioTries); }
    else bgFailed = true; // na een paar pogingen: melden in het beheer
  } else if (bgMode === 'files' && bgTracks().length > 1) bgLoad(bgIdx + 1);
  report();
}
bg.onerror = () => bgStreamError();
bg.onplaying = () => { radioTries = 0; bgFailed = false; report(); };
bg.onstalled = () => { if (bgMode === 'radio' && !bg.paused) setTimeout(() => { if (bg.readyState < 3 && bgMode === 'radio') bg.load(), bg.play().catch(() => {}); }, 5000); };

let ytLastVol = -1, ytPlaying = false;
setInterval(() => {
  if (!S) return;
  const target = bgWanted() ? (S.bgm.volume ?? 0.35) : 0;
  // inkomen in ~1,5 s, wegfaden in ~0,4 s
  const step = target > bgVol ? 0.012 : 0.06;
  bgVol += Math.sign(target - bgVol) * Math.min(Math.abs(target - bgVol), step);
  const on = !!S.bgm?.on && bgReady() && !(PREVIEW && !SOUND);
  if (bgMode === 'youtube') {
    const v = Math.round(bgVol * 100);
    if (v !== ytLastVol) { ytLastVol = v; bgYtCmd('setVolume', [v]); }
    if (target > 0 && !ytPlaying) { ytPlaying = true; bgYtCmd('playVideo'); }
    if (target === 0 && bgVol <= 0.001 && ytPlaying) { ytPlaying = false; bgYtCmd('pauseVideo'); }
    return;
  }
  bg.volume = Math.max(0, Math.min(1, bgVol));
  if (target > 0 && bg.paused && bgSrc && !bgBlocked && !bgFailed) bg.play().then(() => report()).catch((e) => playFailed(e, 'bg'));
  // radio blijft (stil) doorlopen tijdens vraagmuziek, zodat hij direct terug is; uit = echt stoppen
  if (bgVol <= 0.001 && !bg.paused && (!on || bgMode === 'files')) bg.pause();
}, 50);
const unlockBg = () => {
  bgBlocked = false; soundBlocked = false;
  if (bgWanted() && bgMode !== 'youtube' && bgSrc) { bg.volume = Math.max(bgVol, 0.01); bg.play().then(() => report()).catch((e) => playFailed(e, 'bg')); }
  if (bgMode === 'youtube') { bgYtCmd('playVideo'); ytPlaying = bgWanted(); }
  report();
};
addEventListener('click', unlockBg);
addEventListener('keydown', unlockBg);

// ---------- wie is ouder ----------
const MONTHS = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];
const nlDate = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m ? `${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}` : ''; };
function diffText(a, b) {
  // verschil tussen twee ISO-datums in jaren, maanden en dagen
  let [y1, m1, d1] = a.split('-').map(Number), [y2, m2, d2] = b.split('-').map(Number);
  let y = y2 - y1, m = m2 - m1, d = d2 - d1;
  if (d < 0) { m--; d += new Date(y2, m2 - 1, 0).getDate(); }
  if (m < 0) { y--; m += 12; }
  const parts = [];
  if (y) parts.push(`${y} jaar`);
  if (m) parts.push(`${m} ${m === 1 ? 'maand' : 'maanden'}`);
  if (!y && d) parts.push(`${d} ${d === 1 ? 'dag' : 'dagen'}`);
  return parts.length ? parts.join(' en ') : 'precies even oud';
}
const initials = (n) => String(n || '?').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
function olderHtml(q, sol) {
  const o = sol?.older;
  const vsSong = q.vs === 'song';
  const win = o ? o.index : null;
  const card = (i, inner, date) => `<div class="ocard fade-in ${win === null ? '' : win === i ? 'win' : 'lose'}" style="animation-delay:${.15 + i * .12}s">
      <span class="l" style="background:${OPTION_COLORS[i]}">${LETTERS[i]}</span>${inner}
      ${o ? `<div class="odate">${i === 0 || vsSong ? 'uitgebracht' : 'geboren'} ${/^\d{1,2} /.test(date || '') ? 'op' : 'in'} <b>${esc(date)}</b></div>` : ''}
      ${win === i ? '<div class="obadge">ouder!</div>' : ''}</div>`;
  const song = card(0, `<div class="oicon">♪</div><div class="ot">${esc(q.song.title)}</div><div class="os">${esc(q.song.artist)}${q.song.year ? ' · ' + esc(q.song.year) : ''}</div>`, o?.songDateText);
  const person = vsSong
    ? card(1, `<div class="oicon">♪</div><div class="ot">${esc(q.song2.title)}</div><div class="os">${esc(q.song2.artist)}${q.song2.year ? ' · ' + esc(q.song2.year) : ''}</div>`, o?.birthdateText)
    : card(1, `${q.person.photo ? `<img class="oph" src="${esc(q.person.photo)}" alt="">` : `<div class="oicon init">${esc(initials(q.person.name))}</div>`}<div class="ot">${esc(q.person.name)}</div><div class="os">collega</div>`, o?.birthdateText);
  let extra = '';
  if (o) {
    const [first, second] = o.index === 0 ? [o.songDate, o.birthdate] : [o.birthdate, o.songDate];
    const who = o.index === 0 ? q.song.title : vsSong ? q.song2.title : q.person.name;
    // bij datums zonder dag geven we het verschil in hele jaren
    const yrs = Number(second.slice(0, 4)) - Number(first.slice(0, 4));
    const diff = o.exact ? diffText(first, second) : yrs >= 1 ? `zo'n ${yrs} jaar` : 'een paar maanden';
    extra = `<div class="odiff fade-in" style="animation-delay:.5s">${esc(who)} is <b>${diff}</b> ouder${sol.note ? `<span class="onote">${esc(sol.note)}</span>` : ''}</div>`;
  }
  return `<div class="olderWrap ${o ? 'revealed' : ''}"><div class="olderVs">${song}<div class="vsOf">OF</div>${person}</div>${extra}</div>`;
}

// ---------- YouTube (optioneel, in plaats van een mp3) ----------
let ytCurId = null, ytFrame = null, ytSeq = null, ytReady = false, ytTime = 0;
// YouTube meldt de afspeeltijd; daarmee stoppen we op de ingestelde seconde
addEventListener('message', (e) => {
  if (!ytFrame || e.source !== ytFrame.contentWindow) return;
  let d; try { d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch { return; }
  const t = d?.info?.currentTime;
  if (typeof t !== 'number') return;
  ytTime = t;
  const q = S?.question, end = q?.audioEnd || 0;
  if (end > (q?.audioStart || 0) && t >= end && S.audio?.state === 'playing') ytCmd('pauseVideo');
});
// volume van de vraagfragmenten, in te stellen vanuit beheer en mobiel (ook tijdens het afspelen)
const qVol = () => Math.min(1, Math.max(0.05, S?.qVolume ?? 1));
let ytQVol = null;
function syncQVolume() {
  if (!player.paused || audioSrc) player.volume = qVol();
  const v = Math.round(qVol() * 100);
  if (ytFrame && ytReady && v !== ytQVol) { ytQVol = v; ytCmd('setVolume', [v]); }
}
function ytCmd(func, args = []) { try { ytFrame?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), '*'); } catch {} }
function syncYouTube() {
  if (PREVIEW && !SOUND) return;
  const box = $('#ytBox');
  const q = S.question;
  const a = S.scene === 'quiz' ? S.audio : null;
  const id = a && q?.youtube ? q.youtube : null;
  if (!id) {
    if (ytFrame) { ytCmd('pauseVideo'); }
    box.classList.remove('show');
    if (!a || !q?.youtube) { if (ytFrame && S.stepType !== 'question' && S.stepType !== 'review') { box.innerHTML = ''; ytFrame = null; ytCurId = null; } }
    return;
  }
  const start = Math.floor(q.audioStart || 0);
  if (id !== ytCurId) {
    ytCurId = id; ytReady = false; ytSeq = a.seq; ytTime = start;
    box.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${id}?enablejsapi=1&autoplay=${a.state === 'playing' ? 1 : 0}&controls=0&rel=0&playsinline=1&modestbranding=1&start=${start}${q.audioEnd > start ? `&end=${Math.ceil(q.audioEnd)}` : ''}&origin=${encodeURIComponent(location.origin)}" allow="autoplay; encrypted-media" title="Muziek"></iframe>`;
    ytFrame = box.querySelector('iframe');
    ytFrame.onload = () => { ytReady = true; ytQVol = null; try { ytFrame.contentWindow.postMessage(JSON.stringify({ event: 'listening' }), '*'); } catch {} syncQVolume(); };
  } else if (a.seq !== ytSeq && ytReady) {
    ytSeq = a.seq;
    const end = q.audioEnd || 0;
    if (a.state === 'playing') { if (a.restart || (end > start && ytTime >= end - 0.3)) ytCmd('seekTo', [start, true]); ytCmd('playVideo'); }
    else if (a.state === 'paused') ytCmd('pauseVideo');
    else { ytCmd('pauseVideo'); ytCmd('seekTo', [start, true]); }
  }
  box.classList.toggle('show', a.state !== 'stopped');
  document.body.classList.toggle('playing', a.state === 'playing');
}
