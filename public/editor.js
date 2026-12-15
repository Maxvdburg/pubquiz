// Gedeelde vragen-editor voor /beheer en /redactie.
// Elke vraag wordt los opgeslagen, zodat meerdere mensen tegelijk kunnen werken zonder elkaars werk te overschrijven.
import { esc, LETTERS, OPTION_COLORS } from '/common.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const uid = () => Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
const clone = (o) => JSON.parse(JSON.stringify(o));
const TYPE_NAMES = { open: 'Open vraag', mc: 'Meerkeuze', estimate: 'Schatting', duo: 'Twee antwoorden', older: 'Wie is ouder?' };
const MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const fmtDate = (d) => { const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(d || ''); return !m ? '' : m[3] ? `${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}` : m[2] ? `${MONTHS[+m[2] - 1]} ${m[1]}` : m[1]; };
// wie is ouder: B is een collega, of een tweede nummer
const rivalOf = (q) => q.vs === 'song'
  ? { name: q.song2?.title || '', date: q.song2?.date || '', what: 'het tweede nummer' }
  : { name: q.person?.name || '', date: q.person?.birthdate || '', what: 'de collega' };
const dateKey = (d) => { const [y, m = '07', dd = '01'] = String(d || '').split('-'); return `${y}-${m}-${dd}`; };
const validSongDate = (d) => /^\d{4}(-\d{2}(-\d{2})?)?$/.test(String(d || '').trim());
const ago = (t) => { if (!t) return ''; const s = (Date.now() - t) / 1000; return s < 60 ? 'zojuist' : s < 3600 ? `${Math.round(s / 60)} min geleden` : s < 86400 ? `${Math.round(s / 3600)} uur geleden` : new Date(t).toLocaleDateString('nl-NL'); };

export function isComplete(q) {
  if (q.type === 'older') { const b = rivalOf(q); return !!(q.song?.title && validSongDate(q.song?.date) && b.name && (q.vs === 'song' ? validSongDate(b.date) : b.date)); }
  if (!String(q.text || '').trim()) return false;
  if (q.type === 'mc') return (q.options || []).filter(Boolean).length >= 2;
  if (q.type === 'open') return (q.answers || []).filter(Boolean).length > 0;
  if (q.type === 'duo') return (q.answers || []).filter(Boolean).length > 0 && (q.answers2 || []).filter(Boolean).length > 0;
  return true;
}

function newQuestion(type = 'open') {
  const q = { id: uid(), type, text: '', points: 1, time: 30, draft: false };
  return withType(q, type);
}
function withType(q, type) {
  q.type = type;
  if (type === 'mc' && !q.options) { q.options = ['', '', '', '']; q.correct = 0; q.time = 20; }
  if ((type === 'open' || type === 'duo') && !q.answers) q.answers = [];
  if (type === 'duo' && !q.answers2) q.answers2 = [];
  if (type === 'estimate' && q.number === undefined) { q.number = 0; q.unit = ''; }
  if (type === 'older') {
    q.song ||= { title: '', artist: '', date: '' };
    q.person ||= { name: '', birthdate: '', photo: '' };
    q.song2 ||= { title: '', artist: '', date: '' };
    q.vs ||= 'person';
    if (!q.text) q.text = 'Wie is ouder?';
    q.time = q.time || 20;
  }
  return q;
}

function summary(q) {
  if (q.type === 'older') {
    const s = q.song?.title ? `${q.song.title}${q.song.artist ? ' – ' + q.song.artist : ''}` : 'nummer?';
    const b = rivalOf(q);
    return `${esc(s)} <span class="vs">of</span> ${b.name ? esc(b.name) : `<i>${q.vs === 'song' ? 'tweede nummer?' : 'tegenspeler?'}</i>`}`;
  }
  return esc(q.text || '(nog geen vraagtekst)') + (q.rebus ? ` <span class="rebusSum">${esc(q.rebus)}</span>` : '');
}
function answerSummary(q) {
  if (q.type === 'mc') return q.options?.[q.correct] ? `${LETTERS[q.correct]}: ${q.options[q.correct]}` : '';
  if (q.type === 'open') return (q.answers || [])[0] || '';
  if (q.type === 'duo') return [(q.answers || [])[0], (q.answers2 || [])[0]].filter(Boolean).join(' + ');
  if (q.type === 'estimate') return `${q.number ?? ''} ${q.unit || ''}`;
  if (q.type === 'older') {
    const b = rivalOf(q);
    if (!q.song?.date || !b.date) return '';
    const songOlder = dateKey(q.song.date) <= dateKey(b.date);
    return `${songOlder ? q.song.title : b.name} (${fmtDate(songOlder ? q.song.date : b.date)})`;
  }
  return '';
}

