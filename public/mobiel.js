// Mobiel beheer: dezelfde bediening als /beheer, maar dan voor je telefoon.
import { ROOM, connect, timeLeft, esc, LETTERS, qTextHtml } from '/common.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const PIN_KEY = ROOM ? 'pq_pin_test' : 'pq_pin';
let S = null, conn = null, pin = '', view = 'nu', filter = 'all', doneNotified = null;

function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2200); }
const send = (m) => conn?.send(m) || toast('Geen verbinding');
const buzz = (ms = 15) => { try { navigator.vibrate?.(ms); } catch {} };

// ---------- inloggen ----------
// in de testkamer mag ook de redactie-pincode
const check = (p) => fetch(`/api/check-pin?${ROOM ? 'role=editor&' : ''}pin=${encodeURIComponent(p)}`).then(r => r.json()).then(r => r.ok).catch(() => false);
$('#loginForm').onsubmit = async (e) => {
  e.preventDefault();
  const p = $('#pin').value.trim();
  if (await check(p)) start(p); else $('#loginErr').textContent = 'Onjuiste pincode';
};
(async () => {
  const saved = localStorage.getItem(PIN_KEY);
  if (saved && await check(saved)) start(saved); else $('#pin').focus();
})();

function start(p) {
  pin = p;
  try { localStorage.setItem(PIN_KEY, p); } catch {}
  $('#login').hidden = true;
  $('#app').hidden = false;
  $('#testBadge').hidden = !ROOM;
  conn = connect({
    role: 'admin',
    params: () => ({ pin }),
    onState: (st) => { S = st; render(); },
    onMessage: (m) => { if (m.t === 'toast' || m.t === 'error') toast(m.message); },
    onStatus: (s) => { const c = $('#conn'); c.className = 'conn' + (s === 'online' ? '' : ' bad'); c.title = s; },
  });
}

// ---------- navigatie ----------
$$('.scenes button').forEach(b => b.onclick = () => { buzz(); send({ t: 'scene', scene: b.dataset.scene }); });
$('#nextBtn').onclick = () => { buzz(); send({ t: 'next' }); };
$('#prevBtn').onclick = () => { buzz(); send({ t: 'prev' }); };
$$('.bottom .tabs button').forEach(b => b.onclick = () => {
  view = b.dataset.view;
  $$('.bottom .tabs button').forEach(x => x.classList.toggle('on', x === b));
  $$('.view').forEach(v => v.hidden = v.id !== 'v-' + view);
  render();
  scrollTo({ top: 0 });
});

function nextLabel() {
  const s = S.steps[S.step];
  if (S.scene !== 'quiz') return `Quiz tonen`;
  if (s?.type === 'review' && !S.showAnswersMap[s.qid] && !S.revealedMap[s.qid]) return 'Toon teamantwoorden';
  if (s?.type === 'review' && !S.revealedMap[s.qid]) return 'Toon juiste antwoord';
  const n = S.steps[S.step + 1];
  return n ? `${n.label}` : 'Einde quiz';
}

// ---------- render ----------
const STEP_ICON = { rules: '§', intro: '▸', question: '?', review: '✓', leaderboard: '≡', final: '★' };
const TYPE = { mc: 'Meerkeuze', open: 'Open', estimate: 'Schatten', duo: 'Twee antwoorden', older: 'Wie is ouder?' };

function render() {
  if (!S) return;
  $$('.scenes button').forEach(b => b.classList.toggle('on', b.dataset.scene === S.scene));
  const nb = $('#nextBtn');
  nb.textContent = nextLabel() + ' ▶';
  nb.disabled = S.scene === 'quiz' && S.step >= S.stepCount - 1;
  $('#prevBtn').disabled = S.step === 0 && S.scene === 'quiz';
  $('#teamCount').textContent = `(${S.teams.length})`;

  const s = S.steps[S.step];
  const q = S.question;
  const all = S.scene === 'quiz' && s?.type === 'question' && S.teams.length > 0 && S.answered.length >= S.teams.length;
  $('#allDone').hidden = !all;
  if (all && doneNotified !== q?.id) { doneNotified = q?.id; buzz([80, 60, 80]); }

  if (view === 'nu') renderNow(s, q);
  if (view === 'stappen') renderSteps();
  if (view === 'teams') renderTeams();
}


