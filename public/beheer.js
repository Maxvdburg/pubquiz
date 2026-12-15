import { connect, timeLeft, esc, LETTERS, OPTION_COLORS, THEMES, qTextHtml } from '/common.js';
import { mountEditor } from '/editor.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
let S = null, conn = null, pin = '';
let doneNotified = null;

function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2200); }
const send = (m) => conn?.send(m) || toast('Geen verbinding');

// ---------- inloggen ----------
async function tryLogin(p) {
  const r = await fetch('/api/check-pin?pin=' + encodeURIComponent(p)).then(r => r.json()).catch(() => ({ ok: false }));
  loginMsg = r.message || '';
  return r.ok;
}
let loginMsg = '';
$('#loginForm').onsubmit = async (e) => {
  e.preventDefault();
  const p = $('#pin').value.trim();
  if (await tryLogin(p)) start(p);
  else $('#loginErr').textContent = loginMsg || 'Onjuiste pincode';
};
(async () => {
  const saved = localStorage.getItem('pq_pin');
  if (saved && await tryLogin(saved)) start(saved);
  else $('#pin').focus();
})();

function start(p) {
  pin = p;
  localStorage.setItem('pq_pin', p);
  $('#login').hidden = true;
  $('#app').hidden = false;
  $('#preview').src = '/scherm?preview=1';
  fitPreview();
  conn = connect({
    role: 'admin',
    params: () => ({ pin }),
    onState: (st) => { S = st; render(); },
    onMessage: (m) => { if (m.t === 'toast') toast(m.message); if (m.t === 'error') toast(m.message); if (m.t === 'quiz') editor.setQuiz(m.quiz, m.by, m.demo); },
    onStatus: (s) => { const c = $('#conn'); c.textContent = s === 'online' ? '● live' : '● verbinding kwijt…'; c.className = 'conn ' + (s === 'online' ? 'ok' : 'bad'); },
  });
}

// ---------- tabs ----------
$$('.tabs button').forEach(b => b.onclick = () => {
  $$('.tabs button').forEach(x => x.classList.toggle('on', x === b));
  $$('.tab').forEach(t => t.hidden = t.id !== 'tab-' + b.dataset.tab);
  if (b.dataset.tab === 'regie') fitPreview();
});

$('#openTest').onclick = () => window.open('/test', 'pubquizTest', 'popup,width=1600,height=960');
$('#openScreen').onclick = () => {
  window.open('/scherm', 'pubquizScherm', 'popup,width=1280,height=720');
  toast('Sleep het venster naar de videowall en druk op F voor volledig scherm');
};

function fitPreview() {
  const box = $('.preview');
  if (!box) return;
  $('#preview').style.transform = `scale(${box.clientWidth / 1280})`;
}
addEventListener('resize', fitPreview);

// ---------- regie ----------
$$('.scenes button').forEach(b => b.onclick = () => send({ t: 'scene', scene: b.dataset.scene }));
$('#nextBtn').onclick = () => send({ t: 'next' });
$('#prevBtn').onclick = () => send({ t: 'prev' });
addEventListener('keydown', (e) => {
  if ($('#tab-regie').hidden || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
  if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); send({ t: 'next' }); }
  if (e.key === 'ArrowLeft') { e.preventDefault(); send({ t: 'prev' }); }
  if (e.key === 'p' || e.key === 'P') { if (S?.timer) send({ t: 'timer', action: S.timer.running ? 'pause' : 'resume' }); }
});

const STEP_ICON = { rules: '§', intro: '▸', question: '?', review: '✓', leaderboard: '≡', final: '★' };

function render() {
  if (!S) return;
  $$('.scenes button').forEach(b => b.classList.toggle('on', b.dataset.scene === S.scene));

  // stappenlijst
  const list = $('#steps');
  const sig = JSON.stringify([S.steps.map(s => s.label), S.step, S.scene]);
  if (list.dataset.sig !== sig) {
    list.dataset.sig = sig;
    list.innerHTML = S.steps.map((s, i) => `<li data-i="${i}" class="${s.type} ${i === S.step && S.scene === 'quiz' ? 'cur' : ''} ${i < S.step ? 'done' : ''}"><span class="ic">${STEP_ICON[s.type]}</span><span>${esc(s.label)}</span></li>`).join('');
    $$('li', list).forEach(li => li.onclick = () => send({ t: 'goto', step: Number(li.dataset.i) }));
    $('li.cur', list)?.scrollIntoView({ block: 'nearest' });
  }

  renderStep();
  renderTeams();
  renderBgm();
  renderNext();
  fillSettings();
}

