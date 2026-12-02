(function (root) {
  'use strict';
  const P = {};
  const pad = n => String(n).padStart(2, '0');
  P.pad = pad;
  P.WD_SHORT = ['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom'];
  P.WD_LONG = ['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica'];
  P.MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
  P.MESI_S = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

  P.ds = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  P.pd = s => { const a = s.split('-').map(Number); return new Date(a[0], a[1] - 1, a[2], 12, 0, 0); };
  P.addDays = (s, n) => { const d = P.pd(s); d.setDate(d.getDate() + n); return P.ds(d); };
  P.diffDays = (a, b) => Math.round((P.pd(b) - P.pd(a)) / 86400000);
  P.wd = s => (P.pd(s).getDay() + 6) % 7;
  P.tm = t => { const a = t.split(':').map(Number); return a[0] * 60 + a[1]; };
  P.ts = m => pad(Math.floor(m / 60)) + ':' + pad(m % 60);
  P.uid = () => Math.random().toString(36).slice(2, 10);
  P.fmtDay = d => { const x = P.pd(d); return P.WD_SHORT[P.wd(d)] + ' ' + x.getDate() + ' ' + P.MESI_S[x.getMonth()]; };
  P.fullDay = d => { const x = P.pd(d); return P.WD_LONG[P.wd(d)] + ' ' + x.getDate() + ' ' + P.MESI[x.getMonth()]; };
  P.hm = min => {
    min = Math.round(min);
    if (min < 60) return min + ' min';
    const h = Math.floor(min / 60), m = min % 60;
    return h + ' h' + (m ? ' ' + m + ' min' : '');
  };

  P.defaultSettings = () => ({
    phases: [
      { id: 'ph1', name: 'Leggere e evidenziare', minPerPage: 4, repeat: false },
      { id: 'ph2', name: 'Schema a mano', minPerPage: 3, repeat: false },
      { id: 'ph3', name: 'Studiare', minPerPage: 4, repeat: false },
      { id: 'ph4', name: 'Ripasso', minPerPage: 2, repeat: true }
    ],
    kinds: [
      { id: 'app', name: 'Appuntamento', c: '#4F7CAC' },
      { id: 'lavoro', name: 'Lavoro', c: '#C98A2E' },
      { id: 'altro', name: 'Altro', c: '#7A8F83' }
    ],
    winStart: '09:00', winEnd: '21:00', maxHours: 4, dayHours: {}, workHours: null, maxBlock: 90, minBlock: 20, breakMin: 10, offDays: [],
    notify: { on: false, hour: 8 }
  });
  P.defaultState = () => ({ v: 1, events: [], exams: [], sessions: [], progress: {}, evDone: {}, notices: [], notes: [], reminders: [], settings: P.defaultSettings() });
  P.migrate = st => {
    const d = P.defaultState();
    st = st || {};
    Object.keys(d).forEach(k => { if (st[k] === undefined) st[k] = d[k]; });
    st.settings = Object.assign(P.defaultSettings(), st.settings || {});
    if (!Array.isArray(st.settings.phases) || !st.settings.phases.length) st.settings.phases = P.defaultSettings().phases;
    if (!st.settings.dayHours || typeof st.settings.dayHours !== 'object') st.settings.dayHours = {};
    if (!Array.isArray(st.settings.kinds) || !st.settings.kinds.length) st.settings.kinds = P.defaultSettings().kinds;
    if (!Array.isArray(st.reminders)) st.reminders = [];
    if (typeof st.settings.workHours !== 'number' || st.settings.workHours < 0) st.settings.workHours = null;
    if (!st.settings.notify || typeof st.settings.notify !== 'object') st.settings.notify = { on: false, hour: 8 };
    if (!Array.isArray(st.settings.offDays)) st.settings.offDays = [];
    /* fasi tolte: un esame che le aveva scelte non deve restare con un elenco vuoto o con fasi che non esistono */
    const phIds = st.settings.phases.map(p => p.id);
    (st.exams || []).forEach(ex => {
      if (!Array.isArray(ex.topics)) ex.topics = [];
      if (Array.isArray(ex.phases)) { ex.phases = ex.phases.filter(id => phIds.indexOf(id) >= 0); if (!ex.phases.length) ex.phases = null; }
    });
    return st;
  };

  P.occursOn = (ev, d) => {
    if (d < ev.date) return false;
    if (ev.until && d > ev.until) return false;
    switch (ev.repeat || 'none') {
      case 'daily': return true;
      case 'weekly': {
        const days = ev.days && ev.days.length ? ev.days : [P.wd(ev.date)];
        return days.indexOf(P.wd(d)) >= 0;
      }
      case 'monthly': return P.pd(d).getDate() === P.pd(ev.date).getDate();
      default: return d === ev.date;
    }
  };
  P.eventsOn = (st, d) => st.events.filter(e => P.occursOn(e, d)).map(e => ({
    ev: e,
    start: e.allDay ? 0 : P.tm(e.start),
    end: e.allDay ? 1440 : P.tm(e.end)
  })).sort((a, b) => a.start - b.start);

  P.unitsForExam = (st, exam) => {
    let phases = st.settings.phases;
    if (Array.isArray(exam.phases)) { const sel = phases.filter(ph => exam.phases.indexOf(ph.id) >= 0); if (sel.length) phases = sel; }
    const units = [];
    const maxPass = Math.max(1, ...exam.topics.map(t => t.passes || 1));
    for (let pass = 1; pass <= maxPass; pass++) {
      phases.forEach(ph => {
        if (pass > 1 && !ph.repeat) return;
        exam.topics.forEach(t => {
          if (pass > (t.passes || 1)) return;
          const pages = t.pages > 0 ? t.pages : 10;
          let min = Math.round(pages * ph.minPerPage / 5) * 5;
          if (min < 15) min = 15;
          units.push({
            key: exam.id + '|' + t.id + '|' + pass + '|' + ph.id, examId: exam.id, topicId: t.id,
            topicName: t.name, phaseId: ph.id, phaseName: ph.name, pass: pass, minutes: min
          });
        });
      });
    }
    return units;
  };
  P.unitMap = st => {
    const m = {};
    st.exams.forEach(ex => P.unitsForExam(st, ex).forEach(u => { m[u.key] = u; }));
    return m;
  };
  P.unitLabel = u => u.topicName + ' · ' + u.phaseName + (u.pass > 1 ? ' (' + u.pass + '° passaggio)' : '');
  P.examProgress = (st, ex) => {
    let done = 0, total = 0;
    P.unitsForExam(st, ex).forEach(u => { total += u.minutes; done += Math.min(u.minutes, st.progress[u.key] || 0); });
    return { done: done, total: total, pct: total ? Math.round(done * 100 / total) : 0 };
  };

  function subtract(slots, a, b) {
    const out = [];
    slots.forEach(s => {
      if (b <= s.start || a >= s.end) { out.push(s); return; }
      if (a > s.start) out.push({ start: s.start, end: a });
      if (b < s.end) out.push({ start: b, end: s.end });
    });
    return out;
  }
  /* gli orari delle sessioni stanno sempre sui 5 minuti (mai 10:41 o sessioni da 1 minuto) */
  const up5 = m => Math.ceil(m / 5) * 5, dn5 = m => Math.floor(m / 5) * 5;
  P.up5 = up5;
  const align = (slots, min) => slots.map(z => ({ start: up5(z.start), end: dn5(z.end) })).filter(z => z.end - z.start >= min);
  function baseSlots(st, d, fromMin) {
    const s = st.settings;
    let slots = [{ start: Math.max(P.tm(s.winStart), fromMin || 0), end: P.tm(s.winEnd) }];
    if (slots[0].end <= slots[0].start) return [];
    P.eventsOn(st, d).forEach(e => { slots = subtract(slots, e.start, e.end); });
    return slots;
  }
  /* "lavoro": il tipo originale oppure un tipo creato a mano che si chiama Lavoro / Lavorare… */
  P.isWork = (st, ev) => {
    if (!ev || ev.kind === 'lavoro') return !!ev;
    const k = (st.settings.kinds || []).find(x => x.id === ev.kind);
    return !!(k && /lavor/i.test(k.name));
  };
  P.isWorkDay = (st, d) => P.eventsOn(st, d).some(e => P.isWork(st, e.ev));
  /* minuti di studio consentiti in un giorno: ore del giorno (o quelle di solito; nei giorni di lavoro al massimo quelle scelte per il lavoro)
     meno la durata degli appuntamenti (il lavoro non si toglie) */
  P.dayLimit = (st, d) => {
    const s = st.settings, dh = s.dayHours && s.dayHours[P.wd(d)];
    let hours = typeof dh === 'number' && dh >= 0 ? dh : s.maxHours;
    if (typeof s.workHours === 'number' && s.workHours >= 0 && P.isWorkDay(st, d)) hours = Math.min(hours, s.workHours);
    const iv = P.eventsOn(st, d).filter(e => !e.ev.allDay && !P.isWork(st, e.ev)).map(e => [e.start, e.end]).sort((a, b) => a[0] - b[0]);
    let busy = 0, cs = null, ce = null;
    iv.forEach(x => { if (cs === null) { cs = x[0]; ce = x[1]; } else if (x[0] <= ce) ce = Math.max(ce, x[1]); else { busy += ce - cs; cs = x[0]; ce = x[1]; } });
    if (cs !== null) busy += ce - cs;
    return Math.max(0, Math.round(hours * 60) - busy);
  };
  const nowInfo = now => {
    const nowMin = now.getHours() * 60 + now.getMinutes();
    return { today: P.ds(now), nowMin: nowMin, from15: Math.ceil(nowMin / 15) * 15 };
  };

  /* divide i minuti di un argomento in sessioni della durata scelta (es. 60): 150 → 60+60+30; un avanzo piccolo
     (al massimo 20 minuti e un terzo della sessione) si unisce all'ultima (80 → 80, 130 → 60+70), così non nascono sessioni da pochi minuti */
  P.pieces = (rem, maxB, minB) => {
    const out = [];
    rem = up5(rem);
    while (rem > 0) { const l = Math.min(rem, maxB); out.push(l); rem -= l; }
    const small = Math.max(minB - 5, Math.min(20, dn5(maxB / 3)));
    if (out.length > 1 && out[out.length - 1] <= small) { const last = out.pop(); out[out.length - 1] += last; }
    return out;
  };
  P.studyFrom = (ex, today) => (ex.startFrom && ex.startFrom > today ? ex.startFrom : today);

  P.computePlan = (st, now) => {
    const ni = nowInfo(now), today = ni.today, s = st.settings;
    const minBlock = s.minBlock || 20, maxBlock = Math.max(minBlock, s.maxBlock || 60), brk = s.breakMin || 0, MINSLOT = 15;
    const umap = P.unitMap(st);
    const kept = st.sessions.filter(x => umap[x.unitKey] || x.status === 'done');
    let days = {};
    function day(d) {
      if (!days[d]) {
        let slots = baseSlots(st, d, d === today ? ni.from15 : 0), used = 0;
        kept.forEach(x => { if (x.date === d) { slots = subtract(slots, x.start - brk, x.end + brk); used += x.end - x.start; } });
        days[d] = { slots: align(slots, MINSLOT), used: used, limit: P.dayLimit(st, d) };
      }
      return days[d];
    }
    const cloneDays = () => { const c = {}; Object.keys(days).forEach(k => { c[k] = { slots: days[k].slots.map(z => ({ start: z.start, end: z.end })), used: days[k].used, limit: days[k].limit }; }); return c; };
    const take = (dd, a, b) => { dd.used += b - a; dd.slots = align(subtract(dd.slots, a - brk, b + brk), MINSLOT); };
    const pinned = {};
    kept.forEach(x => { if (x.status === 'accepted') pinned[x.unitKey] = (pinned[x.unitKey] || 0) + (x.end - x.start); });
    const exams = st.exams.filter(e => e.date > today).sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
    const proposals = [], warnings = [];

    /* sistema un esame: le sessioni seguono l'ordine degli argomenti/fasi (cur = dove è finita l'ultima).
       split=false: ogni sessione intera (es. 60 min esatti) nel primo spazio dove entra;
       split=true: se serve, una sessione si spezza in parti da almeno «minBlock» minuti. */
    function planExam(ex, units, split) {
      const out = [];
      let missing = 0, cur = { d: P.studyFrom(ex, today), m: 0 };
      function place(u, len, split) {
        let rem = len;
        for (let d = cur.d; d < ex.date && rem > 0; d = P.addDays(d, 1)) {
          if (s.offDays.indexOf(P.wd(d)) >= 0) continue;
          const dd = day(d);
          for (let i = 0; i < dd.slots.length && rem > 0; i++) {
            const cap = dn5(dd.limit - dd.used);
            if (cap < Math.min(rem, minBlock)) break;
            const z = dd.slots[i], from = d === cur.d ? Math.max(z.start, up5(cur.m)) : z.start, room = Math.min(z.end - from, cap);
            let l;
            if (!split) { if (room < rem) continue; l = rem; }
            else {
              l = dn5(Math.min(room, maxBlock, rem));
              if (l < rem && rem - l < minBlock) l = rem - minBlock; // non lasciare un avanzo troppo corto
              if (l < rem && l < minBlock) continue;
              if (l <= 0) continue;
            }
            out.push({ unitKey: u.key, date: d, start: from, end: from + l });
            take(dd, from, from + l);
            cur = { d: d, m: from + l };
            rem -= l;
            i = -1; // gli spazi del giorno sono cambiati: ricomincia a guardarli
          }
        }
        return rem;
      }
      units.forEach(u => {
        let rem = u.minutes - (st.progress[u.key] || 0) - (pinned[u.key] || 0);
        if (rem <= 0 || (rem < 10 && rem < u.minutes)) return; // avanzi minimi di una sessione già fatta: non si ripropongono
        P.pieces(rem, maxBlock, minBlock).forEach(len => {
          let left = place(u, len, split);
          if (left > 0 && !split) left = place(u, left, true); // non entra intera da nessuna parte: si spezza solo questa
          if (left > 0 && !split) { missing = -1; return; } // non basta il tempo: si rifà l'esame sfruttando ogni spazio
          if (left > 0 && missing >= 0) missing += left;
        });
      });
      return { out: out, missing: missing };
    }

    exams.forEach(ex => {
      const units = P.unitsForExam(st, ex), snap = cloneDays();
      let r = planExam(ex, units, false);
      if (r.missing !== 0) {
        days = snap;
        r = planExam(ex, units, true);
      }
      r.out.forEach(p => proposals.push(Object.assign({ id: 'p' + proposals.length, status: 'proposed' }, p)));
      if (r.missing > 0) warnings.push({ examId: ex.id, missing: r.missing });
    });
    const sessions = kept.concat(proposals).sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
    return { sessions: sessions, proposals: proposals, warnings: warnings, units: umap };
  };

  P.reconcile = (st, now) => {
    const ni = nowInfo(now), umap = P.unitMap(st), moved = [], missed = [];
    st.sessions = st.sessions.filter(x => {
      if (x.status === 'done') return true;
      if (!umap[x.unitKey]) return false;
      if (x.status === 'accepted' && x.date < ni.today && x.date >= P.addDays(ni.today, -3)) missed.push(x);
      const ex = st.exams.find(e => e.id === umap[x.unitKey].examId);
      if (ex && x.date >= ex.date) return false; // l'esame è stato anticipato: la sessione dopo l'esame non serve più
      if (x.date < ni.today || (x.date === ni.today && x.end <= ni.nowMin)) return false;
      const clash = P.eventsOn(st, x.date).find(e => e.start < x.end && e.end > x.start);
      if (clash) { moved.push({ id: x.id, unitKey: x.unitKey, date: x.date, start: x.start, title: clash.ev.title }); return false; }
      return true;
    });
    const plan = P.computePlan(st, now);
    missed.forEach(m => {
      if (st.notices.some(n => n.id === 'sk' + m.id)) return;
      st.notices.push({ id: 'sk' + m.id, text: '«' + P.unitLabel(umap[m.unitKey]) + '» di ' + P.fmtDay(m.date) + ' non è stata segnata come fatta: l\'ho rimessa nei prossimi spazi liberi. La data dell\'esame non cambia.', ts: Date.now() });
    });
    moved.forEach(m => {
      if (st.notices.some(n => n.id === 'mv' + m.id)) return;
      const label = P.unitLabel(umap[m.unitKey]);
      const nu = plan.proposals.find(p => p.unitKey === m.unitKey);
      const text = nu
        ? 'Ho spostato «' + label + '» da ' + P.fmtDay(m.date) + ' alle ' + P.ts(m.start) + ' a ' + P.fmtDay(nu.date) + ' alle ' + P.ts(nu.start) + ', perché c\'è «' + m.title + '».'
        : '«' + label + '» non entra più: c\'è «' + m.title + '» e non ho trovato un altro spazio libero.';
      st.notices.push({ id: 'mv' + m.id, text: text, ts: Date.now() });
    });
    return plan;
  };

  P.accept = (st, p) => { st.sessions.push({ id: P.uid(), unitKey: p.unitKey, date: p.date, start: p.start, end: p.end, status: 'accepted' }); };
  P.unaccept = (st, id) => { st.sessions = st.sessions.filter(x => x.id !== id); };
  P.markDone = (st, sess) => {
    const u = P.unitMap(st)[sess.unitKey], len = sess.end - sess.start;
    const rec = st.sessions.find(x => x.id === sess.id);
    if (rec) rec.status = 'done';
    else st.sessions.push({ id: P.uid(), unitKey: sess.unitKey, date: sess.date, start: sess.start, end: sess.end, status: 'done' });
    if (u) st.progress[u.key] = Math.min(u.minutes, (st.progress[u.key] || 0) + len);
  };
  P.undoDone = (st, id) => {
    const x = st.sessions.find(y => y.id === id);
    if (!x) return;
    st.sessions = st.sessions.filter(y => y.id !== id);
    st.progress[x.unitKey] = Math.max(0, (st.progress[x.unitKey] || 0) - (x.end - x.start));
  };
  P.toggleUnit = (st, u) => {
    if ((st.progress[u.key] || 0) >= u.minutes) {
      st.progress[u.key] = 0;
    } else {
      st.progress[u.key] = u.minutes;
      st.sessions = st.sessions.filter(x => !(x.unitKey === u.key && x.status === 'accepted'));
    }
  };
  /* salta / anticipa un argomento: cambia solo l'ordine di studio, mai la data dell'esame.
     where = 'end' (lo salto: lo studio passa agli altri e lui torna per ultimo) oppure 'start' (lo anticipo).
     Le sessioni confermate di altri argomenti restano dove sono; quelle di questo argomento (se saltato) si tolgono, le proposte si ricalcolano da sole. */
  P.moveTopic = (st, examId, topicId, where) => {
    const ex = st.exams.find(e => e.id === examId);
    if (!ex) return null;
    const i = ex.topics.findIndex(t => t.id === topicId);
    if (i < 0 || ex.topics.length < 2) return null;
    const t = ex.topics[i];
    if ((where === 'end' && i === ex.topics.length - 1) || (where === 'start' && i === 0)) return null;
    ex.topics.splice(i, 1);
    if (where === 'end') ex.topics.push(t); else ex.topics.unshift(t);
    const prefix = ex.id + '|' + t.id + '|';
    if (where === 'end') st.sessions = st.sessions.filter(x => !(x.status === 'accepted' && x.unitKey.indexOf(prefix) === 0));
    return { exam: ex, topic: t };
  };
  /* ordine seguito da lei: se segna come fatto un argomento mentre altri prima di lui nella stessa fase non sono ancora iniziati,
     quell'argomento passa davanti a loro (cambia solo l'ordine di studio, mai la data dell'esame). Si chiama PRIMA di segnare il «fatto». */
  P.adaptOrder = (st, unitKey) => {
    const u = P.unitMap(st)[unitKey];
    if (!u) return null;
    const ex = st.exams.find(e => e.id === u.examId);
    if (!ex) return null;
    const units = P.unitsForExam(st, ex);
    const idx = units.findIndex(x => x.key === unitKey);
    const first = units.slice(0, idx).find(x => x.pass === u.pass && x.phaseId === u.phaseId && x.topicId !== u.topicId && !(st.progress[x.key] > 0));
    if (!first) return null;
    const from = ex.topics.findIndex(t => t.id === u.topicId), to = ex.topics.findIndex(t => t.id === first.topicId);
    if (from < 0 || to < 0 || to >= from) return null;
    const t = ex.topics.splice(from, 1)[0];
    ex.topics.splice(to, 0, t);
    return { exam: ex, topic: t, before: first.topicName };
  };
  P.candidateSlots = (st, sess, now, count) => {
    const ni = nowInfo(now), umap = P.unitMap(st), u = umap[sess.unitKey], len = sess.end - sess.start;
    const ex = u && st.exams.find(e => e.id === u.examId);
    const last = ex ? P.addDays(ex.date, -1) : P.addDays(ni.today, 14);
    const out = [], s = st.settings, brk = s.breakMin || 0;
    /* stessi criteri del piano: niente giorni senza studio, niente oltre le ore del giorno, orari sui 5 minuti;
       al massimo 2 proposte per giorno, così si vedono più giorni diversi */
    for (let d = ni.today; d <= last && out.length < count; d = P.addDays(d, 1)) {
      if (s.offDays.indexOf(P.wd(d)) >= 0) continue;
      let slots = baseSlots(st, d, d === ni.today ? ni.from15 : 0), used = 0;
      st.sessions.forEach(x => { if (x.date === d && x.id !== sess.id && x.status !== 'proposed') { slots = subtract(slots, x.start - brk, x.end + brk); used += x.end - x.start; } });
      if (used + len > P.dayLimit(st, d)) continue;
      let perDay = 0;
      for (const z of align(slots, len)) {
        if (!(d === sess.date && z.start === sess.start)) {
          out.push({ date: d, start: z.start, end: z.start + len });
          if (out.length >= count || ++perDay >= 2) break;
        }
      }
    }
    return out;
  };
  P.moveTo = (st, sess, slot) => {
    st.sessions = st.sessions.filter(x => x.id !== sess.id);
    st.sessions.push({ id: P.uid(), unitKey: sess.unitKey, date: slot.date, start: slot.start, end: slot.end, status: 'accepted' });
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = P; else root.Plan = P;
})(typeof window !== 'undefined' ? window : globalThis);