// geluidsstatus zoals het grote scherm die meldt
function soundStatus() {
  const list = S.screens || [];
  if (!list.length) return { cls: 'muted', text: 'Geen scherm-venster open' };
  if (list.some(a => a.blocked)) return { cls: 'warn', text: '⚠️ Het scherm wacht op één klik voor geluid (of sta geluid toe voor deze site)' };
  if (!S.bgm?.on) return { cls: 'muted', text: 'Achtergrondmuziek staat uit' };
  if (list.some(a => a.bg === 'error')) return { cls: 'warn', text: S.bgm.source === 'radio' ? '⚠️ De radiostream laadt niet op het scherm. Kies een andere stream of YouTube.' : '⚠️ De muziek laadt niet op het scherm' };
  if (list.some(a => a.bg === 'playing')) return { cls: 'ok', text: '✅ Speelt op het scherm' };
  return { cls: 'muted', text: '… muziek wordt geladen' };
}
function renderNow(s, q) {
  const box = $('#v-nu');
  let h = '<div class="card now">';
  if (S.scene !== 'quiz') {
    h += `<div class="badges"><span class="badge">${S.scene === 'fire' ? 'Openhaard' : 'Aanmelden'}</span></div>
      <h2>${S.scene === 'fire' ? 'De openhaard brandt' : 'Teams melden zich aan via de QR-code'}</h2>
      <p>${S.teams.length} ${S.teams.length === 1 ? 'team' : 'teams'} aangemeld.</p>
      <p style="color:#7b6d89">Volgende stap: ${esc(s?.label || '')}</p>
      ${stale() ? `<div class="sstat warn">⚠️ Er staan nog antwoorden, scores of gesloten vragen van een eerdere sessie. Begin opnieuw (hieronder), anders staat bij die vragen meteen "Tijd is om!".</div>` : ''}`;
  } else if (s.type === 'rules') {
    h += `<div class="badges"><span class="badge">Spelregels</span></div><h2>Spelregels op het grote scherm</h2><ol class="rulesList">${(S.rules || []).map(r => `<li>${esc(r)}</li>`).join('')}</ol>`;
  } else if (s.type === 'intro') {
    h += `<div class="badges"><span class="badge">Ronde-intro</span></div><h2>Ronde ${S.roundIndex + 1}: ${esc(S.round.title)}</h2><p>${esc(S.round.description)}</p><p>${S.round.count} vragen</p>`;
  } else if (s.type === 'question' || s.type === 'review') {
    const isQ = s.type === 'question';
    h += `<div class="badges"><span class="badge">${isQ ? 'Vraag' : 'Bespreken'} ${S.qIndex + 1}/${S.round.count}</span><span class="badge">${TYPE[q.type]}</span>
      ${isQ ? (S.open ? '<span class="badge green">open</span>' : '<span class="badge red">gesloten</span>') : ''}</div>`;
    if (q.type === 'older') h += `<h2>${esc(`${q.song.title} of ${q.vs === 'song' ? q.song2.title : q.person.name}?`)}</h2>`;
    else {
      // lange vragen ingeklapt, zodat de antwoorden direct in beeld staan
      const long = q.text.length > 120;
      h += `<div class="qWrap ${long && qOpen !== q.id ? 'clamp' : ''}"><h2 class="qt">${qTextHtml(q.text)}</h2></div>${q.image ? `<img class="qThumb" src="${esc(q.image)}" alt="">` : ''}
        ${long ? `<button class="linkBtn" data-act="qmore">${qOpen === q.id ? '▴ Minder' : '▾ Hele vraag'}</button>` : ''}`;
    }
    if (q.rebus) h += `<div style="font-size:34px;letter-spacing:4px">${esc(q.rebus)}</div>`;
    h += `<div class="sol">✅ <b>${esc(S.solution.label)}</b>${S.solution.note ? `<br><i>${esc(S.solution.note)}</i>` : ''}</div>`;
    if (q.audio || q.youtube) {
      const st = S.audio?.state || 'stopped';
      h += `<div class="ctrl"><span class="grow">🎵 ${st === 'playing' ? 'speelt af' : st === 'paused' ? 'gepauzeerd' : 'gestopt'}</span>
        ${st === 'playing' ? `<button class="btn sm" data-audio="pause">⏸</button>` : `<button class="btn sm" data-audio="play">▶</button>`}
        <button class="btn sm" data-audio="restart">⟲</button><button class="btn sm" data-audio="stop">■</button></div>
        <div class="volRow"><button class="btn sm" data-qvol="-1" aria-label="Fragment zachter">🔉 −</button>
          <div class="volBar"><i style="width:${Math.round(curQVol() * 100)}%"></i><b>Fragment ${Math.round(curQVol() * 100)}%</b></div>
          <button class="btn sm" data-qvol="1" aria-label="Fragment harder">+ 🔊</button></div>`;
    }
    if (isQ) {
      const left = timeLeft(S.timer, conn.offset);
      h += `<div class="ctrl"><span class="t ${left !== null && left <= 5 ? 'low' : ''}" id="mTimer">${left === null ? '–' : left + 's'}</span>
        ${S.timer?.running ? `<button class="btn sm" data-timer="pause">Pauze</button>` : S.timer && S.timer.left > 0 ? `<button class="btn sm" data-timer="resume">Hervat</button>` : `<button class="btn sm" data-timer="start">▶ Timer</button>`}
        <button class="btn sm" data-timer="add" data-sec="15">+15s</button>
        <span class="grow"></span>
        ${S.open ? `<button class="btn sm danger" data-act="close">Sluiten</button>` : `<button class="btn sm" data-act="reopen">Heropenen</button>`}</div>`;
    } else {
      h += `<div class="ctrl">
        <button class="btn sm ${S.showAnswers ? 'on' : ''} grow" data-act="toggleAnswers">Teamantwoorden</button>
        <button class="btn sm ${S.reveal ? 'on' : ''} grow" data-act="toggleReveal">Juiste antwoord</button></div>`;
    }
    if (S.spotlight) h += `<div class="spotBar"><span>★ <b>${esc(S.spotlight.name)}</b>: ${esc(S.spotlight.text)}</span><button class="btn sm" data-spot="${S.spotlight.teamId}">Weg</button></div>`;
  } else {
    const sorted = [...S.teams].sort((a, b) => b.total - a.total || (a.time || 0) - (b.time || 0));
    h += `<div class="badges"><span class="badge">${s.type === 'final' ? 'Eindstand' : 'Tussenstand'}</span></div>
      <h2>${s.type === 'final' ? 'Eindstand' : `Tussenstand na ronde ${S.roundIndex + 1}`}</h2>
      ${sorted.slice(0, 10).map((t, i) => `<div class="team"><span class="rk">${i + 1}.</span><span class="nm">${esc(t.name)}</span><span class="sc">${t.total}</span></div>`).join('')}
      ${sorted.length > 10 ? `<p style="color:#7b6d89">…en nog ${sorted.length - 10} teams (zie Teams)</p>` : ''}`;
  }
  h += '</div>';
  if (S.scene === 'quiz' && (s.type === 'question' || s.type === 'review')) h += answersHtml(q);
  const m = S.bgm;
  if (m) h += `<div class="bgmRow"><span>${m.source === 'radio' ? '📻' : '🎶'} Achtergrondmuziek</span>
    <button class="btn sm ${m.on ? 'on' : ''}" data-bgm="toggle">${m.on ? 'Aan' : 'Uit'}</button>${m.source !== 'radio' ? '<button class="btn sm" data-bgm="next">⏭</button>' : ''}</div>
    <div class="volRow"><button class="btn sm" data-vol="-1" aria-label="Zachter">🔉 −</button>
      <div class="volBar"><i style="width:${Math.round(curVol() * 100)}%"></i><b>${Math.round(curVol() * 100)}%</b></div>
      <button class="btn sm" data-vol="1" aria-label="Harder">+ 🔊</button></div>
    ${(() => { const ss = soundStatus(); return ss.cls === 'muted' ? '' : `<div class="sstat ${ss.cls}">${ss.text}</div>`; })()}`;

  if (S.scene !== 'quiz') h += groupsCard() + resetCard();
  box.innerHTML = h;
  bindReset(box);
  bindGroups(box);
  $('[data-act=qmore]', box)?.addEventListener('click', () => { qOpen = qOpen === q.id ? null : q.id; render(); });

  $$('[data-timer]', box).forEach(b => b.onclick = () => { buzz(); send({ t: 'timer', action: b.dataset.timer, seconds: Number(b.dataset.sec) || undefined }); });
  $$('[data-audio]', box).forEach(b => b.onclick = () => { buzz(); send({ t: 'audio', action: b.dataset.audio }); });
  $$('[data-qvol]', box).forEach(b => b.onclick = () => {
    buzz();
    const v = Math.round(Math.max(0.05, Math.min(1, curQVol() + Number(b.dataset.qvol) * 0.05)) * 100) / 100;
    qVolLocal = v; clearTimeout(qVolTimer); qVolTimer = setTimeout(() => { qVolLocal = null; render(); }, 1500);
    send({ t: 'qvolume', value: v });
    render();
  });
  $('[data-act=close]', box)?.addEventListener('click', () => send({ t: 'close', qid: q.id }));
  $('[data-act=reopen]', box)?.addEventListener('click', () => send({ t: 'reopen', qid: q.id }));
  $('[data-act=toggleAnswers]', box)?.addEventListener('click', () => send({ t: 'showAnswers', qid: q.id, on: !S.showAnswers }));
  $('[data-act=toggleReveal]', box)?.addEventListener('click', () => send({ t: 'reveal', qid: q.id, on: !S.reveal }));
  $$('[data-spot]', box).forEach(b => b.onclick = () => { buzz(); send({ t: 'spotlight', qid: q.id, teamId: b.dataset.spot }); });
  $$('[data-judge]', box).forEach(b => b.onclick = () => { buzz(); send({ t: 'judge', qid: q.id, teamId: b.dataset.team, part: Number(b.dataset.part) || 0, value: b.dataset.judge === 'auto' ? null : b.dataset.judge === '1' }); });
  $$('[data-filter]', box).forEach(b => b.onclick = () => { filter = b.dataset.filter; render(); });
  $$('[data-bgm]', box).forEach(b => b.onclick = () => { buzz(); send({ t: 'bgm', action: b.dataset.bgm }); });
  $$('[data-vol]', box).forEach(b => b.onclick = () => {
    buzz();
    // tot 20% in stappen van 1% (fijn regelen op zacht), daarboven 5%; snel achter elkaar tikken telt door
    const cur = Math.round(curVol() * 100), dir = Number(b.dataset.vol);
    const stepPct = (dir > 0 ? cur >= 20 : cur > 20) ? 5 : 1;
    const v = Math.max(1, Math.min(100, cur + dir * stepPct)) / 100;
    volLocal = v; clearTimeout(volTimer); volTimer = setTimeout(() => { volLocal = null; render(); }, 1500);
    send({ t: 'bgm', action: 'volume', value: v });
    render();
  });
}
let volLocal = null, volTimer, qOpen = null, qVolLocal = null, qVolTimer;
const curQVol = () => qVolLocal ?? S.qVolume ?? 1;
const curVol = () => volLocal ?? S.bgm?.volume ?? 0.35;