function nextLabel() {
  const s = S.steps[S.step];
  if (S.scene !== 'quiz') return `Quiz tonen: ${s?.label || ''}`;
  if (s.type === 'review' && !S.showAnswersMap[s.qid] && !S.revealedMap[s.qid]) return 'Toon antwoorden van de teams';
  if (s.type === 'review' && !S.revealedMap[s.qid]) return 'Toon het juiste antwoord';
  const n = S.steps[S.step + 1];
  return n ? `Volgende: ${n.label}` : 'Einde quiz';
}
function renderNext() {
  const b = $('#nextBtn');
  b.textContent = nextLabel() + ' ▶';
  b.disabled = S.scene === 'quiz' && S.step >= S.stepCount - 1;
  $('#prevBtn').disabled = S.step === 0 && S.scene === 'quiz';
}

function fmt(q, v) {
  if (v === null || v === undefined) return null;
  if (q.type === 'mc' || q.type === 'older') return `${LETTERS[v]}: ${q.options[v] ?? ''}`;
  if (Array.isArray(v)) return v;
  return String(v);
}

function whyText(q, a, i) {
  const manual = Array.isArray(a.judged) ? a.judged[i] !== null && a.judged[i] !== undefined : a.judged !== null && a.judged !== undefined;
  const by = Array.isArray(a.by) ? a.by[i] : a.by;
  if (manual) return by ? `beoordeeld door ${esc(by)}` : 'handmatig beoordeeld';
  const auto = Array.isArray(a.auto) ? a.auto[i] : a.auto;
  const near = Array.isArray(a.near) ? a.near[i] : a.near;
  if (q.type === 'open' || q.type === 'duo') return auto ? (near ? 'automatisch goed (kleine typfout)' : 'automatisch goed') : (near ? '⚠️ lijkt erop, beoordeel even' : 'automatisch fout');
  if (q.type === 'estimate') return a.correct ? 'dichtstbij' : '';
  return '';
}
function spotBtn(a) {
  const on = S.spotlight?.teamId === a.teamId;
  return `<button class="btn sm spot ${on ? 'on' : ''}" data-spot="${a.teamId}" title="${on ? 'Weghalen van het grote scherm' : 'Dit antwoord groot op het scherm zetten'}">★</button>`;
}
function judgeButtons(a, i, manual, ok) {
  return `<div class="judge">${i === 0 ? spotBtn(a) : ''}
    <button class="btn sm ok ${ok ? 'on' : ''}" data-judge="1" data-team="${a.teamId}" data-part="${i}" title="Goedkeuren">✓ Goed</button>
    <button class="btn sm no ${!ok ? 'on' : ''}" data-judge="0" data-team="${a.teamId}" data-part="${i}" title="Afkeuren">✗ Fout</button>
    ${manual ? `<button class="btn sm" data-judge="auto" data-team="${a.teamId}" data-part="${i}" title="Terug naar automatisch">↺</button>` : ''}</div>`;
}