// ---------- afbeeldingen verkleinen en uploaden ----------
async function shrinkImage(file, max = 640) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
  const s = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise(res => c.toBlob(res, 'image/jpeg', 0.86));
}
async function upload(blob, pin, name) {
  const r = await fetch(`/api/media?pin=${encodeURIComponent(pin)}&name=${encodeURIComponent(name || '')}`, {
    method: 'POST', headers: { 'Content-Type': blob.type || 'application/octet-stream' }, body: blob,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Uploaden mislukt');
  return j.url;
}

export function mountEditor(root, { send, getPin, toast, role }) {
  let quiz = null, demo = [];
  // persoonsvraag: zelfde tekst als de server maakt
  const whoText = (q) => {
    const kind = q.sex === 'v' ? 'vrouwelijke ' : q.sex === 'm' ? 'mannelijke ' : '';
    const hide = quiz?.hideGroupLabels || [];
    return `Welke ${kind}collega zoeken we?${q.group && !hide.includes(q.group) ? ` (${q.group})` : ''}`;
  };
  const groupNames = () => [...new Set((quiz?.rounds || []).flatMap(r => r.questions.map(x => x.group)).filter(Boolean))];
  const open = new Map();    // qid -> { draft, roundId, baseUpdatedAt, isNew }
  const roundEdits = new Map(); // roundId -> draft meta
  const collapsed = new Set();

  root.innerHTML = `<div class="edWrap"></div>`;
  const wrap = $('.edWrap', root);

  function sendEdit(m) { if (!send({ t: 'edit', ...m })) toast('Geen verbinding, probeer het zo opnieuw'); }

  function setQuiz(q, by, demoRounds) {
    quiz = q;
    if (demoRounds) demo = demoRounds;
    render();
  }

  function findQ(qid) {
    for (const r of quiz.rounds) { const q = r.questions.find(x => x.id === qid); if (q) return { q, r }; }
    return null;
  }

  function render() {
    if (!quiz) return;
    const scroll = window.scrollY;
    const missing = demo.filter(d => !quiz.rounds.some(r => r.id === d.id));
    // bestaande startrondes waar in de basisset nieuwe vragen bij zijn gekomen
    const allIds = new Set(quiz.rounds.flatMap(r => r.questions.map(q => q.id)));
    const grow = demo.map(d => ({ d, n: (d.qids || []).filter(id => !allIds.has(id)).length }))
      .filter(x => x.n && quiz.rounds.some(r => r.id === x.d.id));
    wrap.innerHTML = quiz.rounds.map((r, ri) => roundHtml(r, ri)).join('') +
      `<div class="addq"><button class="btn addRound">+ Nieuwe ronde</button>
       ${missing.length ? `<span>of een startronde toevoegen:</span>${missing.map(d => `<button class="btn sm" data-demo="${d.id}">+ ${esc(d.title)} (${d.count})</button>`).join('')}` : ''}</div>
       ${grow.length ? `<div class="addq"><span>Nieuwe vragen uit de basisset (wat je al hebt ingevuld blijft staan):</span>${grow.map(({ d, n }) => `<button class="btn sm" data-demo="${d.id}">+ ${n} ${n === 1 ? 'vraag' : 'vragen'} bij ${esc(d.title)}</button>`).join('')}</div>` : ''}`;
    bind();
    window.scrollTo(0, scroll);
  }

  function roundHtml(r, ri) {
    const meta = roundEdits.get(r.id);
    const playable = r.questions.filter(q => !q.draft && isComplete(q)).length;
    const newOnes = [...open.entries()].filter(([, o]) => o.isNew && o.roundId === r.id).map(([, o]) => o.draft);
    const isCol = collapsed.has(r.id);
    return `<section class="round" data-rid="${r.id}">
      <div class="rhead">
        <button class="tog" data-act="toggle" title="In-/uitklappen">${isCol ? '▸' : '▾'}</button>
        <span class="rnum">Ronde ${ri + 1}</span>
        ${meta ? `<input class="rtitle" data-rf="title" value="${esc(meta.title)}">` : `<span class="rt">${esc(r.title)}</span>`}
        <span class="rcount">${playable} van ${r.questions.length} in de quiz</span>
        <span class="acts">
          ${meta ? `<button class="btn sm primary" data-act="rsave">Opslaan</button><button class="btn sm" data-act="rcancel">Annuleren</button>`
                 : `<button class="btn sm" data-act="redit">Bewerken</button>`}
          <button class="btn sm" data-act="rup" ${ri === 0 ? 'disabled' : ''} title="Ronde omhoog">↑</button>
          <button class="btn sm" data-act="rdown" ${ri === quiz.rounds.length - 1 ? 'disabled' : ''} title="Ronde omlaag">↓</button>
          <button class="btn sm danger" data-act="rdel" title="Ronde verwijderen">✕</button>
        </span>
      </div>
      ${meta ? `<div class="rmeta"><textarea data-rf="description" placeholder="Uitleg op het intro-scherm (optioneel)">${esc(meta.description || '')}</textarea>
        <label class="chk"><input type="checkbox" data-rf="review" ${meta.review !== false ? 'checked' : ''}> Na de ronde de antwoorden bespreken</label></div>`
        : r.description ? `<div class="rdesc">${esc(r.description)}</div>` : ''}
      ${isCol ? '' : `<div class="qlist">
        ${r.questions.map((q, qi) => questionHtml(q, qi, r)).join('')}
        ${newOnes.map(d => formHtml(d, true, r)).join('')}
      </div>
      <div class="addq">
        <span>Vraag toevoegen:</span>
        ${Object.entries(TYPE_NAMES).map(([t, n]) => `<button class="btn sm" data-act="add" data-type="${t}">+ ${n}</button>`).join('')}
      </div>`}
    </section>`;
  }

  function questionHtml(q, qi, r) {
    const o = open.get(q.id);
    if (o) return formHtml(o.draft, false, r, q);
    const complete = isComplete(q);
    const status = q.draft ? '<span class="tag gray">Concept</span>' : !complete ? '<span class="tag warn">Onvolledig</span>' : '';
    const media = [q.audio ? '🎵' : '', q.youtube ? '▶️' : '', q.image || q.person?.photo ? '🖼️' : ''].join('');
    return `<div class="qrow ${q.draft || !complete ? 'off' : ''}" data-qid="${q.id}">
      <span class="qn">${qi + 1}</span>
      <span class="tag">${TYPE_NAMES[q.type]}</span>
      <div class="qtxt"><div>${summary(q)}</div>
        <div class="qans">${answerSummary(q) ? `✓ ${esc(answerSummary(q))}` : ''} ${media} ${q.updatedBy ? `<span class="by">· ${esc(q.updatedBy)}, ${ago(q.updatedAt)}</span>` : ''}</div></div>
      ${status}
      <span class="acts">
        <button class="btn sm" data-act="edit">Bewerken</button>
        <button class="btn sm" data-act="up" ${qi === 0 ? 'disabled' : ''}>↑</button>
        <button class="btn sm" data-act="down" ${qi === r.questions.length - 1 ? 'disabled' : ''}>↓</button>
        <button class="btn sm danger" data-act="del">✕</button>
      </span>
    </div>`;
  }

  function formHtml(q, isNew, r, server) {
    const changed = server && open.get(q.id)?.baseUpdatedAt !== server.updatedAt && server.updatedBy;
    let extra = '';
    if (q.type === 'mc') {
      extra = (q.options || []).map((opt, oi) => `
        <div class="optrow">
          <input type="radio" name="c_${q.id}" data-correct="${oi}" ${q.correct === oi ? 'checked' : ''} title="Juiste antwoord">
          <span class="lt" style="background:${OPTION_COLORS[oi]}">${LETTERS[oi]}</span>
          <input type="text" data-opt="${oi}" value="${esc(opt)}" placeholder="Optie ${LETTERS[oi]}">
          <button class="btn sm" data-act="delopt" data-oi="${oi}" ${q.options.length <= 2 ? 'disabled' : ''}>✕</button>
        </div>`).join('') + (q.options.length < 6 ? `<div><button class="btn sm" data-act="addopt">+ Optie</button> <span class="hint">Vink het juiste antwoord aan.</span></div>` : '');
    } else if (q.type === 'open') {
      extra = `<div class="two whoRow">
          <label class="small">Persoonsvraag (Wie zoeken we?)<select data-f="sex" data-live="1">
            <option value="" ${!q.sex ? 'selected' : ''}>Nee, gewone vraag</option>
            <option value="m" ${q.sex === 'm' ? 'selected' : ''}>Ja, een man</option>
            <option value="v" ${q.sex === 'v' ? 'selected' : ''}>Ja, een vrouw</option></select></label>
          <label class="small">Markt / team (optioneel)<input type="text" data-f="group" data-live="1" list="groupNames" value="${esc(q.group || '')}" placeholder="bv. Industry"></label>
        </div>
        <datalist id="groupNames">${groupNames().map(n => `<option value="${esc(n)}">`).join('')}</datalist>
        <label class="small">Goede antwoorden (één per regel; de eerste staat straks op het scherm). Bijna-goede antwoorden keur je live goed.${q.sex ? ' Tip: volledige naam, voornaam en achternaam elk op een regel.' : ''}
        <textarea data-f="answers" rows="3" placeholder="The Grinch&#10;Grinch">${esc((q.answers || []).join('\n'))}</textarea></label>`;
    } else if (q.type === 'duo') {
      extra = `<div class="two">
        <label class="small">Eerste antwoord (één per regel)<textarea data-f="answers" rows="3">${esc((q.answers || []).join('\n'))}</textarea></label>
        <label class="small">Tweede antwoord (één per regel)<textarea data-f="answers2" rows="3">${esc((q.answers2 || []).join('\n'))}</textarea></label></div>
        <span class="hint">Teams vullen twee velden in; volgorde maakt niet uit; punten per goed antwoord.</span>`;
    } else if (q.type === 'estimate') {
      extra = `<div class="two"><label class="small">Juiste getal<input type="number" step="any" data-f="number" value="${q.number ?? ''}"></label>
        <label class="small">Eenheid (optioneel)<input type="text" data-f="unit" value="${esc(q.unit || '')}" placeholder="bijv. km, jaar"></label></div>
        <span class="hint">Het team dat er het dichtst bij zit, krijgt de punten.</span>`;
    } else if (q.type === 'older') {
      const s = q.song || {}, p = q.person || {}, s2 = q.song2 || {}, b = rivalOf(q), vsSong = q.vs === 'song';
      const verdict = s.date && b.date ? `<div class="verdict">Antwoord: <b>${esc(dateKey(s.date) <= dateKey(b.date) ? s.title || 'nummer A' : b.name || b.what)}</b> is ouder (${fmtDate(s.date)} tegen ${fmtDate(b.date)}).</div>` : '';
      const dateHint = 'jjjj-mm-dd, of alleen jjjj-mm of jjjj';
      extra = `<label class="small">Tegenstander van het nummer<select data-f="vs">
          <option value="person" ${vsSong ? '' : 'selected'}>Een collega (geboortedatum)</option>
          <option value="song" ${vsSong ? 'selected' : ''}>Een ander nummer (releasedatum)</option></select></label>
        <div class="olderGrid">
        <fieldset><legend>🎵 ${vsSong ? 'Nummer A' : 'Het nummer'}</legend>
          <label class="small">Titel<input type="text" data-f="song.title" value="${esc(s.title || '')}"></label>
          <label class="small">Artiest<input type="text" data-f="song.artist" value="${esc(s.artist || '')}"></label>
          <label class="small">Releasedatum<input type="text" data-f="song.date" value="${esc(s.date || '')}" placeholder="${dateHint}"></label>
          <label class="chk"><input type="checkbox" data-f="showYear" ${q.showYear ? 'checked' : ''}> Jaartal al tonen bij de vraag</label>
        </fieldset>
        ${vsSong ? `<fieldset><legend>🎵 Nummer B</legend>
          <label class="small">Titel<input type="text" data-f="song2.title" value="${esc(s2.title || '')}"></label>
          <label class="small">Artiest<input type="text" data-f="song2.artist" value="${esc(s2.artist || '')}"></label>
          <label class="small">Releasedatum<input type="text" data-f="song2.date" value="${esc(s2.date || '')}" placeholder="${dateHint}"></label>
        </fieldset>` : `<fieldset><legend>👤 De tegenspeler</legend>
          <label class="small">Naam<input type="text" data-f="person.name" value="${esc(p.name || '')}" placeholder="bijv. Bastiaan"></label>
          <label class="small">Geboortedatum<input type="date" data-f="person.birthdate" value="${esc(p.birthdate || '')}"></label>
          <div class="photoRow">
            ${p.photo ? `<img class="ph" src="${esc(p.photo)}" alt="">` : '<span class="ph none">geen foto</span>'}
            <label class="btn sm">Foto kiezen<input type="file" accept="image/*" data-upload="photo" hidden></label>
            ${p.photo ? `<button class="btn sm" data-act="rmphoto">Foto weg</button>` : ''}
            <span class="upst" data-st="photo"></span>
          </div>
        </fieldset>`}</div>${verdict}`;
    }
    const mediaBlock = `<details class="media" ${q.audio || q.youtube || q.image || q.rebus ? 'open' : ''}><summary>Muziek / afbeelding / rebus ${q.audio || q.youtube ? '🎵' : ''}${q.image ? '🖼️' : ''}${q.rebus ? '🧩' : ''}</summary>
      <div class="mediaGrid">
        <div>
          <div class="small">Geluid (speelt automatisch af op het grote scherm zodra de vraag opent)</div>
          <div class="photoRow">
            <label class="btn sm">mp3 uploaden<input type="file" accept="audio/*" data-upload="audio" hidden></label>
            ${q.audio ? `<audio controls preload="none" src="${esc(q.audio)}"></audio><button class="btn sm" data-act="rmaudio">✕</button>` : ''}
            <span class="upst" data-st="audio"></span>
          </div>
          <label class="small">…of een YouTube-link<input type="text" data-f="youtube" value="${q.youtube ? 'https://youtu.be/' + esc(q.youtube) : ''}" placeholder="https://www.youtube.com/watch?v=…"></label>
          <div class="two"><label class="small">Start op seconde<input type="number" min="0" data-f="audioStart" value="${q.audioStart || 0}"></label>
          <label class="small">Stop op seconde (0 = tot het eind)<input type="number" min="0" data-f="audioEnd" value="${q.audioEnd || 0}"></label></div>
          <span class="hint">Handig bij "maak de songtekst af": laat het fragment stoppen vlak voor de regel die ze moeten aanvullen.</span>
        </div>
        <div>
          <div class="small">Afbeelding op het grote scherm (optioneel)</div>
          <div class="photoRow">
            ${q.image ? `<img class="ph wide" src="${esc(q.image)}" alt="">` : ''}
            <label class="btn sm">Afbeelding kiezen<input type="file" accept="image/*" data-upload="image" hidden></label>
            ${q.image ? `<button class="btn sm" data-act="rmimage">✕</button>` : ''}
            <span class="upst" data-st="image"></span>
          </div>
          <label class="small">Rebus of emoji's, groot in beeld (optioneel)<input type="text" data-f="rebus" value="${esc(q.rebus || '')}" placeholder="bijv. 🔴👃🦌"></label>
        </div>
      </div></details>`;
    return `<div class="qform" data-qid="${q.id}" data-new="${isNew ? 1 : 0}">
      ${changed ? `<div class="warnbar">⚠️ ${esc(server.updatedBy)} heeft deze vraag intussen aangepast. Opslaan overschrijft die wijziging. <button class="btn sm" data-act="reload">Hun versie laden</button></div>` : ''}
      <div class="frow">
        <label class="small">Soort<select data-f="type">${Object.entries(TYPE_NAMES).map(([t, n]) => `<option value="${t}" ${q.type === t ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        ${q.type === 'open' && (q.sex || q.group)
          ? `<label class="small grow">Vraag (automatisch, volgt uit man/vrouw en markt)<textarea data-f="text" rows="2" readonly class="auto">${esc(whoText(q))}</textarea></label>`
          : `<label class="small grow">Vraag${q.type === 'older' ? ' (kop op het scherm)' : ''}<textarea data-f="text" rows="2" placeholder="Vraagtekst">${esc(q.text || '')}</textarea></label>`}
        <label class="small n">Punten<input type="number" min="0" data-f="points" value="${q.points ?? 1}"></label>
        <label class="small n">Tijd (sec)<input type="number" min="0" data-f="time" value="${q.time ?? 0}" title="0 = geen timer"></label>
      </div>
      <div class="extra">${extra}</div>
      <label class="small">Toelichting bij het antwoord (optioneel, staat op het scherm bij het bespreken)<input type="text" data-f="note" value="${esc(q.note || '')}"></label>
      ${mediaBlock}
      <div class="fbar">
        <label class="chk"><input type="checkbox" data-f="draft" ${q.draft ? 'checked' : ''}> Concept (nog niet in de quiz)</label>
        ${!isComplete(q) && !q.draft ? '<span class="tag warn">Nog niet compleet: komt pas in de quiz als alles is ingevuld</span>' : ''}
        <span class="grow"></span>
        <button class="btn" data-act="cancel">Annuleren</button>
        <button class="btn primary" data-act="save">Opslaan</button>
      </div>
    </div>`;
  }

  // lees de waarden uit een formulier terug in de draft
  function readForm(f) {
    const o = open.get(f.dataset.qid);
    if (!o) return;
    const q = o.draft;
    $$('[data-f]', f).forEach(inp => {
      const k = inp.dataset.f;
      let v = inp.type === 'checkbox' ? inp.checked : inp.value;
      if (k === 'answers' || k === 'answers2') v = v.split('\n').map(s => s.trim()).filter(Boolean);
      if (['points', 'time', 'number', 'audioStart', 'audioEnd'].includes(k)) v = v === '' ? 0 : Number(v);
      if (k === 'type') return;
      if (k.includes('.')) { const [a, b] = k.split('.'); (q[a] ||= {})[b] = v; } else q[k] = v;
    });
    $$('[data-opt]', f).forEach(inp => { q.options[Number(inp.dataset.opt)] = inp.value; });
    const c = $('[data-correct]:checked', f);
    if (c) q.correct = Number(c.dataset.correct);
  }

  function bind() {
    $$('[data-demo]', wrap).forEach(b => b.onclick = () => sendEdit({ op: 'r.fromDemo', roundId: b.dataset.demo }));
    $('.addRound', wrap).onclick = () => {
      const id = uid();
      sendEdit({ op: 'r.upsert', round: { id, title: 'Nieuwe ronde', description: '', review: true } });
      roundEdits.set(id, { id, title: 'Nieuwe ronde', description: '', review: true });
    };
    $$('.round', wrap).forEach(rEl => {
      const rid = rEl.dataset.rid;
      const r = quiz.rounds.find(x => x.id === rid);
      $$('[data-rf]', rEl).forEach(inp => inp.oninput = inp.onchange = () => {
        const m = roundEdits.get(rid); if (m) m[inp.dataset.rf] = inp.type === 'checkbox' ? inp.checked : inp.value;
      });
      $$(':scope > .rhead [data-act], :scope > .addq [data-act]', rEl).forEach(b => b.onclick = () => {
        const a = b.dataset.act;
        if (a === 'toggle') { collapsed.has(rid) ? collapsed.delete(rid) : collapsed.add(rid); render(); }
        if (a === 'redit') { roundEdits.set(rid, { id: rid, title: r.title, description: r.description, review: r.review }); render(); }
        if (a === 'rcancel') { roundEdits.delete(rid); render(); }
        if (a === 'rsave') {
          const m = roundEdits.get(rid);
          $$('[data-rf]', rEl).forEach(inp => { m[inp.dataset.rf] = inp.type === 'checkbox' ? inp.checked : inp.value; });
          sendEdit({ op: 'r.upsert', round: m }); roundEdits.delete(rid);
        }
        if (a === 'rup' || a === 'rdown') sendEdit({ op: 'r.move', roundId: rid, dir: a === 'rup' ? -1 : 1 });
        if (a === 'rdel' && confirm(`Ronde "${r.title}" met ${r.questions.length} vragen verwijderen?`)) sendEdit({ op: 'r.delete', roundId: rid });
        if (a === 'add') {
          const q = newQuestion(b.dataset.type);
          open.set(q.id, { draft: q, roundId: rid, isNew: true });
          collapsed.delete(rid);
          render();
          $(`.qform[data-qid="${q.id}"] [data-f="${q.type === 'older' ? 'song.title' : 'text'}"]`, wrap)?.focus();
        }
      });
      $$('.qrow', rEl).forEach(row => {
        const qid = row.dataset.qid;
        const q = r.questions.find(x => x.id === qid);
        $$('[data-act]', row).forEach(b => b.onclick = () => {
          const a = b.dataset.act;
          if (a === 'edit') { open.set(qid, { draft: withType(clone(q), q.type), roundId: rid, baseUpdatedAt: q.updatedAt, isNew: false }); render(); }
          if (a === 'up' || a === 'down') sendEdit({ op: 'q.move', roundId: rid, qid, dir: a === 'up' ? -1 : 1 });
          if (a === 'del' && confirm('Deze vraag verwijderen?')) sendEdit({ op: 'q.delete', roundId: rid, qid });
        });
        row.querySelector('.qtxt').ondblclick = () => row.querySelector('[data-act=edit]').click();
      });
      $$('.qform', rEl).forEach(f => bindForm(f, rid));
    });
  }

  function bindForm(f, rid) {
    const qid = f.dataset.qid;
    const o = open.get(qid);
    const q = o.draft;
    // alles wat getypt wordt direct bewaren, zodat een live update van een collega niets wist
    f.addEventListener('input', () => readForm(f));
    f.addEventListener('change', () => readForm(f));
    $('[data-f=type]', f).onchange = (e) => { readForm(f); withType(q, e.target.value); render(); };
    $$('[data-live]', f).forEach(inp => inp.onchange = () => { readForm(f); q.text = (q.sex || q.group) ? whoText(q) : (q.text || ''); render(); });
    $$('[data-f="song.date"], [data-f="person.birthdate"], [data-f="person.name"], [data-f="song.title"], [data-f="song2.date"], [data-f="song2.title"], [data-f="vs"]', f).forEach(inp => inp.onchange = () => { readForm(f); render(); });
    $$('[data-act]', f).forEach(b => b.onclick = async () => {
      const a = b.dataset.act;
      readForm(f);
      if (a === 'cancel') { open.delete(qid); render(); }
      if (a === 'reload') { const s = findQ(qid); if (s) { o.draft = withType(clone(s.q), s.q.type); o.baseUpdatedAt = s.q.updatedAt; } render(); }
      if (a === 'addopt') { q.options.push(''); render(); }
      if (a === 'delopt') { const oi = Number(b.dataset.oi); q.options.splice(oi, 1); if (q.correct >= q.options.length) q.correct = 0; else if (q.correct > oi) q.correct--; render(); }
      if (a === 'rmphoto') { q.person.photo = ''; render(); }
      if (a === 'rmaudio') { q.audio = ''; render(); }
      if (a === 'rmimage') { q.image = ''; render(); }
      if (a === 'save') {
        if (q.type === 'mc') {
          // lege opties achteraan weghalen
          while (q.options.length > 2 && !q.options[q.options.length - 1]) q.options.pop();
        }
        if (q.type !== 'older' && !String(q.text || '').trim() && !q.draft && !confirm('Deze vraag heeft nog geen tekst. Toch opslaan?')) return;
        sendEdit({ op: 'q.upsert', roundId: rid, question: q });
        open.delete(qid);
      }
    });
    $$('[data-upload]', f).forEach(inp => inp.onchange = async () => {
      const file = inp.files[0];
      if (!file) return;
      const kind = inp.dataset.upload;
      const st = $(`[data-st="${kind}"]`, f);
      try {
        readForm(f);
        st.textContent = 'Uploaden…';
        const blob = kind === 'audio' ? file : await shrinkImage(file, kind === 'photo' ? 640 : 1400);
        if (kind === 'audio' && file.size > 25 * 1024 * 1024) throw new Error('Bestand is groter dan 25 MB');
        const url = await upload(blob, getPin(), file.name);
        if (kind === 'photo') q.person.photo = url;
        if (kind === 'audio') { q.audio = url; q.youtube = ''; }
        if (kind === 'image') q.image = url;
        render();
        toast('Geüpload. Vergeet niet op Opslaan te klikken.');
      } catch (e) { st.textContent = e.message; }
    });
  }

  return {
    setQuiz,
    hasOpenEdits: () => open.size > 0 || roundEdits.size > 0,
    getQuiz: () => quiz,
  };
}