function fmt(q, v) {
  if (v === null || v === undefined) return null;
  if (q.type === 'mc' || q.type === 'older') return `${LETTERS[v]}: ${q.options[v] ?? ''}`;
  if (Array.isArray(v)) return v;
  return String(v);
}
const isManual = (j, i) => Array.isArray(j) ? j[i] !== null && j[i] !== undefined : j !== null && j !== undefined;

function answersHtml(q) {
  const list = S.answers || [];
  const answered = list.filter(a => a.value !== null);
  const judgeable = ['open', 'duo', 'estimate'].includes(q.type);
  const needsLook = (a) => a.value !== null && (Array.isArray(a.near) ? a.near.some((n, i) => n && !a.auto[i] && !isManual(a.judged, i)) : a.near && !a.auto && !isManual(a.judged, 0));
  const shown = filter === 'look' ? list.filter(needsLook) : filter === 'wrong' ? answered.filter(a => !a.correct) : list;
  let h = `<div class="progress"><span>${answered.length}/${S.teams.length} geantwoord</span>
    ${judgeable ? `<span class="filter">
      <button class="btn sm ${filter === 'all' ? 'on' : ''}" data-filter="all">Alle</button>
      <button class="btn sm ${filter === 'look' ? 'on' : ''}" data-filter="look">⚠️ ${list.filter(needsLook).length}</button>
      <button class="btn sm ${filter === 'wrong' ? 'on' : ''}" data-filter="wrong">Fout</button></span>` : ''}</div>
    <div class="bar"><div style="width:${S.teams.length ? answered.length / S.teams.length * 100 : 0}%"></div></div><div class="ans">`;
  // teams zonder antwoord samen in één regel, zodat de antwoorden bovenaan staan
  const waiting = shown.filter(a => a.value === null);
  const withAns = shown.filter(a => a.value !== null);
  h += withAns.map(a => {
    const v = fmt(q, a.value);
    const spot = `<button class="btn sm spot ${S.spotlight?.teamId === a.teamId ? 'on' : ''}" data-spot="${a.teamId}" title="Uitlichten">★</button>`;
    if (v === null) return `<div class="a none"><div class="nm">${esc(a.name)}</div><div class="why">nog geen antwoord</div></div>`;
    if (Array.isArray(v)) {
      const cls = a.parts.every(Boolean) ? 'good' : a.parts.some(Boolean) ? 'near' : 'bad';
      return `<div class="a ${cls}"><div class="nm">${esc(a.name)}</div>${v.map((x, i) => `<div class="part"><div class="val">${x ? esc(x) : '<span class="why">leeg</span>'}</div>
        ${x ? `<div class="row">${i === 0 ? spot : ''}${judgeBtns(a, i, a.parts[i])}</div>` : ''}</div>`).join('')}</div>`;
    }
    const near = a.near && !a.auto && !isManual(a.judged, 0);
    return `<div class="a one ${a.correct ? 'good' : 'bad'} ${near ? 'near' : ''}"><div class="txt"><div class="nm">${esc(a.name)}</div><div class="val">${esc(v)}</div>
      ${near ? '<div class="why">⚠️ lijkt erop, beoordeel even</div>' : ''}</div>
      <div class="row">${spot}${judgeBtns(a, 0, a.correct)}</div></div>`;
  }).join('');
  if (waiting.length) h += `<div class="a none"><div class="nm">Nog geen antwoord (${waiting.length})</div><div class="why">${waiting.map(a => esc(a.name)).join(' · ')}</div></div>`;
  if (!withAns.length && !waiting.length) h += '<div class="empty">Niets te tonen</div>';
  return h + '</div>';
}
function judgeBtns(a, i, ok) {
  return `<button class="btn sm ok ${ok ? 'on' : ''}" data-judge="1" data-team="${a.teamId}" data-part="${i}" aria-label="Goed">✓</button>
    <button class="btn sm no ${!ok ? 'on' : ''}" data-judge="0" data-team="${a.teamId}" data-part="${i}" aria-label="Fout">✗</button>
    ${isManual(a.judged, i) ? `<button class="btn sm" data-judge="auto" data-team="${a.teamId}" data-part="${i}" style="flex:0 0 46px">↺</button>` : ''}`;
}