function renderStep() {
  const card = $('#stepCard');
  const s = S.steps[S.step];
  const q = S.question;
  let html = '';
  if (S.scene !== 'quiz') {
    html += `<span class="badge">${S.scene === 'fire' ? 'Openhaard' : 'Aanmelden'}</span>
      <h2>${S.scene === 'fire' ? 'De openhaard brandt op het grote scherm' : 'Teams kunnen zich aanmelden via de QR-code'}</h2>
      <p>${S.teams.length} ${S.teams.length === 1 ? 'team' : 'teams'} aangemeld. Klaar? Klik op <b>Quiz tonen</b> of kies een stap links.</p>`;
  } else if (s.type === 'rules') {
    html += `<span class="badge">Spelregels</span><h2>De spelregels staan op het grote scherm</h2><ol>${(S.rules || []).map(r => `<li>${esc(r)}</li>`).join('')}</ol><p>Volgende stap: ronde 1.</p>`;
  } else if (s.type === 'intro') {
    html += `<span class="badge">Ronde-intro</span><h2>Ronde ${S.roundIndex + 1}: ${esc(S.round.title)}</h2><p>${esc(S.round.description)}</p><p>${S.round.count} vragen</p>`;
  } else if (s.type === 'question' || s.type === 'review') {
    const isQ = s.type === 'question';
    const typeName = { mc: 'Meerkeuze', open: 'Open vraag', estimate: 'Schattingsvraag', duo: 'Twee antwoorden', older: 'Wie is ouder?' }[q.type];
    html += `<span class="badge">${isQ ? 'Vraag' : 'Bespreken'} ${S.qIndex + 1}/${S.round.count}</span><span class="badge">${typeName}</span>`;
    if (isQ) html += S.open ? `<span class="badge green">Open voor antwoorden</span>` : `<span class="badge red">Gesloten</span>`;
    html += q.type === 'older'
      ? (q.vs === 'song'
        ? `<h2>Wie is ouder: ${esc(q.song.title)}${q.song.artist ? ` (${esc(q.song.artist)})` : ''} of ${esc(q.song2.title)}${q.song2.artist ? ` (${esc(q.song2.artist)})` : ''}?</h2>
           <div>🎵 A: ${esc(S.solution.older.songDateText)} · 🎵 B: ${esc(S.solution.older.birthdateText)}</div>`
        : `<h2>Wie is ouder: ${esc(q.song.title)}${q.song.artist ? ` (${esc(q.song.artist)})` : ''} of ${esc(q.person.name)}?</h2>
         <div>${q.person.photo ? `<img src="${esc(q.person.photo)}" style="width:44px;height:44px;border-radius:50%;object-fit:cover;vertical-align:middle;margin-right:8px">` : ''}🎵 ${esc(S.solution.older.songDateText)} · 👤 ${esc(S.solution.older.birthdateText)}</div>`)
      : `<h2 class="qt">${qTextHtml(q.text)}</h2>${q.image ? `<img class="qThumb" src="${esc(q.image)}" alt="">` : ''}`;
    if (q.type === 'mc') html += `<div>${q.options.map((o, i) => `<div>${i === S.solution.correct ? '✅' : '▫️'} <b>${LETTERS[i]}</b>: ${esc(o)}</div>`).join('')}</div>`;
    html += `<div class="sol">Juiste antwoord: <b>${esc(S.solution.label)}</b>${q.type === 'open' && S.solution.answers.length > 1 ? ` <span style="color:#7b6d89">(ook goed: ${S.solution.answers.slice(1).map(esc).join(', ')})</span>` : ''}${q.type === 'duo' ? ` <span style="color:#7b6d89">· 1e nummer ook goed: ${S.solution.answers.slice(1).map(esc).join(', ') || '–'} · 2e nummer ook goed: ${S.solution.answers2.slice(1).map(esc).join(', ') || '–'}</span>` : ''}${S.solution.note ? `<br><i>${esc(S.solution.note)}</i>` : ''}</div>`;

    if (q.audio || q.youtube) {
      const st = S.audio?.state || 'stopped';
      html += `<div class="timerRow audioRow">
        <span class="aud">${q.youtube ? '▶️ YouTube' : '🎵 Fragment'}: <b>${st === 'playing' ? 'speelt af' : st === 'paused' ? 'gepauzeerd' : 'gestopt'}</b></span>
        ${st === 'playing' ? `<button class="btn" data-audio="pause">⏸ Pauze</button>` : `<button class="btn" data-audio="play">▶ Afspelen</button>`}
        <button class="btn" data-audio="restart">⟲ Opnieuw</button>
        <button class="btn" data-audio="stop">■ Stop</button>
        <span class="qvol"><button class="btn" data-qvol="-1" title="Zachter">🔉 −</button><b>${Math.round(curQVol() * 100)}%</b><button class="btn" data-qvol="1" title="Harder">+ 🔊</button></span>
      </div>`;
    }
    if (isQ) {
      const left = timeLeft(S.timer, conn.offset);
      html += `<div class="timerRow">
        <span class="t ${left !== null && left <= 5 ? 'low' : ''}" id="adminTimer">${left === null ? '–' : left + 's'}</span>
        ${S.timer?.running ? `<button class="btn" data-timer="pause">⏸ Pauze</button>` : S.timer && S.timer.left > 0 ? `<button class="btn" data-timer="resume">▶ Hervat</button>` : `<button class="btn" data-timer="start">▶ Start timer</button>`}
        <button class="btn" data-timer="add" data-sec="15">+15 s</button>
        ${S.timer ? `<button class="btn" data-timer="stop">Timer weg</button>` : ''}
        <span style="flex:1"></span>
        ${S.open ? `<button class="btn danger" data-act="close">Antwoorden sluiten</button>` : `<button class="btn" data-act="reopen">Heropenen</button>`}
      </div>`;
    } else {
      html += `<div class="timerRow">
        <button class="btn ${S.showAnswers ? 'on' : ''}" data-act="toggleAnswers">${S.showAnswers ? 'Teamantwoorden zichtbaar' : 'Toon teamantwoorden'}</button>
        <button class="btn ${S.reveal ? 'on' : ''}" data-act="toggleReveal">${S.reveal ? 'Juiste antwoord zichtbaar' : 'Toon juiste antwoord'}</button>
      </div>`;
    }
    if (S.spotlight) html += `<div class="spotBar">★ Uitgelicht op het scherm: <b>${esc(S.spotlight.name)}</b> – ${esc(S.spotlight.text)} <button class="btn sm" data-spot="${S.spotlight.teamId}">Weghalen</button></div>`;
    const answered = S.answers.filter(a => a.value !== null).length;
    html += `<div class="progress">${answered}/${S.teams.length} teams hebben geantwoord${S.judges?.length ? ` <span class="judges">· jury online: ${S.judges.map(esc).join(', ')}</span>` : ''}${S.editors?.length ? ` <span class="judges">· redactie online: ${S.editors.map(esc).join(', ')}</span>` : ''}</div>`;
    html += `<table class="ans"><thead><tr><th>Team</th><th>Antwoord</th><th style="text-align:right">Beoordeling</th></tr></thead><tbody>${
      S.answers.map(a => {
        const v = fmt(q, a.value);
        if (Array.isArray(v)) {
          const cls = a.parts.every(Boolean) ? 'good' : a.parts.some(Boolean) ? 'half' : 'bad';
          return `<tr class="${cls}"><td>${esc(a.name)}</td><td colspan="2">${v.map((x, i) => {
            const manual = Array.isArray(a.judged) && a.judged[i] !== null && a.judged[i] !== undefined;
            const near = Array.isArray(a.near) && a.near[i] && !manual && !a.auto[i];
            return `<div class="duoLine ${near ? 'near' : ''}"><div><div class="val">${x ? esc(x) : '<span class="none">leeg</span>'}</div><div class="why">${x ? whyText(q, a, i) : ''}</div></div>${x ? judgeButtons(a, i, manual, a.parts[i]) : ''}</div>`;
          }).join('')}</td></tr>`;
        }
        const manual = a.judged !== null && a.judged !== undefined;
        const cls = v === null ? '' : (a.correct ? 'good' : 'bad') + (a.near && !manual && !a.auto ? ' near' : '');
        return `<tr class="${cls}"><td>${esc(a.name)}</td>
          <td>${v === null ? '<span class="none">nog geen antwoord</span>' : `<div class="val">${esc(v)}</div><div class="why">${whyText(q, a, 0)}</div>`}</td>
          <td>${v === null ? '' : judgeButtons(a, 0, manual, a.correct)}</td></tr>`;
      }).join('')}</tbody></table>`;
  } else if (s.type === 'leaderboard' || s.type === 'final') {
    const sorted = [...S.teams].sort((a, b) => b.total - a.total || (a.time || 0) - (b.time || 0));
    html += `<span class="badge">${s.type === 'final' ? 'Eindstand' : 'Tussenstand'}</span><h2>${s.type === 'final' ? 'Eindstand' : `Tussenstand na ronde ${S.roundIndex + 1}`}</h2>
      <p>De ranglijst staat op het grote scherm. Bonuspunten geven? Gebruik + en − bij de teams rechts.</p>
      <table class="lb">${sorted.map((t, i) => `<tr><td class="n">${i + 1}.</td><td>${esc(t.name)}</td><td class="n">${t.total}</td></tr>`).join('')}</table>`;
  }
  card.innerHTML = html;

  $$('[data-timer]', card).forEach(b => b.onclick = () => send({ t: 'timer', action: b.dataset.timer, seconds: Number(b.dataset.sec) || undefined }));
  $$('[data-judge]', card).forEach(b => b.onclick = () => send({ t: 'judge', qid: q.id, teamId: b.dataset.team, part: Number(b.dataset.part) || 0, value: b.dataset.judge === 'auto' ? null : b.dataset.judge === '1' }));
  $$('[data-audio]', card).forEach(b => b.onclick = () => send({ t: 'audio', action: b.dataset.audio }));
  $$('[data-qvol]', card).forEach(b => b.onclick = () => stepQVol(Number(b.dataset.qvol)));
  $$('[data-spot]', card).forEach(b => b.onclick = () => send({ t: 'spotlight', qid: q.id, teamId: b.dataset.spot }));
  $('[data-act=close]', card)?.addEventListener('click', () => send({ t: 'close', qid: q.id }));
  $('[data-act=reopen]', card)?.addEventListener('click', () => send({ t: 'reopen', qid: q.id }));
  $('[data-act=toggleAnswers]', card)?.addEventListener('click', () => send({ t: 'showAnswers', qid: q.id, on: !S.showAnswers }));
  $('[data-act=toggleReveal]', card)?.addEventListener('click', () => send({ t: 'reveal', qid: q.id, on: !S.reveal }));

  // melding als iedereen heeft geantwoord
  const all = S.scene === 'quiz' && s?.type === 'question' && S.teams.length > 0 && S.answered.length >= S.teams.length;
  $('#allDone').hidden = !all;
  if (all && doneNotified !== q.id) { doneNotified = q.id; ding(); }
}

