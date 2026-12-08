(function () {
  'use strict';
  const P = window.Plan, VER = window.APP_VERSION || '?';
  const KEY = 'koalendario.state.v1';
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const COLORS = ['#E5594F', '#4F7CAC', '#C98A2E', '#8B6BB0', '#3F9A8C', '#D2689A'];
  const SWATCHES = ['#E5594F', '#E58A3C', '#C98A2E', '#8DA83C', '#4E8A66', '#3F9A8C', '#4F7CAC', '#6B6FC4', '#8B6BB0', '#D2689A'];
  const KINDS = () => state.settings.kinds;
  const kind = id => KINDS().find(k => k.id === id) || { id: id, name: 'Altro', c: '#7A8F83' };
  const ICONS = {
    oggi: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5"/>',
    cal: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    esami: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3V4z"/><path d="M5 17a3 3 0 0 1 3-3h11"/>',
    idee: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.8.8 1 1.5 1 2.5h6c0-1 .2-1.7 1-2.5A6 6 0 0 0 12 3z"/>',
    opz: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>'
  };
  const TABS = [['oggi', 'Oggi'], ['cal', 'Calendario'], ['esami', 'Esami'], ['idee', 'Idee'], ['opz', 'Opzioni']];

  function load() {
    try { const raw = localStorage.getItem(KEY); if (raw) return P.migrate(JSON.parse(raw)); } catch (e) {}
    return P.migrate(P.defaultState());
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} }

  let state = load();
  state.tutorial = state.tutorial || {};
  state.usage = state.usage || { opens: 0, first: Date.now(), last: 0, screens: {}, actions: {} };
  state.usage.opens++; state.usage.last = Date.now();
  let view = 'oggi', ctx = null, openedSess = null, slotsCache = [], currentSheet = null, ideaType = 'funzione';
  let calMonth = P.ds(new Date()).slice(0, 7), selDay = P.ds(new Date());

  /* testi non ancora salvati: non si perdono cambiando scheda o app, né chiudendo per sbaglio una finestra */
  let ideaDraft = '', formDirty = false;
  const unsaved = () => formDirty && !!currentSheet && ['event', 'examform', 'kinds'].indexOf(currentSheet.type) >= 0;

  function tip(k, title, text) {
    if (state.tutorial[k]) return '';
    return '<div class="tip"><b>' + esc(title) + '</b><p>' + esc(text) + '</p><button data-act="tipOk" data-k="' + k + '">Ho capito</button></div>';
  }
  const isDone = (id, d) => !!(state.evDone && state.evDone[id + '|' + d]);
  function setDone(id, d, v) { state.evDone = state.evDone || {}; if (v) state.evDone[id + '|' + d] = true; else delete state.evDone[id + '|' + d]; }
  const examById = id => state.exams.find(e => e.id === id);

  /* ---------- elementi comuni ---------- */
  function dayItems(d) {
    const items = [];
    P.eventsOn(state, d).forEach(e => items.push({ t: 'ev', start: e.start, ev: e.ev, d: d }));
    ctx.plan.sessions.filter(x => x.date === d).forEach(x => items.push({ t: 'ses', start: x.start, s: x }));
    state.exams.filter(e => e.date === d).forEach(e => items.push({ t: 'ex', start: -1, ex: e }));
    return items.sort((a, b) => a.start - b.start);
  }
  function itemHTML(it) {
    if (it.t === 'ex') {
      return '<button class="row exam" data-act="openExam" data-id="' + it.ex.id + '"><span class="bar" style="background:' + it.ex.color + '"></span><span class="main"><b>Esame: ' + esc(it.ex.name) + '</b><small>Giorno dell\'esame</small></span></button>';
    }
    if (it.t === 'ev') {
      const e = it.ev;
      const tm = e.allDay ? '<span class="time">Tutto<small>il giorno</small></span>' : '<span class="time">' + e.start + '<small>' + e.end + '</small></span>';
      const dn = isDone(e.id, it.d);
      return '<div class="row' + (dn ? ' done' : '') + '" role="button" tabindex="0" data-act="editEvent" data-id="' + e.id + '" data-d="' + it.d + '">' + tm + '<span class="bar" style="background:' + kind(e.kind).c + '"></span><span class="main"><b>' + esc(e.title) + '</b><small>' + esc(kind(e.kind).name) + (e.repeat && e.repeat !== 'none' ? ' · si ripete' : '') + (dn ? ' · fatto ✓' : '') + '</small></span><button class="chk' + (dn ? ' on' : '') + '" data-act="evDone" data-id="' + e.id + '" data-d="' + it.d + '" aria-label="' + (dn ? 'Togli «fatto»' : 'Segna come fatto') + '">' + (dn ? '✓' : '') + '</button></div>';
    }
    const s = it.s, u = ctx.plan.units[s.unitKey], ex = u && examById(u.examId);
    if (!u) return '';
    const lab = { proposed: 'Proposta', accepted: 'Confermata', done: 'Fatto ✓' }[s.status];
    const dn = s.status === 'done';
    return '<div class="row ses ' + s.status + '" role="button" tabindex="0" data-act="openSession" data-sid="' + s.id + '"><span class="time">' + P.ts(s.start) + '<small>' + P.ts(s.end) + '</small></span><span class="bar" style="background:' + (ex ? ex.color : '') + '"></span><span class="main"><b>' + esc(P.unitLabel(u)) + '</b><small>' + esc(ex ? ex.name : '') + ' · ' + P.hm(s.end - s.start) + '</small><span class="pill">' + lab + '</span></span><button class="chk' + (dn ? ' on' : '') + '" data-act="sesChk" data-sid="' + s.id + '" aria-label="' + (dn ? 'Togli «fatto»' : 'Segna come fatto') + '">' + (dn ? '✓' : '') + '</button></div>';
  }
  function examCard(ex) {
    const pr = P.examProgress(state, ex), left = P.diffDays(ctx.today, ex.date);
    const nxt = ctx.plan.sessions.find(x => { const u = ctx.plan.units[x.unitKey]; return u && u.examId === ex.id && x.status !== 'done' && (x.date > ctx.today || (x.date === ctx.today && x.end > ctx.nowMin)); });
    const when = left < 0 ? 'passato' : left === 0 ? 'oggi' : left === 1 ? 'domani' : 'tra ' + left + ' giorni';
    return '<button class="card" style="display:block;width:100%;text-align:left" data-act="openExam" data-id="' + ex.id + '"><span class="dot" style="background:' + ex.color + '"></span><b>' + esc(ex.name) + '</b> <small>· ' + P.fmtDay(ex.date) + ' (' + when + ')</small><div class="prog"><i style="width:' + pr.pct + '%"></i></div><small>' + pr.pct + '% completato' + (nxt ? ' · prossima sessione ' + P.fmtDay(nxt.date) + ' alle ' + P.ts(nxt.start) : '') + '</small></button>';
  }

  function remindersHTML() {
    const rs = state.reminders;
    let h = '<h2>Promemoria</h2>' + tip('t_promemoria', 'I tuoi promemoria', 'Scrivi una cosa per volta. Cerchio = fatta, testo = correggi, ✕ = togli. Restano solo su questo telefono.');
    rs.forEach(r => {
      h += '<div class="row rem' + (r.done ? ' done' : '') + '"><button class="chk' + (r.done ? ' on' : '') + '" data-act="remToggle" data-id="' + r.id + '" aria-label="' + (r.done ? 'Togli «fatto»' : 'Segna come fatto') + '">' + (r.done ? '✓' : '') + '</button><span class="main" role="button" tabindex="0" data-act="remEdit" data-id="' + r.id + '"><b>' + esc(r.text) + '</b></span><button class="remx" data-act="remDel" data-id="' + r.id + '" aria-label="Togli">✕</button></div>';
    });
    if (!rs.length) h += '<div class="empty-note" style="padding:8px">Nessun promemoria.</div>';
    h += '<div class="remadd"><input id="rem-text" placeholder="Scrivi un promemoria…" enterkeyhint="done" autocomplete="off" maxlength="500"><button data-act="remAdd">Aggiungi</button></div>';
    if (rs.some(r => r.done)) h += '<button class="block" data-act="remClear">Togli quelli fatti</button>';
    return h;
  }

  /* ---------- schermate ---------- */
  function vOggi() {
    const today = ctx.today, plan = ctx.plan;
    let h = tip('t_oggi', 'Come funziona', 'Qui c\'è la tua giornata. Tocca il cerchio per segnare una cosa come fatta; tocca la riga per accettarla o spostarla. Il bordo tratteggiato è una proposta dell\'app.');
    h = '<div class="welcome">Benvenuta, koala organizzata 🐨</div>' + h + '<h1>' + P.fullDay(today) + '</h1>';
    state.notices.forEach(n => { h += '<div class="notice"><span>' + esc(n.text) + '</span><button data-act="dismiss" data-id="' + n.id + '" aria-label="Chiudi">✕</button></div>'; });
    plan.warnings.forEach(w => {
      const ex = examById(w.examId);
      if (ex) h += '<div class="warn"><span>Per «' + esc(ex.name) + '» mancano circa ' + P.hm(w.missing) + ' di studio prima dell\'esame. Libera qualche giornata o riduci gli argomenti.</span></div>';
    });
    const items = dayItems(today);
    h += '<h2>Oggi</h2>';
    h += items.length ? items.map(itemHTML).join('') : '<div class="empty-note">' + (state.exams.length ? 'Niente in programma per oggi.' : 'Niente in programma. Inizia aggiungendo un esame nella scheda Esami.') + '</div>';
    h += '<button class="pri block" data-act="addEvent" data-d="' + today + '">+ Aggiungi appuntamento</button>';
    h += remindersHTML();
    const up = state.exams.filter(e => e.date >= today).sort((a, b) => a.date.localeCompare(b.date));
    if (up.length) { h += '<h2>I tuoi esami</h2>' + up.map(examCard).join(''); }
    return h;
  }
  function vCal() {
    const parts = calMonth.split('-').map(Number), y = parts[0], m = parts[1];
    const first = y + '-' + P.pad(m) + '-01', lead = P.wd(first), dim = new Date(y, m, 0).getDate();
    let h = tip('t_cal', 'Il calendario', 'Tocca un giorno per vederlo. Puntini: rosso = esame, verde = studio, gli altri hanno il colore del loro tipo.');
    h += '<div class="cal-head"><button data-act="calPrev" aria-label="Mese precedente">‹</button><b>' + P.MESI[m - 1] + ' ' + y + '</b><button data-act="calNext" aria-label="Mese successivo">›</button></div>';
    h += '<div class="grid">' + P.WD_SHORT.map(n => '<div class="dow">' + n + '</div>').join('');
    for (let i = 0; i < lead; i++) h += '<div class="cell empty"></div>';
    for (let d = 1; d <= dim; d++) {
      const ds = y + '-' + P.pad(m) + '-' + P.pad(d);
      const hasEx = state.exams.some(e => e.date === ds), evCols = Array.from(new Set(P.eventsOn(state, ds).map(x => kind(x.ev.kind).c))).slice(0, 3).map(cl => ({ c: cl, done: P.eventsOn(state, ds).filter(x => kind(x.ev.kind).c === cl).every(x => isDone(x.ev.id, ds)) })), hasS = ctx.plan.sessions.some(x => x.date === ds);
      h += '<button class="cell' + (ds === ctx.today ? ' today' : '') + (ds === selDay ? ' sel' : '') + '" data-act="selDay" data-d="' + ds + '"><span>' + d + '</span><i class="dots">' + (hasEx ? '<u class="dx"></u>' : '') + evCols.map(o => '<u class="de" style="background:' + o.c + (o.done ? ';opacity:.3' : '') + '"></u>').join('') + (hasS ? '<u class="ds"></u>' : '') + '</i></button>';
    }
    h += '</div><h2>' + P.fullDay(selDay) + '</h2>';
    const items = dayItems(selDay);
    h += items.length ? items.map(itemHTML).join('') : '<div class="empty-note">Niente in programma.</div>';
    h += '<button class="pri block" data-act="addEvent" data-d="' + selDay + '">+ Aggiungi appuntamento</button>';
    return h;
  }
  function vEsami() {
    let h = tip('t_esami', 'I tuoi esami', 'Aggiungi nome, data e argomenti: l\'app trova da sola quando studiarli.');
    h += '<h1>Esami</h1>';
    const up = state.exams.filter(e => e.date >= ctx.today).sort((a, b) => a.date.localeCompare(b.date));
    const past = state.exams.filter(e => e.date < ctx.today).sort((a, b) => b.date.localeCompare(a.date));
    h += up.length ? up.map(examCard).join('') : '<div class="empty-note">Nessun esame in programma.</div>';
    h += '<button class="pri block" data-act="addExam">+ Nuovo esame</button>';
    if (past.length) h += '<h2>Passati</h2>' + past.map(examCard).join('');
    return h;
  }
  function vIdee() {
    let h = tip('t_idee', 'Idee e problemi', 'Scrivi cosa vorresti, cosa cambieresti o cosa non va.');
    h += '<h1>Idee e problemi</h1>' + (getLink() ? '' : '<div class="notice"><span>Questo telefono non è ancora collegato: le tue idee restano qui finché non lo colleghi da Opzioni → Collegamento.</span></div>') + '<div class="chips" id="ideaTypes">';
    [['funzione', 'Funzione nuova'], ['cambio', 'Cambiare qualcosa'], ['problema', 'Problema']].forEach(t => { h += '<button class="chip' + (ideaType === t[0] ? ' on' : '') + '" data-act="ideaType" data-t="' + t[0] + '">' + t[1] + '</button>'; });
    h += '</div><label class="f">Scrivi qui</label><textarea id="idea-text" placeholder="Es. Vorrei vedere una vista settimanale…">' + esc(ideaDraft) + '</textarea><div id="f-err" class="err"></div><button class="pri block" data-act="ideaSend">Invia</button>';
    if (state.notes.length) {
      h += '<h2>Quello che hai scritto</h2>';
      state.notes.slice().reverse().forEach(n => {
        const d = new Date(n.ts);
        h += '<div class="card"><span class="pill">' + ({ funzione: 'Funzione nuova', cambio: 'Cambiare qualcosa', problema: 'Problema' }[n.type] || n.type) + '</span> <small>' + P.fmtDay(P.ds(d)) + '</small><p style="margin:6px 0 0;white-space:pre-wrap">' + esc(n.text) + '</p>' + replyBadge(n) + '<button class="mute" style="font-size:13px;margin-top:6px" data-act="ideaDel" data-id="' + n.id + '">Elimina</button></div>';
      });
    }
    return h;
  }
  const openDet = new Set();
  const det = (id, title, body) => '<details class="det" data-dt="' + id + '"' + (openDet.has(id) ? ' open' : '') + '><summary>' + esc(title) + '</summary>' + body + '</details>';
  document.addEventListener('toggle', e => { const d = e.target; if (d && d.dataset && d.dataset.dt) { if (d.open) openDet.add(d.dataset.dt); else openDet.delete(d.dataset.dt); } }, true);
  function vOpz() {
    const s = state.settings;
    let h = tip('t_opz', 'Le opzioni', 'Qui scegli quando e quanto studiare. Il resto è nelle voci qui sotto: toccane una per aprirla.');
    h += '<h1>Opzioni</h1><h2>Quando studi</h2><div class="card"><div class="two"><div><label class="f" style="margin-top:0">Dalle</label><input type="time" data-s="winStart" value="' + s.winStart + '"></div><div><label class="f" style="margin-top:0">Alle</label><input type="time" data-s="winEnd" value="' + s.winEnd + '"></div></div>';
    h += '<label class="f">Ore di studio al giorno, di solito</label><input type="number" inputmode="decimal" step="0.5" min="1" max="12" data-s="maxHours" value="' + s.maxHours + '">';
    h += '<label class="f">Durata di una sessione (minuti)</label><input type="number" inputmode="numeric" step="5" min="30" max="240" data-s="maxBlock" value="' + s.maxBlock + '">';
    h += '<label class="f">Giorni senza studio</label><div class="chips">' + P.WD_SHORT.map((n, i) => '<button class="chip' + (s.offDays.indexOf(i) >= 0 ? ' on' : '') + '" data-act="offDay" data-i="' + i + '">' + n + '</button>').join('') + '</div></div>';
    let dh = '<p class="mu" style="margin:0 0 8px">Lascia vuoto per usare le ore di solito, scrivi 0 per un giorno senza studio. Il lavoro non si toglie da queste ore: usa «Nei giorni di lavoro».</p>';
    ['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica'].forEach((n, i) => {
      const v = s.dayHours && typeof s.dayHours[i] === 'number' ? s.dayHours[i] : '';
      dh += '<div class="dhrow"><span>' + n + '</span><input type="number" inputmode="decimal" step="0.5" min="0" max="12" data-dh="' + i + '" placeholder="' + s.maxHours + '" value="' + v + '"><small>ore</small></div>';
    });
    dh += '<div class="dhrow"><span>Nei giorni di lavoro, al massimo</span><input type="number" inputmode="decimal" step="0.5" min="0" max="12" data-wh="1" placeholder="—" value="' + (typeof s.workHours === 'number' ? s.workHours : '') + '"><small>ore</small></div><p class="mu small">Vale nei giorni con un appuntamento di tipo «Lavoro». Vuoto = come gli altri giorni.</p>';
    h += det('ore', 'Ore giorno per giorno', dh);
    let fh = '<p class="mu">Ogni argomento passa da queste fasi, in ordine. «Si ripete» = la fase torna nei passaggi successivi.</p>';
    s.phases.forEach((p, i) => {
      fh += '<div class="phrow"><input data-ph="' + p.id + '" data-f="name" value="' + esc(p.name) + '"><div class="two" style="margin-top:8px;align-items:center"><div class="inline"><input style="width:80px" type="number" inputmode="decimal" step="0.5" min="0.5" data-ph="' + p.id + '" data-f="minPerPage" value="' + p.minPerPage + '"><small>min/pagina</small></div><div class="inline"><input type="checkbox" id="rp' + p.id + '" data-ph="' + p.id + '" data-f="repeat"' + (p.repeat ? ' checked' : '') + '><label for="rp' + p.id + '" style="font-size:14px">Si ripete</label></div></div>';
      fh += '<div class="btns" style="margin-top:8px"><button data-act="phUp" data-i="' + i + '"' + (i === 0 ? ' disabled' : '') + '>↑</button><button data-act="phDn" data-i="' + i + '"' + (i === s.phases.length - 1 ? ' disabled' : '') + '>↓</button><button class="ko" data-act="phDel" data-i="' + i + '">Togli</button></div></div>';
    });
    fh += '<button class="block" data-act="phAdd">+ Aggiungi fase</button>';
    h += det('fasi', 'Le fasi del tuo metodo', fh);
    h += det('avvisi', 'Avvisi', notifySection());
    h += det('link', 'Collegamento', linkSection());
    h += '<div class="btns"><button data-act="news">Novità</button><button data-act="resetTips">Rivedi i suggerimenti</button></div><p class="mu num" style="text-align:center;margin-top:18px">Koalendario · versione ' + esc(VER) + '</p>';
    return h;
  }

  function render() {
    const now = new Date();
    const plan = P.reconcile(state, now);
    save();
    ctx = { now: now, today: P.ds(now), nowMin: now.getHours() * 60 + now.getMinutes(), plan: plan };
    const y = window.scrollY, remDraft = $('#rem-text') ? $('#rem-text').value : '';
    const views = { oggi: vOggi, cal: vCal, esami: vEsami, idee: vIdee, opz: vOpz };
    $('#app').innerHTML = '<header class="top"><span class="logo">Koalendario</span><small class="mu num" id="ver">v' + esc(VER) + '</small><nav>' +
      TABS.map(t => '<button' + (view === t[0] ? ' class="act" aria-current="page"' : '') + ' data-act="tab" data-v="' + t[0] + '">' + t[1] + '</button>').join('') + '</nav></header><main>' + views[view]() + '</main><nav class="barra">' +
      TABS.map(t => '<button class="tab" data-act="tab" data-v="' + t[0] + '"' + (view === t[0] ? ' aria-current="page"' : '') + '><svg viewBox="0 0 24 24" aria-hidden="true">' + ICONS[t[0]] + '</svg>' + t[1] + '</button>').join('') + '</nav>';
    window.scrollTo(0, y);
    const ri = $('#rem-text'); if (ri && remDraft) ri.value = remDraft;
    writeDayCache(); updateBadge();
  }

  /* ---------- finestre ---------- */
  function openSheet(title, body, keep) {
    const el = $('#sheet'), old = el.querySelector('.pb'), st = old ? old.scrollTop : 0;
    el.innerHTML = '<div class="backdrop" data-act="closeSheet"></div><div class="panel" role="dialog"><div class="ph"><b>' + esc(title) + '</b><button data-act="closeSheet" aria-label="Chiudi">✕</button></div><div class="pb">' + body + '</div></div>';
    el.classList.add('open'); document.body.classList.add('lock');
    if (keep) el.querySelector('.pb').scrollTop = st;
  }
  function closeSheet() { const el = $('#sheet'); el.classList.remove('open'); el.innerHTML = ''; document.body.classList.remove('lock'); currentSheet = null; formDirty = false; }
  const setErr = m => { const e = $('#f-err'); if (e) e.textContent = m; };

  function eventSheet(id, date, draft, od) {
    const ev = id ? state.events.find(x => x.id === id) : null;
    const d0 = date || ctx.today;
    const e = draft || ev || { title: '', kind: 'app', date: d0, start: '10:00', end: '11:00', allDay: false, repeat: 'none', days: [P.wd(d0)], until: '' };
    const days = e.days && e.days.length ? e.days : [P.wd(e.date)];
    if (!draft) formDirty = false;
    currentSheet = { type: 'event', id: id, date: date, od: od };
    openSheet(id ? 'Modifica appuntamento' : 'Nuovo appuntamento',
      (id && od ? '<button class="' + (isDone(id, od) ? '' : 'pri ') + 'block" data-act="evDoneSheet" data-id="' + id + '" data-d="' + od + '">' + (isDone(id, od) ? 'Annulla «fatto»' : '✓ Segna come fatto') + (e.repeat && e.repeat !== 'none' ? ' (' + P.fmtDay(od) + ')' : '') + '</button>' : '') + tip('t_event2', 'Come si usa', 'Per il lavoro scegli «Ogni settimana» e i giorni: lo studio va negli altri momenti. Se copri una sessione confermata, la sposto io.') +
      '<label class="f">Titolo</label><input id="f-title" value="' + esc(e.title) + '" placeholder="Es. Dentista, Lavoro…">' +
      '<label class="f">Tipo</label><select id="f-kind" data-prev="' + esc(kind(e.kind).id) + '">' + KINDS().map(k => '<option value="' + esc(k.id) + '"' + (e.kind === k.id ? ' selected' : '') + '>' + esc(k.name) + '</option>').join('') + '<option value="__kinds">＋ Aggiungi o modifica i tipi…</option></select>' +
      '<label class="f">Data</label><input id="f-date" type="date" value="' + e.date + '">' +
      '<div class="inline" style="margin-top:12px"><input id="f-all" type="checkbox"' + (e.allDay ? ' checked' : '') + '><label for="f-all">Tutto il giorno</label></div>' +
      '<div id="f-times" class="two"' + (e.allDay ? ' hidden' : '') + '><div><label class="f">Dalle</label><input id="f-start" type="time" value="' + (e.start || '10:00') + '"></div><div><label class="f">Alle</label><input id="f-end" type="time" value="' + (e.end || '11:00') + '"></div></div>' +
      '<label class="f">Si ripete</label><select id="f-rep">' + [['none', 'Mai'], ['daily', 'Ogni giorno'], ['weekly', 'Ogni settimana'], ['monthly', 'Ogni mese']].map(r => '<option value="' + r[0] + '"' + ((e.repeat || 'none') === r[0] ? ' selected' : '') + '>' + r[1] + '</option>').join('') + '</select>' +
      '<div id="f-days"' + (e.repeat === 'weekly' ? '' : ' hidden') + '><label class="f">Nei giorni</label><div class="chips">' + P.WD_SHORT.map((n, i) => '<button type="button" class="chip' + (days.indexOf(i) >= 0 ? ' on' : '') + '" data-act="toggleDay" data-i="' + i + '">' + n + '</button>').join('') + '</div></div>' +
      '<div id="f-until"' + (e.repeat && e.repeat !== 'none' ? '' : ' hidden') + '><label class="f">Fino al (facoltativo)</label><input id="f-untilv" type="date" value="' + (e.until || '') + '"></div>' +
      '<div id="f-err" class="err"></div><div class="btns"><button class="pri" data-act="saveEvent" data-id="' + (id || '') + '">Salva</button>' + (id ? '<button class="ko" data-act="delEvent" data-id="' + id + '">Elimina</button>' : '') + '</div>');
  }
  function collectEvent() {
    const days = Array.prototype.map.call(document.querySelectorAll('#f-days .chip.on'), b => +b.dataset.i);
    const prev = $('#f-kind').dataset.prev;
    return { title: $('#f-title').value, kind: prev, date: $('#f-date').value || ctx.today, start: $('#f-start').value || '10:00', end: $('#f-end').value || '11:00', allDay: $('#f-all').checked, repeat: $('#f-rep').value, days: days, until: $('#f-untilv').value };
  }
  function kindsSheet(st, keep) {
    currentSheet = { type: 'kinds', st: st };
    let b = tip('t_kinds', 'I tipi di appuntamento', 'Ogni tipo ha il suo colore nel calendario. Cambia nome e colore, o aggiungine uno.');
    KINDS().forEach(k => {
      b += '<div class="phrow"><input data-kn="' + esc(k.id) + '" data-f="name" value="' + esc(k.name) + '"><div class="sws">' +
        SWATCHES.map(c => '<button type="button" class="sw' + (c.toLowerCase() === k.c.toLowerCase() ? ' on' : '') + '" style="background:' + c + '" data-act="kindColor" data-id="' + esc(k.id) + '" data-c="' + c + '" aria-label="Colore"></button>').join('') +
        '<input class="clr" type="color" data-kn="' + esc(k.id) + '" data-f="color" value="' + esc(k.c) + '"></div>' +
        '<div class="btns" style="margin-top:8px"><button class="ko" data-act="kindDel" data-id="' + esc(k.id) + '"' + (KINDS().length <= 1 ? ' disabled' : '') + '>Elimina</button></div></div>';
    });
    b += '<button class="block" data-act="kindAdd">+ Nuovo tipo</button><div class="btns"><button class="pri" data-act="kindsDone">Fatto</button></div>';
    openSheet('Tipi di appuntamento', b, keep);
  }
  function topicRow(t) {
    return '<div class="trow" data-tid="' + (t.id || '') + '"><input class="t-name" placeholder="Argomento" value="' + esc(t.name) + '"><input class="t-pages" type="number" inputmode="numeric" min="0" placeholder="Pag." value="' + (t.pages || '') + '"><select class="t-passes">' + [1, 2, 3, 4].map(n => '<option value="' + n + '"' + ((t.passes || 1) === n ? ' selected' : '') + '>' + n + '×</option>').join('') + '</select><button data-act="delTopicRow" aria-label="Togli">✕</button></div>';
  }
  function examForm(id) {
    const ex = id ? examById(id) : null;
    const e = ex || { name: '', date: '', topics: [], phases: null };
    formDirty = false;
    currentSheet = { type: 'examform', id: id };
    openSheet(id ? 'Modifica esame' : 'Nuovo esame',
      tip('t_examform2', 'Come si compila', 'Nome e data bastano. Gli argomenti puoi farli leggere da un file (PDF o testo) o scriverli tu. «Passaggi» = quante volte ripassi un argomento.') +
      '<label class="f">Nome dell\'esame</label><input id="f-name" value="' + esc(e.name) + '" placeholder="Es. Anatomia">' +
      '<label class="f">Data dell\'esame</label><input id="f-date" type="date" value="' + e.date + '">' +
      '<label class="f">Comincia a studiare dal (facoltativo)</label><input id="f-from" type="date" value="' + (e.startFrom || '') + '"><p class="mute" style="margin:4px 0 0;font-size:13px">Lascia vuoto per cominciare subito. Utile per un esame lontano: prima dell\'inizio l\'app non mette sessioni.</p>' +
      '<label class="f">Fasi di studio per questo esame</label><div class="chips" id="f-phases">' + state.settings.phases.map(p => '<button type="button" class="chip' + (!Array.isArray(e.phases) || e.phases.indexOf(p.id) >= 0 ? ' on' : '') + '" data-act="toggleDay" data-id="' + esc(p.id) + '">' + esc(p.name) + '</button>').join('') + '</div>' +
      '<label class="f">Hai gli appunti in un file?</label><button class="block" data-act="pickFile">Leggi gli argomenti da un file (PDF o testo)</button><input type="file" id="f-file" accept=".pdf,application/pdf,.txt,text/plain" hidden><div id="f-imp" class="imp"></div>' +
      '<label class="f">Argomenti</label><div class="trow"><small>Argomento</small><small>Pagine</small><small>Passaggi</small><span></span></div><div id="f-topics">' + (e.topics.length ? e.topics : [{ id: '', name: '', pages: '', passes: 1 }]).map(topicRow).join('') + '</div>' +
      '<button class="block" data-act="addTopicRow">+ Aggiungi argomento</button>' +
      '<label class="f">Oppure incolla un elenco (uno per riga, con le pagine alla fine)</label><textarea id="f-bulk" placeholder="Ossa 30&#10;Muscoli 45"></textarea><button class="block" data-act="bulkAdd">Aggiungi dall\'elenco</button>' +
      '<div id="f-err" class="err"></div><div class="btns"><button class="pri" data-act="saveExam" data-id="' + (id || '') + '">Salva</button></div>');
  }
  function examSheet(id, keep) {
    const ex = examById(id);
    if (!ex) return closeSheet();
    currentSheet = { type: 'exam', id: id };
    const pr = P.examProgress(state, ex), units = P.unitsForExam(state, ex), left = P.diffDays(ctx.today, ex.date);
    const warn = ctx.plan.warnings.find(w => w.examId === id);
    let b = tip('t_examdetail', 'Il piano dell\'esame', 'Tocca una fase per segnarla come fatta: il resto si ricalcola.');
    b += '<p>' + P.fullDay(ex.date) + ' · ' + (left < 0 ? 'passato' : left === 0 ? 'oggi' : left === 1 ? 'domani' : 'tra ' + left + ' giorni') + (ex.startFrom && ex.startFrom > ctx.today ? ' · lo studio comincia ' + P.fmtDay(ex.startFrom) : '') + '</p><div class="prog"><i style="width:' + pr.pct + '%"></i></div><small>' + pr.pct + '% completato · ' + P.hm(pr.done) + ' su ' + P.hm(pr.total) + '</small>';
    if (warn) b += '<div class="warn" style="margin-top:10px"><span>Mancano circa ' + P.hm(warn.missing) + ' di studio prima dell\'esame. Libera qualche giornata o riduci gli argomenti.</span></div>';
    if (!ex.topics.length) b += '<div class="empty-note">Nessun argomento: aggiungili con «Modifica».</div>';
    ex.topics.forEach(t => {
      b += '<div class="card" style="margin-top:12px"><b>' + esc(t.name) + '</b> <small>' + (t.pages ? t.pages + ' pag. · ' : '') + (t.passes || 1) + ' passagg' + ((t.passes || 1) > 1 ? 'i' : 'io') + '</small>';
      if (ex.topics.length > 1) b += '<div class="btns" style="margin-top:8px"><button data-act="topicFirst" data-ex="' + id + '" data-t="' + esc(t.id) + '">Studialo prima</button><button data-act="topicLast" data-ex="' + id + '" data-t="' + esc(t.id) + '">Salta per ora</button></div>';
      for (let p = 1; p <= (t.passes || 1); p++) {
        const us = units.filter(u => u.topicId === t.id && u.pass === p);
        if (!us.length) continue;
        if ((t.passes || 1) > 1) b += '<div class="mute" style="margin:10px 0 4px;font-size:13px">Passaggio ' + p + '</div>'; else b += '<div style="height:8px"></div>';
        b += '<div class="chips">' + us.map(u => { const done = (state.progress[u.key] || 0) >= u.minutes; return '<button class="chip' + (done ? ' on' : '') + '" data-act="toggleUnit" data-key="' + esc(u.key) + '">' + (done ? '✓ ' : '') + esc(u.phaseName) + ' · ' + P.hm(u.minutes) + '</button>'; }).join('') + '</div>';
      }
      b += '</div>';
    });
    b += '<div class="btns"><button data-act="editExam" data-id="' + id + '">Modifica</button><button class="ko" data-act="delExam" data-id="' + id + '">Elimina</button></div>';
    openSheet(ex.name, b, keep);
  }
  function sessionSheet(s) {
    const u = ctx.plan.units[s.unitKey], ex = u && examById(u.examId);
    if (!u) return;
    openedSess = Object.assign({}, s);
    currentSheet = { type: 'session' };
    const lab = { proposed: 'Proposta dell\'app', accepted: 'Confermata', done: 'Fatto ✓' }[s.status];
    let b = tip('t_session', 'Cosa puoi fare', 'Accetta = blocchi l\'orario. Fatto = conta nel progresso. Sposta = altro spazio libero.');
    b += '<div class="card"><b>' + esc(P.unitLabel(u)) + '</b><br><small>' + esc(ex ? ex.name : '') + '</small><p style="margin:8px 0 4px">' + P.fmtDay(s.date) + ' · ' + P.ts(s.start) + '–' + P.ts(s.end) + ' (' + P.hm(s.end - s.start) + ')</p><span class="pill">' + lab + '</span></div><div class="btns">';
    if (s.status === 'proposed') b += '<button class="pri" data-act="sesAccept">Accetta</button><button data-act="sesDone">Fatto</button><button data-act="sesMove">Sposta</button>';
    else if (s.status === 'accepted') b += '<button class="pri" data-act="sesDone">Fatto</button><button data-act="sesMove">Sposta</button><button data-act="sesUn">Togli conferma</button>';
    else b += '<button data-act="sesUndo">Annulla «fatto»</button>';
    b += '</div>';
    openSheet('Sessione di studio', b);
  }

  function noteOrder(r) {
    if (r) state.notices.push({ id: 'ao' + P.uid(), text: 'Hai studiato «' + r.topic.name + '» prima di «' + r.before + '»: ho riordinato i prossimi giorni del piano. La data dell\'esame non cambia.', ts: Date.now() });
  }

  function reorderTopic(el, where) {
    const r = P.moveTopic(state, el.dataset.ex, el.dataset.t, where);
    if (!r) { alert('Questo argomento è già ' + (where === 'end' ? 'per ultimo' : 'per primo') + '.'); return; }
    state.notices.push({ id: 'tp' + P.uid(), text: where === 'end'
      ? 'Ho messo «' + r.topic.name + '» alla fine: i prossimi giorni del piano ora partono dagli altri argomenti. La data dell\'esame non cambia.'
      : 'Ho messo «' + r.topic.name + '» all\'inizio: i prossimi giorni del piano sono stati riordinati. La data dell\'esame non cambia.', ts: Date.now() });
    save(); render();
    if (currentSheet && currentSheet.type === 'exam') examSheet(currentSheet.id, true);
  }

  /* ---------- azioni ---------- */
  const A = {
    tab(el) { view = el.dataset.v; state.usage.screens[view] = (state.usage.screens[view] || 0) + 1; render(); window.scrollTo(0, 0); },
    tipOk(el) { state.tutorial[el.dataset.k] = true; save(); const t = el.closest('.tip'); if (t) t.remove(); },
    news() { newsSheet(); },
    newsOk() { hideNews(); },
    dismiss(el) { state.notices = state.notices.filter(n => n.id !== el.dataset.id); render(); },
    closeSheet() { if (unsaved() && !confirm('Chiudere senza salvare?')) return; closeSheet(); },
    calPrev() { const p = calMonth.split('-').map(Number); const d = new Date(p[0], p[1] - 2, 1); calMonth = P.ds(d).slice(0, 7); render(); },
    calNext() { const p = calMonth.split('-').map(Number); const d = new Date(p[0], p[1], 1); calMonth = P.ds(d).slice(0, 7); render(); },
    selDay(el) { selDay = el.dataset.d; render(); },
    addEvent(el) { eventSheet(null, el.dataset.d); },
    editEvent(el) { eventSheet(el.dataset.id, null, null, el.dataset.d); },
    evDone(el) { setDone(el.dataset.id, el.dataset.d, !isDone(el.dataset.id, el.dataset.d)); render(); },
    evDoneSheet(el) { setDone(el.dataset.id, el.dataset.d, !isDone(el.dataset.id, el.dataset.d)); closeSheet(); render(); },
    toggleDay(el) { el.classList.toggle('on'); formDirty = true; },
    pickFile() { const f = $('#f-file'); if (f) f.click(); },
    kindColor(el) { const k = KINDS().find(x => x.id === el.dataset.id); if (k) { k.c = el.dataset.c; save(); kindsSheet(currentSheet.st, true); } },
    kindAdd() { const id = 'k' + P.uid(); KINDS().push({ id: id, name: 'Nuovo tipo', c: SWATCHES[KINDS().length % SWATCHES.length] }); currentSheet.st.added = id; save(); kindsSheet(currentSheet.st); const pb = document.querySelector('#sheet .pb'); if (pb) pb.scrollTop = pb.scrollHeight; },
    kindDel(el) {
      const id = el.dataset.id, ks = KINDS();
      if (ks.length <= 1) return;
      const used = state.events.filter(x => x.kind === id).length;
      if (!confirm(used ? 'Questo tipo è usato da ' + used + ' appuntament' + (used > 1 ? 'i' : 'o') + ': passeranno al primo tipo della lista. Eliminarlo?' : 'Eliminare questo tipo?')) return;
      const rest = ks.filter(k => k.id !== id);
      state.events.forEach(x => { if (x.kind === id) x.kind = rest[0].id; });
      state.settings.kinds = rest; save(); kindsSheet(currentSheet.st, true);
    },
    kindsDone() { const st = currentSheet.st, d = st.draft; if (st.added) d.kind = st.added; else if (!KINDS().some(k => k.id === d.kind)) d.kind = KINDS()[0].id; eventSheet(st.id, st.date, d, st.od); },
    saveEvent(el) {
      const id = el.dataset.id, title = $('#f-title').value.trim() || 'Appuntamento', date = $('#f-date').value, all = $('#f-all').checked;
      const start = $('#f-start').value, end = $('#f-end').value, rep = $('#f-rep').value, until = $('#f-untilv').value;
      if (!date) return setErr('Scegli la data.');
      if (!all && (!start || !end || P.tm(end) <= P.tm(start))) return setErr('L\'orario di fine deve essere dopo quello di inizio.');
      if (rep !== 'none' && until && until < date) return setErr('La data finale è prima di quella di inizio.');
      let days = Array.prototype.map.call(document.querySelectorAll('#f-days .chip.on'), b => +b.dataset.i);
      if (rep === 'weekly' && !days.length) days = [P.wd(date)];
      const obj = { id: id || P.uid(), title: title, kind: $('#f-kind').value, date: date, allDay: all, start: start || '00:00', end: end || '23:59', repeat: rep, days: rep === 'weekly' ? days : [], until: rep === 'none' ? '' : until };
      if (id) state.events = state.events.map(x => x.id === id ? obj : x); else state.events.push(obj);
      selDay = date; calMonth = date.slice(0, 7);
      closeSheet(); render();
    },
    delEvent(el) { if (!confirm('Eliminare questo appuntamento?')) return; state.events = state.events.filter(x => x.id !== el.dataset.id); Object.keys(state.evDone || {}).forEach(k => { if (k.indexOf(el.dataset.id + '|') === 0) delete state.evDone[k]; }); closeSheet(); render(); },
    addExam() { examForm(null); },
    editExam(el) { examForm(el.dataset.id); },
    openExam(el) { examSheet(el.dataset.id); },
    addTopicRow() { $('#f-topics').insertAdjacentHTML('beforeend', topicRow({ id: '', name: '', pages: '', passes: 1 })); },
    delTopicRow(el) { el.closest('.trow').remove(); formDirty = true; },
    bulkAdd() {
      const lines = $('#f-bulk').value.split('\n').map(l => l.trim()).filter(Boolean);
      if (!lines.length) return;
      const box = $('#f-topics');
      Array.prototype.forEach.call(box.querySelectorAll('.trow'), r => { if (!r.querySelector('.t-name').value.trim()) r.remove(); });
      lines.forEach(l => {
        const m = l.match(/^(.*?)[\s;,:\-–]*(\d+)\s*$/);
        const name = m && m[1].trim() ? m[1].trim() : l, pages = m && m[1].trim() ? +m[2] : '';
        box.insertAdjacentHTML('beforeend', topicRow({ id: '', name: name, pages: pages, passes: 1 }));
      });
      $('#f-bulk').value = '';
    },
    saveExam(el) {
      const id = el.dataset.id, name = $('#f-name').value.trim(), date = $('#f-date').value;
      if (!name) return setErr('Scrivi il nome dell\'esame.');
      if (!date) return setErr('Scegli la data dell\'esame.');
      const from = $('#f-from') ? $('#f-from').value : '';
      if (from && from >= date) return setErr('La data di inizio studio deve essere prima dell\'esame.');
      const old0 = id && examById(id);
      if (date <= ctx.today && (!old0 || old0.date !== date) && !confirm(date === ctx.today ? 'L\'esame è oggi: non preparo sessioni di studio. Salvare lo stesso?' : 'La data dell\'esame è già passata: non preparo sessioni di studio. Salvare lo stesso?')) return;
      const topics = [];
      Array.prototype.forEach.call(document.querySelectorAll('#f-topics .trow'), r => {
        const n = r.querySelector('.t-name').value.trim();
        if (!n) return;
        topics.push({ id: r.dataset.tid || P.uid(), name: n, pages: Math.max(0, parseInt(r.querySelector('.t-pages').value, 10) || 0), passes: parseInt(r.querySelector('.t-passes').value, 10) || 1 });
      });
      const selPh = Array.prototype.map.call(document.querySelectorAll('#f-phases .chip.on'), b => b.dataset.id);
      if (!selPh.length) return setErr('Scegli almeno una fase di studio.');
      const old = id && examById(id);
      const obj = { id: id || P.uid(), name: name, date: date, startFrom: from || '', color: old ? old.color : COLORS[state.exams.length % COLORS.length], topics: topics, phases: selPh.length === state.settings.phases.length ? null : selPh };
      if (id) state.exams = state.exams.map(x => x.id === id ? obj : x); else state.exams.push(obj);
      closeSheet(); render(); examSheet(obj.id);
    },
    delExam(el) {
      if (!confirm('Eliminare questo esame e il suo piano di studio?')) return;
      const id = el.dataset.id;
      state.exams = state.exams.filter(x => x.id !== id);
      Object.keys(state.progress).forEach(k => { if (k.indexOf(id + '|') === 0) delete state.progress[k]; });
      closeSheet(); render();
    },
    toggleUnit(el) {
      const u = ctx.plan.units[el.dataset.key];
      if (!u) return;
      if ((state.progress[u.key] || 0) < u.minutes) noteOrder(P.adaptOrder(state, u.key));
      P.toggleUnit(state, u); save(); render();
      if (currentSheet && currentSheet.type === 'exam') examSheet(currentSheet.id, true);
    },
    openSession(el) { const s = ctx.plan.sessions.find(x => x.id === el.dataset.sid); if (s) sessionSheet(s); },
    topicFirst(el) { reorderTopic(el, 'start'); },
    topicLast(el) { reorderTopic(el, 'end'); },
    sesChk(el) {
      const s = ctx.plan.sessions.find(x => x.id === el.dataset.sid);
      if (!s) return;
      if (s.status === 'done') P.undoDone(state, s.id); else { noteOrder(P.adaptOrder(state, s.unitKey)); P.markDone(state, s); }
      render();
    },
    sesAccept() { P.accept(state, openedSess); closeSheet(); render(); },
    sesDone() { noteOrder(P.adaptOrder(state, openedSess.unitKey)); P.markDone(state, openedSess); closeSheet(); render(); },
    sesUn() { P.unaccept(state, openedSess.id); closeSheet(); render(); },
    sesUndo() { P.undoDone(state, openedSess.id); closeSheet(); render(); },
    sesMove() {
      slotsCache = P.candidateSlots(state, openedSess, new Date(), 8);
      let b = '<p class="mute">Scegli dove spostarla:</p>';
      b += slotsCache.length ? slotsCache.map((s, i) => '<button class="slotbtn" data-act="sesPick" data-i="' + i + '"><b>' + P.fullDay(s.date) + '</b><br><small>' + P.ts(s.start) + '–' + P.ts(s.end) + '</small></button>').join('') : '<div class="empty-note">Non ci sono altri spazi liberi prima dell\'esame.</div>';
      openSheet('Sposta la sessione', b);
    },
    sesPick(el) { P.moveTo(state, openedSess, slotsCache[+el.dataset.i]); closeSheet(); render(); },
    ideaType(el) { ideaType = el.dataset.t; Array.prototype.forEach.call(document.querySelectorAll('#ideaTypes .chip'), c => c.classList.toggle('on', c === el)); },
    ideaSend() {
      const t = $('#idea-text').value.trim();
      if (!t) return setErr('Scrivi qualcosa prima di inviare.');
      state.notes.push({ id: P.uid(), type: ideaType, text: t, ts: Date.now(), status: 'nuova' });
      ideaDraft = ''; render(); sync(true);
    },
    remAdd() {
      const inp = $('#rem-text');
      if (!inp) return;
      const lines = inp.value.split('\n').map(l => l.replace(/^\s*(?:[-•*·]\s*)?/, '').trim().slice(0, 500)).filter(Boolean);
      if (!lines.length) return inp.focus();
      lines.forEach(t => state.reminders.push({ id: P.uid(), text: t, done: false, ts: Date.now() }));
      inp.value = ''; render();
      const n = $('#rem-text'); if (n) n.focus();
    },
    remToggle(el) { const r = state.reminders.find(x => x.id === el.dataset.id); if (r) { r.done = !r.done; render(); } },
    remEdit(el) {
      const r = state.reminders.find(x => x.id === el.dataset.id);
      if (!r) return;
      const t = prompt('Modifica il promemoria', r.text);
      if (t === null) return;
      const v = t.trim().slice(0, 500);
      if (v) { r.text = v; render(); }
    },
    remDel(el) { state.reminders = state.reminders.filter(x => x.id !== el.dataset.id); render(); },
    remClear() {
      const n = state.reminders.filter(x => x.done).length;
      if (!confirm('Togliere ' + (n > 1 ? 'i ' + n + ' promemoria fatti' : 'il promemoria fatto') + '?')) return;
      state.reminders = state.reminders.filter(x => !x.done); render();
    },
    ideaDel(el) { state.notes = state.notes.filter(n => n.id !== el.dataset.id); render(); sync(true); },
    async connect() {
      const name = $('#lk-name').value.trim(), key = $('#lk-key').value.trim();
      if (!name) return setErr('Scrivi un nome per questo telefono.');
      if (!key) return setErr('Incolla la chiave di accesso.');
      const slug = name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      if (!slug) return setErr('Usa lettere o numeri nel nome.');
      setErr('Collego…');
      setLink({ name: name, slug: slug, key: key, last: 0, error: '' });
      await sync(true);
      const l = getLink();
      if (l && l.error) { const m = l.error; setLink(null); return setErr(m); }
      render();
    },
    async restoreAgenda() {
      const link = getLink(); if (!link) return;
      setErr('Cerco la copia…');
      try {
        const r = await fetch('https://api.github.com/repos/' + DATA_REPO + '/contents/devices/' + link.slug + '/agenda.json?t=' + Date.now(), { headers: { Authorization: 'Bearer ' + link.key, Accept: 'application/vnd.github.raw+json' }, cache: 'no-store' });
        if (r.status === 404) return setErr('Non c’è ancora una copia per «' + link.name + '».');
        if (!r.ok) return setErr('Non riesco a leggere la copia (errore ' + r.status + ').');
        const c = await r.json();
        if (!confirm('Riprendere la copia del ' + P.fmtDay(P.ds(new Date(c.salvata))) + '? Prende il posto di quello che c’è ora su questo telefono.')) return setErr('');
        state = P.migrate(Object.assign({}, state, c.stato)); save(); render();
      } catch (e) { setErr('Non riesco a collegarmi: controlla la connessione.'); }
    },
    async syncNow() { setErr('Invio…'); await sync(true); render(); },
    disconnect() { if (!confirm('Scollegare questo telefono?')) return; setLink(null); render(); },
    offDay(el) {
      const i = +el.dataset.i, o = state.settings.offDays, k = o.indexOf(i);
      if (k >= 0) o.splice(k, 1); else o.push(i);
      el.classList.toggle('on'); save();
    },
    phAdd() { state.settings.phases.push({ id: 'ph' + P.uid(), name: 'Nuova fase', minPerPage: 2, repeat: false }); render(); },
    phDel(el) {
      if (state.settings.phases.length <= 1) return;
      const ph = state.settings.phases[+el.dataset.i];
      if (!ph) return;
      const done = Object.keys(state.progress).some(k => k.split('|')[3] === ph.id && state.progress[k] > 0);
      if (!confirm('Togliere la fase «' + ph.name + '»?' + (done ? ' Quello che hai già segnato come fatto in questa fase non verrà più contato.' : ''))) return;
      state.settings.phases.splice(+el.dataset.i, 1);
      P.migrate(state); render();
    },
    phUp(el) { const i = +el.dataset.i, a = state.settings.phases; if (i > 0) { const t = a[i]; a[i] = a[i - 1]; a[i - 1] = t; render(); } },
    phDn(el) { const i = +el.dataset.i, a = state.settings.phases; if (i < a.length - 1) { const t = a[i]; a[i] = a[i + 1]; a[i + 1] = t; render(); } },
    resetTips() { state.tutorial = {}; save(); view = 'oggi'; render(); window.scrollTo(0, 0); },
    briefOk() { state.lastBrief = ctx.today; save(); closeSheet(); },
    async pushOn() {
      const l = getLink(), n = state.settings.notify;
      pushMsg = '';
      try {
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') { pushMsg = 'Non hai dato il permesso per le notifiche.'; return render(); }
        const reg = await navigator.serviceWorker.ready;
        let sub = await reg.pushManager.getSubscription();
        if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: u8(VAPID) });
        n.on = true; n.dirty = true; save();
        const e = $('#nt-err'); if (e) e.textContent = 'Attivo…';
        if (l) await pushSave(l);
        pushMsg = 'Fatto! Domani mattina alle ' + n.hour + ':00 riceverai il riepilogo.';
      } catch (err) {
        logErr('push on ' + (err && err.message));
        pushMsg = n.on ? 'Attivata, ma non sono riuscita a salvarla: riprovo da sola alla prossima apertura.' : 'Non riesco ad attivare le notifiche su questo telefono.';
      }
      render();
    },
    async pushOff() {
      const n = state.settings.notify, l = getLink();
      n.on = false; n.dirty = true; pushMsg = ''; save();
      try { const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription(); if (sub) await sub.unsubscribe(); } catch (e) {}
      try { if (l) await pushSave(l); } catch (e) {}
      try { if (navigator.clearAppBadge) navigator.clearAppBadge(); } catch (e) {}
      render();
    },
    async pushTest() {
      try {
        const reg = await navigator.serviceWorker.ready;
        await reg.showNotification('Il tuo giorno 🐨', { body: dayText(ctx.today, ctx.plan), icon: 'icon-192.png', badge: 'icon-192.png', tag: 'prova' });
      } catch (e) { pushMsg = 'Non riesco a mostrare la notifica.'; render(); }
    }
  };
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    const f = A[el.dataset.act];
    if (f) { e.preventDefault(); state.usage.actions[el.dataset.act] = (state.usage.actions[el.dataset.act] || 0) + 1; f(el, e); }
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target && e.target.id === 'rem-text' && !e.isComposing) { e.preventDefault(); state.usage.actions.remAdd = (state.usage.actions.remAdd || 0) + 1; A.remAdd(); }
  });
  document.addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'idea-text') ideaDraft = t.value;
    else if (currentSheet && (currentSheet.type === 'event' || currentSheet.type === 'examform') && t.id !== 'f-file' && t.value !== '__kinds') formDirty = true;
  });
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset && t.dataset.s) {
      const k = t.dataset.s;
      let v = t.type === 'number' ? parseFloat(t.value) : t.value;
      if (k === 'maxHours') v = Math.min(12, Math.max(1, v || 4));
      if (k === 'maxBlock') v = Math.min(240, Math.max(30, v || 90));
      if ((k === 'winStart' || k === 'winEnd') && (!v || P.tm(k === 'winStart' ? v : state.settings.winStart) >= P.tm(k === 'winEnd' ? v : state.settings.winEnd))) { t.value = state.settings[k]; return; }
      state.settings[k] = v; save();
    } else if (t.dataset && t.dataset.dh !== undefined) {
      const i = +t.dataset.dh, v = parseFloat(String(t.value).replace(',', '.'));
      state.settings.dayHours = state.settings.dayHours || {};
      if (isNaN(v)) { delete state.settings.dayHours[i]; t.value = ''; }
      else { const c = Math.min(12, Math.max(0, v)); state.settings.dayHours[i] = c; t.value = c; }
      save();
    } else if (t.id === 'nt-hour') {
      state.settings.notify.hour = Math.min(11, Math.max(6, +t.value || 8));
      state.settings.notify.dirty = true; save();
      if (state.settings.notify.on) sync(true);
    } else if (t.dataset && t.dataset.wh) {
      const v = parseFloat(String(t.value).replace(',', '.'));
      if (isNaN(v)) { state.settings.workHours = null; t.value = ''; }
      else { const c = Math.min(12, Math.max(0, v)); state.settings.workHours = c; t.value = c; }
      save();
    } else if (t.dataset && t.dataset.ph) {
      const ph = state.settings.phases.find(p => p.id === t.dataset.ph);
      if (!ph) return;
      if (t.dataset.f === 'name') ph.name = t.value.trim() || ph.name;
      if (t.dataset.f === 'minPerPage') ph.minPerPage = Math.max(0.5, parseFloat(t.value) || 1);
      if (t.dataset.f === 'repeat') ph.repeat = t.checked;
      save();
    } else if (t.dataset && t.dataset.kn) {
      const k = KINDS().find(x => x.id === t.dataset.kn);
      if (!k) return;
      if (t.dataset.f === 'name') { k.name = t.value.trim() || k.name; save(); }
      else { k.c = t.value; save(); kindsSheet(currentSheet.st, true); }
    } else if (t.id === 'f-kind') {
      if (t.value === '__kinds') kindsSheet({ id: currentSheet.id, date: currentSheet.date, od: currentSheet.od, draft: collectEvent() });
      else t.dataset.prev = t.value;
    } else if (t.id === 'f-file') {
      const f = t.files && t.files[0]; t.value = '';
      if (f) importFile(f);
    } else if (t.id === 'f-all') {
      $('#f-times').hidden = t.checked;
    } else if (t.id === 'f-rep') {
      $('#f-days').hidden = t.value !== 'weekly';
      $('#f-until').hidden = t.value === 'none';
    }
  });

  /* ---------- argomenti da un file di appunti ---------- */
  async function importFile(file) {
    const out = $('#f-imp');
    if (!out) return;
    const say = (m, bad) => { out.textContent = m; out.className = 'imp' + (bad ? ' bad' : ''); };
    say('Leggo il file…');
    state.usage.actions.importFile = (state.usage.actions.importFile || 0) + 1;
    try {
      let r;
      if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') r = await window.Topics.readPdf(file, (i, n) => say('Leggo la pagina ' + i + ' di ' + n + '…'));
      else r = window.Topics.fromText(await file.text());
      if (!r.topics.length) return say('Non ho trovato testo da leggere in questo file.', true);
      const box = $('#f-topics');
      if (!box) return;
      Array.prototype.forEach.call(box.querySelectorAll('.trow'), row => { if (!row.querySelector('.t-name').value.trim()) row.remove(); });
      r.topics.forEach(t => box.insertAdjacentHTML('beforeend', topicRow({ id: '', name: t.name, pages: t.pages, passes: 1 })));
      formDirty = true;
      const n = r.topics.length, what = { segnalibri: 'dall\'indice del file', titoli: 'dai titoli del file' }[r.mode];
      say(what ? 'Ho trovato ' + n + ' argomenti ' + what + ' (' + r.total + ' pagine). Controlla l\'elenco qui sotto: puoi correggere i nomi, le pagine o togliere righe.' : 'Non ho trovato titoli chiari, quindi ho diviso il file in blocchi di 20 pagine (' + r.total + ' in tutto). Puoi rinominarli o cambiarli.');
      box.scrollIntoView({ block: 'nearest' });
    } catch (e) {
      const m = String(e && e.message);
      logErr('import ' + m);
      say(m === 'scansione' ? 'Questo PDF è fatto di immagini (non ha testo) e non riesco a leggerlo. Prova con un PDF in cui il testo si può selezionare.' : m === 'protetto' ? 'Questo PDF è protetto da password: toglila e riprova.' : m === 'lib' ? 'Non riesco a caricare la lettura dei PDF. Controlla la connessione e riprova.' : 'Non riesco a leggere questo file. Prova con un altro.', true);
    }
  }

  /* ---------- collegamento con l'archivio privato ---------- */
  const DATA_REPO = 'andreaguiotto02-8/koalendario-data';
  const LINK_KEY = 'koalendario.link', ERR_KEY = 'koalendario.errors';
  function getLink() { try { return JSON.parse(localStorage.getItem(LINK_KEY) || 'null'); } catch (e) { return null; } }
  function setLink(o) { try { if (o) localStorage.setItem(LINK_KEY, JSON.stringify(o)); else localStorage.removeItem(LINK_KEY); } catch (e) {} }
  function logErr(msg) {
    try {
      const a = JSON.parse(localStorage.getItem(ERR_KEY) || '[]');
      a.push({ t: new Date().toISOString(), v: VER, m: String(msg).slice(0, 300) });
      localStorage.setItem(ERR_KEY, JSON.stringify(a.slice(-20)));
    } catch (e) {}
  }
  window.addEventListener('error', e => logErr(e.message + ' @' + String(e.filename || '').split('/').pop() + ':' + e.lineno));
  window.addEventListener('unhandledrejection', e => logErr('promise: ' + (e.reason && e.reason.message || e.reason)));
  function usagePayload(link) {
    const u = state.usage, ua = navigator.userAgent;
    let topics = 0; state.exams.forEach(x => { topics += x.topics.length; });
    let errs = []; try { errs = JSON.parse(localStorage.getItem(ERR_KEY) || '[]'); } catch (e) {}
    return {
      device: link.name, platform: pushInfo().ios ? 'iOS' : /Android/.test(ua) ? 'Android' : 'altro',
      installed: !!(navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches)),
      version: VER, sentAt: new Date().toISOString(), firstOpen: new Date(u.first).toISOString(), lastOpen: new Date(u.last).toISOString(),
      opens: u.opens, screens: u.screens, actions: u.actions,
      counts: { events: state.events.length, exams: state.exams.length, topics: topics, sessionsAccepted: state.sessions.filter(x => x.status === 'accepted').length, sessionsDone: state.sessions.filter(x => x.status === 'done').length, notes: state.notes.length, reminders: state.reminders.length, phases: state.settings.phases.length },
      settings: { winStart: state.settings.winStart, winEnd: state.settings.winEnd, maxHours: state.settings.maxHours, dayHours: state.settings.dayHours, workHours: state.settings.workHours, maxBlock: state.settings.maxBlock, offDays: state.settings.offDays, notify: state.settings.notify.on ? state.settings.notify.hour : null },
      notifyPermission: window.Notification ? Notification.permission : 'nessuna',
      tipsSeen: Object.keys(state.tutorial), errors: errs
    };
  }
  const b64 = s => btoa(unescape(encodeURIComponent(s)));
  async function ghPut(link, path, obj, msg) {
    const url = 'https://api.github.com/repos/' + DATA_REPO + '/contents/' + path;
    const h = { Authorization: 'Bearer ' + link.key, Accept: 'application/vnd.github+json' };
    let sha;
    const g = await fetch(url + '?t=' + Date.now(), { headers: h, cache: 'no-store' });
    if (g.status === 200) sha = (await g.json()).sha; else if (g.status !== 404) throw { status: g.status };
    const body = { message: msg, content: b64(JSON.stringify(obj, null, 1)) };
    if (sha) body.sha = sha;
    const r = await fetch(url, { method: 'PUT', headers: Object.assign({ 'Content-Type': 'application/json' }, h), body: JSON.stringify(body) });
    if (!r.ok) throw { status: r.status };
  }
  /* copia di sicurezza dell'agenda nell'archivio privato: solo se cambiata e mai se vuota (telefono nuovo) */
  const AGENDA = ['events', 'exams', 'sessions', 'progress', 'reminders', 'evDone', 'settings'];
  async function saveAgenda(link) {
    if (!state.events.length && !state.exams.length && !state.reminders.length) return;
    const stato = {}; AGENDA.forEach(k => { if (state[k] !== undefined) stato[k] = state[k]; });
    const j = JSON.stringify(stato), ah = j.length + ':' + hash(j);
    if (link.ah === ah) return;
    await ghPut(link, 'devices/' + link.slug + '/agenda.json', { salvata: new Date().toISOString(), stato: stato }, 'Copia agenda ' + link.name);
    link.ah = ah;
  }
  let syncing = false;
  async function sync(force) {
    const link = getLink();
    if (!link || !link.key || syncing) return;
    if (!force && link.last && Date.now() - link.last < 10 * 60 * 1000) return;
    syncing = true;
    try {
      const base = 'devices/' + link.slug + '/';
      await ghPut(link, base + 'usage.json', usagePayload(link), 'Dati d\'uso ' + link.name);
      /* le note si inviano solo se sono cambiate: ogni invio fa partire la lettura automatica */
      const nj = JSON.stringify(state.notes), nh = nj.length + ':' + hash(nj);
      if (link.nh !== nh) { await ghPut(link, base + 'notes.json', { device: link.name, notes: state.notes }, 'Idee e problemi ' + link.name); link.nh = nh; }
      await saveAgenda(link);
      if (state.settings.notify.on && state.settings.notify.dirty) await pushSave(link);
      link.last = Date.now(); link.error = '';
      await fetchReplies(link);
    } catch (e) {
      const st = e && e.status;
      link.error = st === 401 ? 'La chiave non è valida o è scaduta.' : (st === 403 || st === 404) ? 'La chiave non ha accesso all\'archivio: controlla di aver scelto koalendario-data.' : !st ? 'Non riesco a collegarmi: controlla la connessione.' : 'Collegamento non riuscito (errore ' + st + ').';
    }
    setLink(link);
    syncing = false;
  }
  function hash(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; }

  /* ---------- risposte alle idee e ai problemi ---------- */
  async function fetchReplies(link) {
    try {
      const r = await fetch('https://api.github.com/repos/' + DATA_REPO + '/contents/claude/risposte.json?t=' + Date.now(), { headers: { Authorization: 'Bearer ' + link.key, Accept: 'application/vnd.github.raw+json' }, cache: 'no-store' });
      if (!r.ok) return;
      const all = await r.json();
      state.replies = state.replies || {}; state.repliesSeen = state.repliesSeen || {};
      let news = false;
      state.notes.forEach(n => {
        const x = all && all[n.id];
        if (!x || !x.frase) return;
        state.replies[n.id] = { stato: x.stato, frase: String(x.frase).slice(0, 300), ver: x.ver || '' };
        const sig = x.stato + '|' + (x.ver || '') + '|' + x.frase;
        if (state.repliesSeen[n.id] === sig) return;
        state.repliesSeen[n.id] = sig;
        const short = n.text.length > 60 ? n.text.slice(0, 57).trim() + '…' : n.text;
        const head = x.stato === 'fatto' ? '✓ ' + (n.type === 'problema' ? 'Sistemato' : 'Fatto') + (x.ver ? ' nella versione ' + x.ver : '') : x.stato === 'attesa' ? '💬 Ricevuto' : '💬 Risposta';
        state.notices.push({ id: 'rp' + n.id + hash(sig), text: head + ' — hai scritto «' + short + '»: ' + x.frase, ts: Date.now() });
        news = true;
      });
      save();
      if (news && !$('#sheet').classList.contains('open')) render();
    } catch (e) {}
  }
  function replyBadge(n) {
    const x = state.replies && state.replies[n.id];
    if (x && x.stato === 'fatto') return '<div class="reply ok"><b>✓ ' + (n.type === 'problema' ? 'Sistemato' : 'Fatto') + (x.ver ? ' · versione ' + esc(x.ver) : '') + '</b><br>' + esc(x.frase) + '</div>';
    if (x) return '<div class="reply"><b>' + (x.stato === 'attesa' ? 'Ricevuto' : 'Risposta') + '</b><br>' + esc(x.frase) + '</div>';
    const l = getLink();
    return '<div class="mute" style="font-size:13px;margin-top:6px">' + (l && l.nh && l.last >= n.ts ? 'Inviato: ti risponderò qui.' : 'Non ancora inviato.') + '</div>';
  }

  /* ---------- novità della versione ---------- */
  async function loadNews() {
    try {
      const r = await fetch('novita.json?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) return;
      const list = await r.json();
      if (!Array.isArray(list)) return;
      state.news = list.slice(0, 10).map(x => ({ ver: String(x.ver || ''), il: String(x.il || ''), cosa: (x.cosa || []).map(c => String(c).slice(0, 200)).slice(0, 6) }));
      const cur = state.news.find(x => x.ver === VER);
      if (cur && state.newsSeen !== VER) {
        /* chi apre l'app per la prima volta non riceve l'avviso: vede le novità in Opzioni */
        if (state.newsSeen || state.usage.opens > 1) {
          state.notices = state.notices.filter(n => String(n.id).indexOf('nv') !== 0);
          showNews(cur);
        }
        state.newsSeen = VER;
        save();
        if (!$('#sheet').classList.contains('open')) render();
      } else save();
    } catch (e) {}
  }
  function showNews(cur) {
    const el = $('#novita');
    if (!el) return;
    el.innerHTML = '<div class="card" role="dialog" aria-label="Novità"><h2>Novità <small class="mu num">v' + esc(cur.ver) + '</small></h2><ul>' + cur.cosa.map(c => '<li>' + esc(c) + '</li>').join('') + '</ul><button class="pri grande" data-act="newsOk">Ok, ho capito</button></div>';
    el.hidden = false;
  }
  function hideNews() { const el = $('#novita'); if (el) { el.hidden = true; el.innerHTML = ''; } }
  document.addEventListener('click', e => { if (e.target && e.target.id === 'novita') hideNews(); });
  document.addEventListener('keydown', e => { const el = $('#novita'); if (el && !el.hidden && (e.key === 'Escape' || e.key === 'Enter')) { e.preventDefault(); hideNews(); } });
  function newsSheet() {
    const list = state.news || [];
    currentSheet = { type: 'news' };
    let b = list.length ? '' : '<div class="empty-note">Le novità compariranno qui al prossimo aggiornamento.</div>';
    list.forEach(x => { b += '<div class="card"><b>Versione ' + esc(x.ver) + '</b>' + (x.il ? ' <small class="mu">· ' + P.fmtDay(x.il) + '</small>' : '') + '<ul style="margin:6px 0 0;padding-left:20px">' + x.cosa.map(c => '<li>' + esc(c) + '</li>').join('') + '</ul></div>'; });
    openSheet('Novità', b);
  }

  /* ---------- il tuo giorno: riepilogo e avvisi ---------- */
  function pushInfo() {
    const ua = navigator.userAgent;
    return {
      ios: /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1),
      standalone: !!(navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches)),
      can: 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
    };
  }
  function dayParts(d, plan) {
    const nowMin = d === ctx.today ? ctx.nowMin : -1;
    const evs = P.eventsOn(state, d).filter(e => !isDone(e.ev.id, d) && (e.ev.allDay || e.end > nowMin));
    const ses = plan.sessions.filter(x => x.date === d && x.status !== 'done' && x.end > nowMin);
    const exs = state.exams.filter(e => e.date >= d && P.diffDays(d, e.date) <= 7).sort((a, b) => a.date.localeCompare(b.date));
    const rem = state.reminders.filter(r => !r.done);
    return { evs: evs, ses: ses, exs: exs, rem: rem };
  }
  const whenEx = (d, e) => { const n = P.diffDays(d, e.date); return n === 0 ? 'oggi' : n === 1 ? 'domani' : 'tra ' + n + ' giorni'; };
  function dayText(d, plan) {
    const p = dayParts(d, plan), out = [];
    p.exs.forEach(e => out.push('Esame «' + e.name + '» ' + whenEx(d, e)));
    if (p.ses.length) { const m = p.ses.reduce((n, s) => n + s.end - s.start, 0); out.push(p.ses.length === 1 ? 'Studio alle ' + P.ts(p.ses[0].start) + ' (' + P.hm(m) + ')' : p.ses.length + ' sessioni di studio, ' + P.hm(m) + ' (la prima alle ' + P.ts(p.ses[0].start) + ')'); }
    p.evs.slice(0, 3).forEach(e => out.push(e.ev.title + (e.ev.allDay ? '' : ' alle ' + e.ev.start)));
    if (p.evs.length > 3) out.push('altri ' + (p.evs.length - 3) + ' impegni');
    if (p.rem.length) out.push(p.rem.length === 1 ? '1 promemoria da fare' : p.rem.length + ' promemoria da fare');
    return out.length ? out.join(' · ') : 'Giornata libera: niente in programma.';
  }
  /* il testo dei prossimi giorni resta sul telefono: lo legge la notifica del mattino (nessun impegno esce dal telefono) */
  let lastDayCache = '';
  function writeDayCache() {
    if (!window.caches) return;
    const days = {};
    for (let i = 0; i < 14; i++) { const d = P.addDays(ctx.today, i); days[d] = dayText(d, ctx.plan); }
    const j = JSON.stringify({ made: Date.now(), days: days });
    if (j.slice(j.indexOf('"days"')) === lastDayCache) return;
    lastDayCache = j.slice(j.indexOf('"days"'));
    caches.open('koalendario-dati').then(c => c.put(new URL('koal-giorni.json', location.href).href, new Response(j, { headers: { 'Content-Type': 'application/json' } }))).catch(() => {});
  }
  function updateBadge() {
    try {
      if (!navigator.setAppBadge || !window.Notification || Notification.permission !== 'granted') return;
      const p = dayParts(ctx.today, ctx.plan), n = p.ses.length + p.evs.filter(e => !e.ev.allDay).length;
      if (n) navigator.setAppBadge(n).catch(() => {}); else navigator.clearAppBadge().catch(() => {});
    } catch (e) {}
  }
  function briefSheet() {
    const d = ctx.today, p = dayParts(d, ctx.plan), pi = pushInfo();
    currentSheet = { type: 'brief' };
    let b = '<p style="margin-top:0"><b>' + P.fullDay(d) + '</b></p>';
    p.exs.forEach(e => { b += '<div class="warn"><span>Esame «' + esc(e.name) + '» ' + whenEx(d, e) + (e.date === d ? '. In bocca al lupo! 🍀' : '.') + '</span></div>'; });
    const rows = [];
    p.evs.forEach(e => rows.push({ m: e.ev.allDay ? -1 : e.start, h: '<span class="time">' + (e.ev.allDay ? 'Tutto<small>il giorno</small>' : e.ev.start + '<small>' + e.ev.end + '</small>') + '</span><span class="bar" style="background:' + kind(e.ev.kind).c + '"></span><span class="main"><b>' + esc(e.ev.title) + '</b><small>' + esc(kind(e.ev.kind).name) + '</small></span>' }));
    p.ses.forEach(s => { const u = ctx.plan.units[s.unitKey], ex = u && examById(u.examId); if (u) rows.push({ m: s.start, h: '<span class="time">' + P.ts(s.start) + '<small>' + P.ts(s.end) + '</small></span><span class="bar" style="background:' + (ex ? ex.color : '') + '"></span><span class="main"><b>' + esc(P.unitLabel(u)) + '</b><small>' + esc(ex ? ex.name : '') + ' · ' + P.hm(s.end - s.start) + '</small></span>' }); });
    rows.sort((a, c) => a.m - c.m);
    b += rows.length ? rows.map(r => '<div class="row">' + r.h + '</div>').join('') : '<div class="empty-note">Oggi niente in programma. Goditi la giornata! 🐨</div>';
    if (p.rem.length) b += '<h2>Da ricordare</h2>' + p.rem.slice(0, 8).map(r => '<div class="row rem"><span class="main"><b>• ' + esc(r.text) + '</b></span></div>').join('') + (p.rem.length > 8 ? '<small class="mute">e altri ' + (p.rem.length - 8) + ' nella schermata Oggi</small>' : '');
    if (!state.settings.notify.on && pi.can && (pi.standalone || !pi.ios)) b += '<p class="mute" style="font-size:13px">Vuoi ricevere questo riepilogo come notifica ogni mattina? Attivalo in Opzioni → Avvisi.</p>';
    b += '<div class="btns"><button class="pri" data-act="briefOk">Iniziamo! 🐨</button></div>';
    openSheet('Il tuo giorno', b);
  }
  function maybeBrief() {
    if (state.lastBrief === ctx.today || $('#sheet').classList.contains('open')) return;
    if (!state.exams.length && !state.events.length && !state.reminders.length) return;
    state.lastBrief = ctx.today; save();
    briefSheet();
  }

  /* ---------- notifica del mattino ---------- */
  const VAPID = 'BP15leCantuje95mrXskUQYYZu-XydqSzv68-MsVJBAlTjPIB7QRI6UiW_00ckCy5dYPoF72uIuI70h0ga29pX8';
  const u8 = s => { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)); return Uint8Array.from(b, c => c.charCodeAt(0)); };
  let pushMsg = '';
  async function pushSave(link) {
    const n = state.settings.notify, reg = await navigator.serviceWorker.ready, sub = n.on ? await reg.pushManager.getSubscription() : null;
    let tz = 'Europe/Rome'; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || tz; } catch (e) {}
    await ghPut(link, 'push/' + link.slug + '.json', { device: link.name, on: !!(n.on && sub), hour: n.hour, tz: tz, sub: sub ? sub.toJSON() : null, version: VER, il: new Date().toISOString() }, 'Avviso del mattino ' + link.name);
    n.dirty = false; save();
  }
  async function pushCheck() {
    const n = state.settings.notify;
    if (!n.on || !pushInfo().can || Notification.permission !== 'granted') return;
    try {
      const reg = await navigator.serviceWorker.ready;
      if (!(await reg.pushManager.getSubscription())) { await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: u8(VAPID) }); n.dirty = true; save(); sync(true); }
    } catch (e) { logErr('push check ' + (e && e.message)); }
  }
  function notifySection() {
    const n = state.settings.notify, pi = pushInfo(), l = getLink();
    let h = tip('t_avvisi', 'Avvisi e notifiche', 'Il riepilogo del giorno compare alla prima apertura; se vuoi arriva anche come notifica.') + '<div class="card">';
    h += '<p class="mute" style="margin:0 0 8px">Ogni giorno, alla prima apertura, vedi il riepilogo della giornata. Puoi riceverlo anche come notifica ogni mattina, all\'ora che scegli.</p>';
    const hours = '<select id="nt-hour">' + [6, 7, 8, 9, 10, 11].map(x => '<option value="' + x + '"' + (n.hour === x ? ' selected' : '') + '>alle ' + x + ':00</option>').join('') + '</select>';
    if (pi.ios && !pi.standalone) h += '<div class="notice"><span>Su iPhone le notifiche arrivano solo se Koalendario è sulla schermata Home: in Safari tocca il tasto Condividi (il quadrato con la freccia), poi «Aggiungi alla schermata Home», e apri Koalendario dall\'icona. Serve iOS 16.4 o più recente.</span></div>';
    else if (!pi.can) h += '<div class="notice"><span>Questo telefono non permette le notifiche di Koalendario (su iPhone serve iOS 16.4 o più recente). Il riepilogo all\'apertura funziona comunque.</span></div>';
    else if (!l) h += '<div class="notice"><span>Per la notifica del mattino il telefono deve essere collegato: lo trovi qui sotto, in «Collegamento».</span></div>';
    else if (window.Notification && Notification.permission === 'denied') h += '<div class="notice"><span>Le notifiche di Koalendario sono bloccate. Per riattivarle: Impostazioni del telefono → Notifiche → Koalendario → Consenti notifiche. Poi torna qui.</span></div>';
    else if (n.on && Notification.permission === 'granted') h += '<p style="margin:6px 0"><b>Notifica del mattino attiva</b></p><label class="f" style="margin-top:4px">Quando</label>' + hours + '<div id="nt-err" class="err">' + esc(pushMsg) + '</div><div class="btns"><button data-act="pushTest">Prova adesso</button><button class="ko" data-act="pushOff">Spegni</button></div>';
    else h += '<label class="f" style="margin-top:4px">Notifica del mattino</label>' + hours + '<div id="nt-err" class="err">' + esc(pushMsg) + '</div><button class="pri block" data-act="pushOn">Attiva la notifica del mattino</button>';
    h += '<p class="mute" style="margin:10px 0 0;font-size:13px">La notifica può arrivare con qualche minuto di ritardo. Avvisi poco prima di ogni sessione non sono possibili senza mandare i tuoi impegni fuori dal telefono: per le cose da ricordare usa i Promemoria nella schermata Oggi.</p></div>';
    return h;
  }

  function linkSection() {
    const l = getLink();
    let h = '<div class="card"><p class="mute" style="margin:0 0 6px">Serve a far arrivare a chi sviluppa l\'app le tue idee e come usi l\'app. Salva anche una copia di sicurezza di appuntamenti, esami e promemoria in un archivio privato, così non si perdono se cambi telefono.</p>';
    if (l) {
      const when = l.last ? P.fmtDay(P.ds(new Date(l.last))) + ' alle ' + P.ts(new Date(l.last).getHours() * 60 + new Date(l.last).getMinutes()) : 'mai';
      h += '<p style="margin:10px 0 4px"><b>Collegato come «' + esc(l.name) + '»</b></p><small>Ultimo invio: ' + when + '</small>';
      if (l.error) h += '<div class="err">' + esc(l.error) + '</div>';
      h += '<div id="f-err" class="err"></div><div class="btns"><button data-act="syncNow">Invia ora</button><button data-act="restoreAgenda">Riprendi la copia</button><button class="ko" data-act="disconnect">Scollega</button></div>';
    } else {
      h += '<label class="f">Nome di questo telefono</label><input id="lk-name" placeholder="Es. Koala" autocomplete="off">' +
        '<label class="f">Chiave di accesso (te la dà Otto)</label><input id="lk-key" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Incollala qui">' +
        '<div id="f-err" class="err"></div><button class="pri block" data-act="connect">Collega</button>';
    }
    return h + '</div>';
  }

  /* ---------- aggiornamento automatico ---------- */
  let lastCheck = 0;
  async function checkUpdate() {
    if (unsaved() || Date.now() - lastCheck < 4000) return;
    lastCheck = Date.now();
    try {
      const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) return;
      const j = await r.json();
      if (j.version && j.version !== VER) {
        const tries = +(sessionStorage.getItem('koal.upd') || 0);
        if (tries >= 3) return;
        sessionStorage.setItem('koal.upd', tries + 1);
        $('#upd').hidden = false;
        if (window.caches) { const ks = await caches.keys(); await Promise.all(ks.filter(k => k !== 'koalendario-dati').map(k => caches.delete(k))); }
        if (navigator.serviceWorker) { const rs = await navigator.serviceWorker.getRegistrations(); await Promise.all(rs.map(g => g.update().catch(() => {}))); }
        location.reload();
      } else { sessionStorage.removeItem('koal.upd'); }
    } catch (e) {}
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { checkUpdate(); sync(); if (!$('#sheet').classList.contains('open')) { render(); maybeBrief(); } }
  });
  window.addEventListener('pageshow', checkUpdate);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

  render();
  maybeBrief();
  checkUpdate();
  loadNews();
  sync();
  pushCheck();
})();