// opnieuw beginnen: alles van eerdere (test)sessies wissen, zodat elke vraag weer met een volle timer start
function stale() {
  return (S.closedCount || 0) > 0 || (S.answerCount || 0) > 0 || S.teams.some(t => t.total);
}
function resetCard() {
  return `<div class="card resetCard"><h3>🔄 Opnieuw beginnen</h3>
    <p>Wist alle antwoorden, scores, timers en gesloten vragen, en zet de quiz terug op de openhaard. Vragen, thema en muziek blijven staan.</p>
    <button class="btn danger" data-reset="all">Alles wissen, ook de teams</button>
    <button class="btn" data-reset="keep">Alleen antwoorden en scores wissen</button>
    <div class="hint">Voor de echte quiz: kies "alles wissen" en laat de teams zich daarna aanmelden.</div></div>`;
}
let resetArm = null, resetArmTimer;
function bindReset(box) {
  $$('[data-reset]', box).forEach(b => {
    if (resetArm === b.dataset.reset) { b.textContent = 'Zeker weten? Tik nog een keer'; b.classList.add('armed'); }
    b.onclick = () => {
      buzz();
      const kind = b.dataset.reset;
      if (resetArm !== kind) { resetArm = kind; clearTimeout(resetArmTimer); resetArmTimer = setTimeout(() => { resetArm = null; render(); }, 4000); render(); return; }
      resetArm = null; clearTimeout(resetArmTimer);
      send({ t: 'resetGame', teams: kind === 'all' });
      buzz([60, 40, 60]);
    };
  });
}
// markten bij Wie zoeken we? aan/uit
function groupsCard() {
  const list = S.groups || [];
  if (!list.length) return '';
  return `<div class="card groupsCard"><h3>🗂️ Markt achter de vraag</h3>
    ${list.map(g => `<button class="grpRow ${g.on ? 'on' : ''}" data-group="${esc(g.name)}" data-on="${g.on ? 0 : 1}"><span class="sw"></span><b>${esc(g.name)}</b><span class="cnt">${g.count} ${g.count === 1 ? 'vraag' : 'vragen'}</span></button>`).join('')}
    <div class="hint">Aan: "Welke mannelijke collega zoeken we? (Finance)". Uit: zonder markt erachter. De vragen doen altijd mee.</div></div>`;
}
function bindGroups(box) {
  $$('[data-group]', box).forEach(b => b.onclick = () => { buzz(); send({ t: 'groups', group: b.dataset.group, on: b.dataset.on === '1' }); });
}
function renderSteps() {
  const list = $('#steps');
  const sig = JSON.stringify([S.steps.map(s => s.label), S.step, S.scene]);
  if (list.dataset.sig === sig) return;
  list.dataset.sig = sig;
  list.innerHTML = S.steps.map((s, i) => `<li data-i="${i}" class="${s.type} ${i === S.step && S.scene === 'quiz' ? 'cur' : ''} ${i < S.step ? 'done' : ''}"><span class="ic">${STEP_ICON[s.type]}</span><span>${esc(s.label)}</span></li>`).join('');
  $$('li', list).forEach(li => li.onclick = () => { if (confirm(`Naar "${S.steps[li.dataset.i].label}"?`)) { send({ t: 'goto', step: Number(li.dataset.i) }); buzz(); } });
  $('li.cur', list)?.scrollIntoView({ block: 'center' });
}

function renderTeams() {
  const box = $('#teams');
  const sorted = [...S.teams].sort((a, b) => b.total - a.total || (a.time || 0) - (b.time || 0));
  box.innerHTML = sorted.length ? sorted.map((t, i) => `<div class="team"><span class="dot ${t.online ? 'on' : ''}"></span><span class="rk">${i + 1}.</span>
      <span class="nm">${esc(t.name)}</span><span class="sc">${t.total}</span>
      <button class="btn sm" data-bonus="1" data-team="${t.id}">+</button><button class="btn sm" data-bonus="-1" data-team="${t.id}">−</button></div>`).join('')
    : '<div class="empty">Nog geen teams aangemeld</div>';
  box.innerHTML += groupsCard() + resetCard();
  bindReset(box);
  bindGroups(box);
  $$('[data-bonus]', box).forEach(b => b.onclick = () => { buzz(); send({ t: 'bonus', teamId: b.dataset.team, delta: Number(b.dataset.bonus) }); });
}

setInterval(() => {
  const el = $('#mTimer');
  if (!el || !S) return;
  const left = timeLeft(S.timer, conn.offset);
  el.textContent = left === null ? '–' : left + 's';
  el.classList.toggle('low', left !== null && left <= 5);
}, 250);