setInterval(() => {
  const el = $('#adminTimer');
  if (!el || !S) return;
  const left = timeLeft(S.timer, conn.offset);
  el.textContent = left === null ? '–' : left + 's';
  el.classList.toggle('low', left !== null && left <= 5);
}, 250);

function ding() {
  try {
    const a = new AudioContext();
    [880, 1320].forEach((f, i) => {
      const o = a.createOscillator(), g = a.createGain();
      o.frequency.value = f; o.connect(g); g.connect(a.destination);
      g.gain.setValueAtTime(.0001, a.currentTime + i * .15);
      g.gain.exponentialRampToValueAtTime(.25, a.currentTime + i * .15 + .02);
      g.gain.exponentialRampToValueAtTime(.0001, a.currentTime + i * .15 + .35);
      o.start(a.currentTime + i * .15); o.stop(a.currentTime + i * .15 + .4);
    });
  } catch {}
}

// ---------- achtergrondmuziek ----------
const SRC_LABEL = { radio: '📻 Radio', youtube: '▶️ YouTube', files: "🎵 Eigen mp3's" };
function bgmSummary(m) {
  if (m.source === 'radio') return /SRGSTR08/.test(m.radio) ? 'Sky Radio Christmas' : /joe-christmas/.test(m.radio) ? 'Joe Christmas' : 'radiostream';
  if (m.source === 'youtube') return m.youtube ? 'YouTube' : 'nog geen YouTube-link';
  return m.tracks.length ? `${m.tracks.length} ${m.tracks.length === 1 ? 'nummer' : 'nummers'}` : 'nog geen nummers';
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
function renderBgm() {
  const m = S.bgm || { on: false, volume: 0.35, tracks: [], source: 'radio' };
  const ctl = $('#bgmCtl');
  const ss = soundStatus();
  const sig = JSON.stringify([m.on, m.volume, m.source, m.tracks.length, m.radio, m.youtube, ss.text]);
  if (ctl.dataset.sig !== sig) {
    ctl.dataset.sig = sig;
    ctl.innerHTML = `
      <div class="row"><button class="btn sm ${m.on ? 'on' : ''}" data-bgm="toggle">${m.on ? '🎶 Aan' : '🔇 Uit'}</button>
      ${m.source !== 'radio' ? '<button class="btn sm" data-bgm="next" title="Volgende nummer">⏭</button>' : ''}
      <input type="range" min="0.01" max="1" step="0.01" value="${m.volume}" id="bgmVol" title="Volume"><span class="volPct">${Math.round(m.volume * 100)}%</span></div>
      <div class="hint">${SRC_LABEL[m.source]}: ${esc(bgmSummary(m))} · <a href="#" id="bgmSettings">wijzigen</a></div>
      <div class="sstat ${ss.cls}">${ss.text}</div>`;
    $$('[data-bgm]', ctl).forEach(b => b.onclick = () => send({ t: 'bgm', action: b.dataset.bgm }));
    $('#bgmVol', ctl)?.addEventListener('input', (e) => { const p = $('.volPct', ctl); if (p) p.textContent = Math.round(e.target.value * 100) + '%'; });
    $('#bgmVol', ctl)?.addEventListener('change', (e) => send({ t: 'bgm', action: 'volume', value: Number(e.target.value) }));
    $('#bgmSettings', ctl).onclick = (e) => { e.preventDefault(); $('[data-tab=instellingen]').click(); };
  }
  // instellingen
  $$('input[name=bgmSrc]').forEach(r => r.checked = r.value === m.source);
  $$('.bgmPane').forEach(p => p.hidden = p.dataset.pane !== m.source);
  if (document.activeElement !== $('#bgmRadio')) $('#bgmRadio').value = m.radio || '';
  if (document.activeElement !== $('#bgmYt')) $('#bgmYt').value = m.youtube || '';
  const list = $('#bgmList');
  const lsig = JSON.stringify(m.tracks.map(t => t.id));
  if (list.dataset.sig !== lsig) {
    list.dataset.sig = lsig;
    list.innerHTML = m.tracks.length ? m.tracks.map((t, i) => `<div class="trk"><span class="n">${i + 1}.</span><span class="nm">${esc(t.name)}</span>
        <button class="btn sm" data-mv="-1" data-id="${t.id}" ${i === 0 ? 'disabled' : ''}>↑</button>
        <button class="btn sm" data-mv="1" data-id="${t.id}" ${i === m.tracks.length - 1 ? 'disabled' : ''}>↓</button>
        <button class="btn sm danger" data-rm="${t.id}">✕</button></div>`).join('')
      : '<p style="color:#7b6d89">Nog geen nummers.</p>';
    $$('[data-mv]', list).forEach(b => b.onclick = () => send({ t: 'bgm', action: 'move', id: b.dataset.id, dir: Number(b.dataset.mv) }));
    $$('[data-rm]', list).forEach(b => b.onclick = () => send({ t: 'bgm', action: 'remove', id: b.dataset.rm }));
  }
}
$$('input[name=bgmSrc]').forEach(r => r.onchange = () => send({ t: 'bgm', action: 'source', value: r.value }));
$$('[data-preset]').forEach(b => b.onclick = () => { send({ t: 'bgm', action: 'radio', value: b.dataset.preset }); toast(`Radio: ${b.textContent.trim()}`); });
$('#bgmRadioSave').onclick = () => { send({ t: 'bgm', action: 'radio', value: $('#bgmRadio').value.trim() }); toast('Stream opgeslagen'); };
$('#bgmYtSave').onclick = () => { send({ t: 'bgm', action: 'youtube', value: $('#bgmYt').value.trim() }); toast('YouTube-link opgeslagen'); };
$('#logoFile').onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const r = await fetch(`/api/media?pin=${encodeURIComponent(pin)}&name=${encodeURIComponent(f.name)}`, { method: 'POST', headers: { 'Content-Type': f.type || 'image/png' }, body: f });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'mislukt');
    send({ t: 'settings', logo: j.url });
    toast('Logo opgeslagen');
  } catch (err) { toast(`Logo: ${err.message}`); }
};
$('#logoDel').onclick = () => { send({ t: 'settings', logo: '' }); toast('Logo weggehaald'); };
$('#bgmFiles').onchange = async (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  const st = $('#bgmStatus');
  const done = [];
  for (const [i, f] of files.entries()) {
    st.textContent = `Uploaden ${i + 1}/${files.length}: ${f.name}…`;
    try {
      const r = await fetch(`/api/media?pin=${encodeURIComponent(pin)}&name=${encodeURIComponent(f.name)}`, { method: 'POST', headers: { 'Content-Type': f.type || 'audio/mpeg' }, body: f });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'mislukt');
      done.push({ url: j.url, name: f.name.replace(/\.[^.]+$/, '') });
    } catch (err) { toast(`${f.name}: ${err.message}`); }
  }
  if (done.length) send({ t: 'bgm', action: 'add', tracks: done });
  st.textContent = done.length ? `${done.length} ${done.length === 1 ? 'nummer' : 'nummers'} toegevoegd` : '';
};

function renderTeams() {
  $('#teamCount').textContent = `(${S.teams.length})`;
  const box = $('#teams');
  const answered = new Set(S.answered || []);
  const showAns = S.scene === 'quiz' && S.stepType === 'question';
  box.innerHTML = S.teams.length ? S.teams.map(t => `
    <div class="team">
      <span class="dot ${t.online ? 'on' : ''}" title="${t.online ? 'online' : 'offline'}"></span>
      <span class="nm" data-rename="${t.id}" title="Klik om te hernoemen">${showAns && answered.has(t.id) ? '✓ ' : ''}${esc(t.name)}</span>
      <span class="sc">${t.total}</span>
      <span class="acts">
        <button class="btn sm" data-bonus="1" data-team="${t.id}" title="Bonuspunt">+</button>
        <button class="btn sm" data-bonus="-1" data-team="${t.id}" title="Punt eraf">−</button>
        <button class="btn sm danger" data-remove="${t.id}" title="Team verwijderen">✕</button>
      </span>
    </div>`).join('') : '<div class="empty">Nog geen teams. Zet het scherm op QR-code / aanmelden.</div>';
  $$('[data-bonus]', box).forEach(b => b.onclick = () => send({ t: 'bonus', teamId: b.dataset.team, delta: Number(b.dataset.bonus) }));
  $$('[data-remove]', box).forEach(b => b.onclick = () => {
    const t = S.teams.find(x => x.id === b.dataset.remove);
    if (confirm(`Team "${t?.name}" verwijderen? Hun antwoorden worden ook gewist.`)) send({ t: 'removeTeam', teamId: b.dataset.remove });
  });
  $$('[data-rename]', box).forEach(el => el.onclick = () => {
    const t = S.teams.find(x => x.id === el.dataset.rename);
    const name = prompt('Nieuwe teamnaam', t?.name || '');
    if (name) send({ t: 'renameTeam', teamId: t.id, name });
  });
}

// ---------- instellingen ----------
let settingsFilled = false;
function fillSettings() {
  if (!settingsFilled) {
    $('#setTitle').value = S.title; $('#setSubtitle').value = S.subtitle;
    $('#setVideo').value = S.fireVideo; $('#setSnow').checked = S.snow;
    $('#setJuryPin').value = S.juryPin || '';
    $('#setEditorPin').value = S.editorPin || '';
    $('#editorLink').textContent = location.origin + '/redactie';
    $('#juryLink').textContent = location.origin + '/jury';
    settingsFilled = true;
  }
  renderGroups();
  const th = $('#themes');
  $('#logoPrev').hidden = !S.logo; if (S.logo) $('#logoPrev').src = S.logo; $('#logoDel').hidden = !S.logo;
  if (th.dataset.cur !== S.theme + '|' + S.logo) {
    th.dataset.cur = S.theme + '|' + S.logo;
    th.innerHTML = Object.entries(THEMES).map(([id, label]) => `
      <button class="themeTile ${id === S.theme ? 'on' : ''}" data-pick="${id}" type="button">
        <div class="sw" data-theme="${id}"><span class="t">${esc(S.title || 'Pubquiz')}</span>
          <span class="dots"><i style="background:var(--opt0)"></i><i style="background:var(--opt1)"></i><i style="background:var(--opt2)"></i><i style="background:var(--opt3)"></i></span>
          ${S.logo ? `<img class="custom" src="${esc(S.logo)}" alt="">` : ''}</div>
        <span class="nm">${esc(label)}</span>${id === S.theme ? '<span class="cur">✓ actief</span>' : ''}</button>`).join('');
    $$('[data-pick]', th).forEach(b => b.onclick = () => { send({ t: 'settings', theme: b.dataset.pick }); toast(`Thema: ${THEMES[b.dataset.pick]}`); });
  }
}
$('#saveSettings').onclick = () => {
  send({ t: 'settings', title: $('#setTitle').value, subtitle: $('#setSubtitle').value, fireVideo: $('#setVideo').value.trim(), snow: $('#setSnow').checked });
  toast('Instellingen opgeslagen');
};
$('#saveJury').onclick = () => { send({ t: 'settings', juryPin: $('#setJuryPin').value.trim() }); toast($('#setJuryPin').value.trim() ? 'Jury-pincode opgeslagen' : 'Jury uitgeschakeld'); };
$('#copyJury').onclick = () => navigator.clipboard?.writeText(location.origin + '/jury').then(() => toast('Link gekopieerd'));
$('#saveEditor').onclick = () => { send({ t: 'settings', editorPin: $('#setEditorPin').value.trim() }); toast($('#setEditorPin').value.trim() ? 'Redactie-pincode opgeslagen' : 'Redactie uitgeschakeld'); };
$('#copyEditor').onclick = () => navigator.clipboard?.writeText(location.origin + '/redactie').then(() => toast('Link gekopieerd'));
$('#resetGame').onclick = () => { if (confirm('Alle antwoorden en scores wissen? Teams en vragen blijven staan.')) send({ t: 'resetGame' }); };
$('#resetAll').onclick = () => { if (confirm('Echt alles wissen, inclusief alle teams? Teams moeten zich daarna opnieuw aanmelden.')) send({ t: 'resetGame', teams: true }); };

// ---------- vragen-editor (gedeeld met /redactie) ----------
const editor = mountEditor($('#editor'), { send, getPin: () => pin, toast, role: 'admin' });
addEventListener('beforeunload', (e) => { if (editor.hasOpenEdits()) { e.preventDefault(); e.returnValue = ''; } });
$('#exportQuiz').onclick = () => {
  const blob = new Blob([JSON.stringify(editor.getQuiz(), null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'pubquiz-vragen.json'; a.click();
};
$('#importQuiz').onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (!Array.isArray(data.rounds)) throw new Error();
    if (confirm(`Alle huidige vragen vervangen door ${data.rounds.length} rondes uit "${f.name}"?`)) send({ t: 'saveQuiz', quiz: data });
  } catch { toast('Dit is geen geldig vragenbestand'); }
  e.target.value = '';
};
$('#loadDemo').onclick = () => { if (confirm('Alle huidige vragen vervangen door de startvragen?')) send({ t: 'loadDemo' }); };

// volume van de muziekfragmenten (stappen van 5%; snel klikken telt door, ook voor de server terugmeldt)
let qVolLocal = null, qVolTimer;
function curQVol() { return qVolLocal ?? S.qVolume ?? 1; }
function stepQVol(dir) {
  const v = Math.round(Math.max(0.05, Math.min(1, curQVol() + dir * 0.05)) * 100) / 100;
  qVolLocal = v; clearTimeout(qVolTimer); qVolTimer = setTimeout(() => { qVolLocal = null; render(); }, 1500);
  send({ t: 'qvolume', value: v });
  render();
}

// groepen (markten bij Wie zoeken we?) aan/uit
function renderGroups() {
  const card = $('#groupCard');
  const list = S.groups || [];
  card.hidden = !list.length;
  const sig = JSON.stringify(list);
  if (!list.length || card.dataset.sig === sig) return;
  card.dataset.sig = sig;
  card.innerHTML = `<h3>Markt achter de vraag (${esc(list[0].round || 'Wie zoeken we?')})</h3>
    <p>Aan: "Welke mannelijke collega zoeken we? <b>(Finance)</b>". Uit: zonder markt erachter. De vragen zelf doen altijd mee.</p>
    <div class="groupList">${list.map(g => `<label class="grp ${g.on ? 'on' : ''}"><input type="checkbox" data-group="${esc(g.name)}" ${g.on ? 'checked' : ''}>
      <span class="sw"></span><b>${esc(g.name)}</b><span class="hint">${g.count} ${g.count === 1 ? 'vraag' : 'vragen'}</span></label>`).join('')}</div>`;
  $$('[data-group]', card).forEach(i => i.onchange = () => send({ t: 'groups', group: i.dataset.group, on: i.checked }));
}
