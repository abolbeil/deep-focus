  // ---------- Day bar segments, meetings and coaching (shared by web page and desktop widget) ----------
  // ok = focused in shift · bad = app open, not focusing · idle = app not running (untracked)
  // over = focus outside shift hours · meet = Teams / meeting time · wait = waiting on Revit
  // away = away from the PC (idle or locked) · the rest of the shift is "ahead"
  const DFX_DAY = 864e5;
  const dfxSOD = ts => { const d = new Date(ts); d.setHours(0,0,0,0); return d.getTime(); };
  const dfxHM = hm => { const [h, m] = hm.split(":").map(Number); return (h*60 + m) * 6e4; };
  const dfxFloorH = t => { const d = new Date(t); d.setMinutes(0,0,0); return d.getTime(); };
  const dfxCeilH = t => { const d = new Date(t); if (d.getMinutes() || d.getSeconds() || d.getMilliseconds()) d.setMinutes(60,0,0); return d.getTime(); };
  const dfxSum = list => list.reduce((t, r) => t + (r.e - r.s), 0);
  function dfxMerge(list){
    const out = [];
    for (const r of list.filter(x => x.e > x.s).sort((p, q) => p.s - q.s)) {
      const m = out[out.length-1];
      if (m && r.s <= m.e) { m.e = Math.max(m.e, r.e); m.live = m.live || r.live; } else out.push({...r});
    }
    return out;
  }
  function dfxClip(list, a, b){ const o = []; for (const r of list) { const s = Math.max(r.s, a), e = Math.min(r.e, b); if (e > s) o.push({...r, s, e}); } return o; }
  function dfxMinus(a, b, merged){
    const o = []; let cur = a;
    for (const r of merged) { if (r.e <= cur) continue; if (r.s >= b) break; if (r.s > cur) o.push({s:cur, e:Math.min(r.s, b)}); cur = Math.max(cur, r.e); }
    if (cur < b) o.push({s:cur, e:b});
    return o;
  }
  function dfxSubtract(list, merged){ const o = []; for (const r of list) for (const p of dfxMinus(r.s, r.e, merged)) o.push({...r, s:p.s, e:p.e}); return o; }

  function dfShift(S, ts){
    const d0 = dfxSOD(ts);
    const a = d0 + dfxHM(S.shift.start);
    let b = d0 + dfxHM(S.shift.end); if (b <= a) b += DFX_DAY;
    return {d0, a, b, workday: S.shift.days.includes(new Date(d0).getDay())};
  }
  const dfxIn = (L, a, b) => a === undefined ? L : L.filter(x => x.e > a && x.s < b);
  function dfMeetList(S, now, a, b){
    const L = dfxIn(S.meetings || [], a, b).map(m => ({s:m.s, e:m.e, live:false}));
    if (S.meetingNow && now > S.meetingNow.s) L.push({s:S.meetingNow.s, e:now, live:true});
    return dfxMerge(L);
  }
  function dfFocusList(S, now, a, b){
    const L = dfxIn(S.sessions, a, b).map(x => ({s:x.s, e:x.e, live:false}));
    if (S.running && now > S.running.s) L.push({s:S.running.s, e:now, live:true});
    return dfxMerge(L);
  }
  // Focus (meetings excluded) and meeting time in [a,b)
  function dfWaitList(S, now, a, b){
    const L = dfxIn(S.waits || [], a, b).map(w => ({s:w.s, e:w.e, live:false, k:w.k, d:w.d}));
    if (S.waitNow && now > S.waitNow.s) L.push({s:S.waitNow.s, e:now, live:true, k:S.waitNow.k, d:S.waitNow.d});
    return L;
  }
  // Focus (meetings and Revit waits excluded), meeting and wait time in [a,b)
  function dfTotals(S, a, b, now){
    const end = Math.min(b, now);
    const M = dfxClip(dfMeetList(S, now, a, end), a, end);
    const W = dfxSubtract(dfxClip(dfxMerge(dfWaitList(S, now, a, end)), a, end), M);
    const F = dfxSubtract(dfxClip(dfFocusList(S, now, a, end), a, end), dfxMerge([...M, ...W]));
    return {focus: dfxSum(F), meet: dfxSum(M), wait: dfxSum(W)};
  }
  // What counts toward the daily goal
  function dfGoalMs(S, a, b, now){ const t = dfTotals(S, a, b, now); return t.focus + (S.meetCount ? t.meet : 0); }

  function dfSegs(S, now){
    const {d0, a, b, workday} = dfShift(S, now);
    const dayEnd = Math.max(d0 + DFX_DAY, b);
    const end = Math.min(dayEnd, now);
    const until = Math.min(Math.max(now, a), b);
    const M = dfxClip(dfMeetList(S, now, d0, end), d0, end);
    const W = dfxSubtract(dfxClip(dfxMerge(dfWaitList(S, now, d0, end)), d0, end), M);
    const MW = dfxMerge([...M, ...W]);
    const F = dfxSubtract(dfxClip(dfFocusList(S, now, d0, end), d0, end), MW);
    const AW = dfxMerge(dfxClip(dfxIn(S.away || [], d0, end).map(x => ({s:x.s, e:x.e})), d0, end));
    const ST = dfStopList(S, now, d0, end);
    const P = dfxMerge(dfxClip([...dfxIn(S.presence || [], d0, now + 1), ...F, ...MW].map(x => ({s:x.s, e:x.e})), d0, now));
    const segs = []; let focused = 0, lost = 0, idle = 0, over = 0, meet = 0, wait = 0, away = 0, int = 0, brk = 0;
    for (const m of M) { segs.push({s:m.s, e:m.e, type:"meet", live:m.live}); meet += m.e - m.s; }
    for (const w of W) { segs.push({s:w.s, e:w.e, type:"wait", live:w.live}); wait += w.e - w.s; }
    for (const f of F) {
      const inside = workday ? dfxClip([f], a, b) : [];
      const outside = workday ? [...dfxClip([f], d0, a), ...dfxClip([f], b, dayEnd)] : [f];
      for (const p of inside) { segs.push({s:p.s, e:p.e, type:"ok", live:f.live}); focused += p.e - p.s; }
      for (const p of outside) { segs.push({s:p.s, e:p.e, type:"over", live:f.live}); over += p.e - p.s; }
    }
    if (workday) {
      for (const g0 of dfxMinus(a, until, dfxMerge([...F, ...MW]))) {
       const sts = dfxClip(ST, g0.s, g0.e);
       for (const p of sts) { const ty = p.c === "work" ? "int" : "brk"; segs.push({s:p.s, e:p.e, type:ty, r:p.l}); if (ty === "int") int += p.e - p.s; else brk += p.e - p.s; }
       for (const g of dfxMinus(g0.s, g0.e, sts)) {
        const aw = dfxClip(AW, g.s, g.e);
        for (const p of aw) { segs.push({s:p.s, e:p.e, type:"away"}); away += p.e - p.s; }
        for (const r of dfxMinus(g.s, g.e, aw)) {
          const pres = dfxClip(P, r.s, r.e);
          for (const p of pres) { segs.push({s:p.s, e:p.e, type:"bad"}); lost += p.e - p.s; }
          for (const q of dfxMinus(r.s, r.e, pres)) { segs.push({s:q.s, e:q.e, type:"idle"}); idle += q.e - q.s; }
        }
       }
      }
    }
    segs.sort((p, q) => p.s - q.s);
    const last = segs[segs.length-1];
    if (last && !S.running && !S.meetingNow && last.type === "bad" && now < b && last.e >= now - 5000) last.live = true;
    let A = a, B = b;
    for (const sg of segs) if (sg.s < a || sg.e > b) { A = Math.min(A, sg.s); B = Math.max(B, sg.e); }
    if (A < a) A = dfxFloorH(A);
    if (B > b) B = dfxCeilH(B);
    const len = B - A;
    return {sh:{a, b, workday}, A, B, len, segs, focused, lost, idle, over, meet, wait, away, int, brk,
      ahead: workday ? b - until : 0, inShift: workday && now >= a && now < b,
      pct: t => (t - A) / len * 100};
  }

  // Meetings: start/stop. Detection never ends a meeting the person started by hand.
  function dfMeeting(S, active, now, manual){
    if (!Array.isArray(S.meetings)) S.meetings = [];
    if (active && !S.meetingNow) { S.meetingNow = {s:now, manual:!!manual}; return true; }
    if (!active && S.meetingNow && (manual || !S.meetingNow.manual)) {
      const m = S.meetingNow; S.meetingNow = null;
      if (now - m.s >= 60e3) S.meetings.push({s:m.s, e:now});
      return true;
    }
    return false;
  }
  // If the app was closed during a meeting, end it where tracking stopped
  function dfCloseStale(S, now){
    const lastP = (S.presence || [])[S.presence.length-1];
    if (!lastP || now - lastP.e <= 3*6e4) return false;
    let changed = false;
    if (S.meetingNow && lastP.e >= S.meetingNow.s) {
      const m = S.meetingNow; S.meetingNow = null; changed = true;
      if (lastP.e - m.s >= 60e3) S.meetings.push({s:m.s, e:lastP.e});
    }
    if (S.waitNow) {
      const w = S.waitNow; S.waitNow = null; changed = true;
      if (lastP.e > w.s) dfAddWait(S, {s:w.s, e:Math.min(lastP.e, w.s + 2*36e5), k:w.k, d:w.d});
    }
    return changed;
  }
  // ---------- Automatic tracking helpers (desktop) ----------
  const DF_KINDS = ["open", "sync", "save", "export", "busy"];
  const DF_CATS = ["design", "docs", "comms", "web", "other"];
  const dfxClean = (v, n) => String(v ?? "").replace(/[\u0000-\u001f]/g, "").slice(0, n);
  function dfAddWait(S, w){
    if (!Array.isArray(S.waits)) S.waits = [];
    if (!(w.e > w.s)) return false;
    for (const x of S.waits.slice(-50)) {
      if (w.s < x.e && w.e > x.s) {
        x.s = Math.min(x.s, w.s); x.e = Math.max(x.e, w.e);
        if (x.k === "busy" && w.k !== "busy") x.k = w.k;
        if (!x.d && w.d) x.d = w.d;
        return true;
      }
    }
    S.waits.push({s:w.s, e:w.e, k: DF_KINDS.includes(w.k) ? w.k : "busy", d: dfxClean(w.d, 80)});
    if (S.waits.length > 3000) S.waits = S.waits.slice(-3000);
    return true;
  }
  function dfMarkAway(S, s, e){
    if (!Array.isArray(S.away)) S.away = [];
    const last = S.away[S.away.length-1];
    if (last && s <= last.e + 60e3) { last.s = Math.min(last.s, s); last.e = Math.max(last.e, e); }
    else S.away.push({s, e});
    if (S.away.length > 3000) S.away = S.away.slice(-3000);
  }
  const dfDayKey = ts => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; };
  function dfUse(S, now, cat, proj, ms){
    if (!S.usage || typeof S.usage !== "object") S.usage = {};
    const k = dfDayKey(now);
    if (!S.usage[k]) {
      S.usage[k] = {c:{}, p:{}};
      const keys = Object.keys(S.usage).sort();
      while (keys.length > 120) delete S.usage[keys.shift()];
    }
    const u = S.usage[k];
    if (DF_CATS.includes(cat)) u.c[cat] = (u.c[cat] || 0) + ms;
    if (proj) {
      const p = dfxClean(proj, 60);
      if (u.p[p] !== undefined || Object.keys(u.p).length < 40) u.p[p] = (u.p[p] || 0) + ms;
    }
  }
  function dfSanWaits(raw){
    if (!Array.isArray(raw)) return [];
    return raw.filter(w => w && Number.isFinite(w.s) && Number.isFinite(w.e) && w.e > w.s && w.e - w.s <= 4*36e5 && w.s <= Date.now())
      .slice(-3000).map(w => ({s:Math.round(w.s), e:Math.round(w.e), k: DF_KINDS.includes(w.k) ? w.k : "busy", d: dfxClean(w.d, 80)}));
  }
  function dfSanUsage(raw){
    const out = {};
    if (!raw || typeof raw !== "object") return out;
    for (const k of Object.keys(raw).sort().slice(-120)) {
      const u = raw[k];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !u || typeof u !== "object") continue;
      const c = {}, p = {};
      for (const cat of DF_CATS) { const v = u.c && u.c[cat]; if (Number.isFinite(v) && v > 0) c[cat] = Math.min(v, DFX_DAY); }
      if (u.p && typeof u.p === "object") for (const [name, v] of Object.entries(u.p).slice(0, 40)) if (Number.isFinite(v) && v > 0) p[dfxClean(name, 60)] = Math.min(v, DFX_DAY);
      out[k] = {c, p};
    }
    return out;
  }
  function dfSanSmart(raw){
    const r = raw && typeof raw === "object" ? raw : {};
    const n = (v, lo, hi, d) => Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : d;
    return {autoFocus: r.autoFocus !== false, startMin: n(r.startMin, 2, 30, 5), stopMin: n(r.stopMin, 2, 30, 5), autoPause: r.autoPause !== false, awayMin: n(r.awayMin, 5, 60, 10), followModel: r.followModel !== false, revit: r.revit !== false};
  }
  // Record that the app is open
  function dfBeat(S, now){
    if (!Array.isArray(S.presence)) S.presence = [];
    const last = S.presence[S.presence.length-1];
    if (last && now >= last.e && now - last.e <= 3*6e4) last.e = now;
    else S.presence.push({s:now, e:now});
    if (S.presence.length > 4000 || S.presence[0].e < now - 60*DFX_DAY)
      S.presence = S.presence.filter(p => p.e >= now - 60*DFX_DAY).slice(-4000);
    if (S.meetings && S.meetings.length > 3000) S.meetings = S.meetings.slice(-3000);
  }
  function dfSanPresence(raw){
    if (!Array.isArray(raw)) return [];
    return raw.filter(p => p && Number.isFinite(p.s) && Number.isFinite(p.e) && p.e >= p.s && p.e - p.s <= 2*DFX_DAY && p.s <= Date.now())
      .slice(-4000).map(p => ({s:Math.round(p.s), e:Math.round(p.e)}));
  }

  // ---------- Coaching ----------
  function dfxDur(ms){ const m = Math.round(ms/6e4); if (m < 60) return m + "m"; const h = Math.floor(m/60), r = m%60; return r ? `${h}h ${r}m` : `${h}h`; }
  const dfxHr = h => { const d = new Date(2026, 0, 1, h); return d.toLocaleTimeString([], {hour:"numeric"}); };
  function dfInsights(S, now, desktop){
    const goal = S.goal * 6e4, today = dfxSOD(now);
    const t = dfSegs(S, now);
    const done = dfGoalMs(S, today, today + DFX_DAY, now);
    const remaining = Math.max(0, goal - done);
    // History: last 14 days
    const focusByHour = new Array(24).fill(0), lostByHour = new Array(24).fill(0);
    let days = 0, sumFocus = 0, sumLost = 0, sumIdle = 0, sumMeet = 0, sumShift = 0, hitDays = 0, recent5 = [], sumWait = 0, sumAway = 0, comms = 0, active = 0;
    const addHours = (arr, s, e) => { let c = s; while (c < e) { const h = new Date(c).getHours(), nx = Math.min(e, dfxFloorH(c) + 36e5); arr[h] += nx - c; c = nx; } };
    for (let i = 1; i <= 14; i++) {
      const d0 = today - i*DFX_DAY;
      const sh = dfShift(S, d0);
      const g = dfSegs(S, Math.min(now, d0 + DFX_DAY - 1));
      const focus = g.focused + g.over;
      const tracked = focus + g.lost + g.meet + g.wait + g.away;
      if (!sh.workday && focus === 0) continue;
      if (sh.workday && tracked === 0 && g.idle >= sh.b - sh.a) continue; // nothing recorded that day
      days++; sumFocus += focus; sumLost += g.lost; sumIdle += g.idle; sumMeet += g.meet; sumWait += g.wait; sumAway += g.away; sumShift += sh.workday ? sh.b - sh.a : 0;
      const u = (S.usage || {})[dfDayKey(d0)]; if (u) for (const [cat, v] of Object.entries(u.c)) { active += v; if (cat === "comms") comms += v; }
      const reached = dfGoalMs(S, d0, d0 + DFX_DAY, now) >= goal; if (reached) hitDays++;
      if (recent5.length < 5 && sh.workday) recent5.push(reached);
      for (const s of g.segs) { if (s.type === "ok" || s.type === "over") addHours(focusByHour, s.s, s.e); if (s.type === "bad") addHours(lostByHour, s.s, s.e); }
    }
    const sess = S.sessions.filter(x => x.e > today - 14*DFX_DAY).map(x => x.e - x.s);
    const avgSession = sess.length ? sess.reduce((p, q) => p + q, 0) / sess.length : 0;
    const deepShare = sess.length ? sess.filter(x => x >= 50*6e4).length / sess.length : 0;
    let bestH = -1, bestV = 0;
    for (let h = 0; h < 23; h++) { const v = focusByHour[h] + focusByHour[h+1]; if (v > bestV) { bestV = v; bestH = h; } }
    let leakH = -1, leakV = 0;
    for (let h = 0; h < 24; h++) if (lostByHour[h] > leakV) { leakV = lostByHour[h]; leakH = h; }
    const avgDay = days ? sumFocus / days : 0;
    const meetPct = sumShift ? sumMeet / sumShift : 0;

    // Pace for today
    let pace;
    if (done >= goal) pace = {state:"done", text:`Goal reached. ${dfxDur(done)} of focus today; anything more is a bonus.`};
    else if (t.inShift) {
      const left = t.sh.b - now, need = remaining / left;
      if (need <= 0.6) pace = {state:"good", text:`On track: focus ${dfxDur(remaining)} of the ${dfxDur(left)} left in your shift (${Math.round(need*100)}%).`};
      else if (need <= 1) pace = {state:"tight", text:`Tight: you need ${dfxDur(remaining)} of the ${dfxDur(left)} left (${Math.round(need*100)}%). Start now and park chats.`};
      else pace = {state:"behind", text:`${dfxDur(goal)} won't fit in this shift: ${dfxDur(remaining)} needed, ${dfxDur(left)} left. Get as close as you can, or plan ${dfxDur(remaining - left)} overtime.`};
    } else if (t.sh.workday && now < t.sh.a) {
      const len = t.sh.b - t.sh.a;
      pace = {state:"plan", text:`Plan: ${dfxDur(goal)} in a ${dfxDur(len)} shift is ${Math.round(goal/len*100)}% focus. Try ${goal >= 4*36e5 ? "3 blocks of 100 min" : "3 blocks of 50 min"} with short breaks.`};
    } else pace = {state:"off", text:`${dfxDur(done)} focused today${remaining ? `, ${dfxDur(remaining)} short of your goal` : ""}.`};

    // Tips, most useful first
    const tips = [];
    if (days < 3) tips.push(`Coaching gets sharper after a few tracked shifts. ${desktop ? "Leave Deep Focus running all day" : "Keep this page open during your shift"} so every minute is measured.`);
    if (sess.length >= 4 && avgSession < 35*6e4) tips.push(`Your sessions average ${dfxDur(avgSession)}. Deep work needs longer runs; aim for 50–90 minutes before a break.`);
    if (leakH >= 0 && leakV > 45*6e4) tips.push(`Most lost time happens around ${dfxHr(leakH)}–${dfxHr((leakH+1)%24)}. Start a session just before then.`);
    if (bestH >= 0 && bestV > 60*6e4) tips.push(`Your best focus window is ${dfxHr(bestH)}–${dfxHr((bestH+2)%24)}. Block it in Outlook/Teams as Focus time so meetings land elsewhere.`);
    if (meetPct > 0.25) tips.push(`Meetings take ${Math.round(meetPct*100)}% of your shift. Shortening or declining one daily meeting frees about ${dfxDur(sumMeet/Math.max(1,days)*0.3)} a day.`);
    if (days >= 3 && sumIdle / days > 45*6e4) tips.push(`About ${dfxDur(sumIdle/days)} of each shift goes untracked. ${desktop ? "Turn on Launch at Windows startup" : "Open the tracker at the start of your shift"} for an honest picture.`);
    if (recent5.length >= 3 && recent5.filter(Boolean).length <= 1) tips.push(`You've hit ${dfxDur(goal)} on ${recent5.filter(Boolean).length} of the last ${recent5.length} workdays. Front-load: get 2h done before your first meeting.`);
    if (recent5.length >= 3 && recent5.filter(Boolean).length >= 4) tips.push(`Strong week: ${recent5.filter(Boolean).length} of ${recent5.length} days at goal. Keep the same morning routine.`);
    const ints = dfStopTotals(S, now, today - 14*DFX_DAY, today).filter(x => x.c === "work");
    if (ints.length && ints[0].t > 60*6e4) tips.push(`"${ints[0].l}" interrupted you ${ints[0].n} times for ${dfxDur(ints[0].t)} in the last two weeks. Worth raising with your lead if it keeps happening.`);
    if (days >= 2 && sumWait / days > 15*6e4) tips.push(`Waiting on Revit averages ${dfxDur(sumWait/days)} a day. Sync at natural breaks, open only the worksets you need, and raise model size with your BIM lead if opening keeps growing.`);
    if (active > 2*36e5 && comms / active > 0.3) tips.push(`Email and chat take ${Math.round(comms/active*100)}% of your active computer time. Check them at set times (for example 9:00, 12:00, 14:30) instead of all day.`);
    if (!tips.length) tips.push(`Protect your first 2 hours: no email or chat until your first block is done.`);

    return {done, goal, remaining, pace, days, avgDay, hitDays, avgSession, deepShare,
      bestWindow: bestH >= 0 && bestV > 0 ? `${dfxHr(bestH)}–${dfxHr((bestH+2)%24)}` : "—",
      avgMeet: days ? sumMeet / days : 0, avgLost: days ? sumLost / days : 0, avgWait: days ? sumWait / days : 0, tips: tips.slice(0, 4)};
  }
  // ---------- Tasks: pick a task, start/stop as often as needed, finish → next task ----------
  const dfTaskIdOk = id => typeof id === "string" && /^[a-z0-9]{6,20}$/.test(id);
  const dfNewTaskId = () => (Date.now().toString(36) + Math.random().toString(36).slice(2, 8)).slice(0, 16);
  function dfSanTasks(raw){
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    return raw.filter(t => t && dfTaskIdOk(t.id) && !seen.has(t.id) && seen.add(t.id)).slice(-1000).map(t => ({
      id: t.id, name: dfxClean(t.name, 80).trim() || "Untitled task",
      created: Number.isFinite(t.created) ? t.created : Date.now(),
      done: Number.isFinite(t.done) ? t.done : null,
      p: typeof t.p === "string" ? dfxClean(t.p, 60).trim() : ""
    }));
  }
  const dfTask = (S, id) => (S.tasks || []).find(t => t.id === id) || null;
  function dfCurTask(S){ const t = dfTask(S, S.currentTask); return t && !t.done ? t : null; }
  const dfOpenTasks = S => (S.tasks || []).filter(t => !t.done);
  function dfTaskTime(S, id, now, a, b){
    a = a ?? -Infinity; b = b ?? Infinity;
    let ms = 0, n = 0;
    for (const x of S.sessions) if (x.k === id) { const s = Math.max(x.s, a), e = Math.min(x.e, b); if (e > s) { ms += e - s; n++; } }
    if (S.running && S.running.k === id && now > S.running.s) { const s = Math.max(S.running.s, a), e = Math.min(now, b); if (e > s) { ms += e - s; n++; } }
    return {ms, n};
  }
  function dfAddTask(S, name, proj){
    const t = {id: dfNewTaskId(), name: dfxClean(name, 80).trim() || "Untitled task", created: Date.now(), done: null, p: typeof proj === "string" ? dfxClean(proj, 60).trim() : ""};
    if (!Array.isArray(S.tasks)) S.tasks = [];
    S.tasks.push(t);
    if (S.tasks.length > 1000) S.tasks = S.tasks.slice(-1000);
    if (!dfCurTask(S)) S.currentTask = t.id;
    return t;
  }
  // stopFn(S) must end the running session (each host has its own stop with toasts/notifications)
  function dfFinishTask(S, id, now, stopFn){
    const t = dfTask(S, id); if (!t || t.done) return null;
    if (S.running && S.running.k === id) stopFn(S);
    t.done = now;
    let next = null;
    if (S.currentTask === id) { next = dfOpenTasks(S)[0] || null; S.currentTask = next ? next.id : null; }
    return {task: t, next, total: dfTaskTime(S, id, now).ms};
  }
  // ---------- Tasks linked to Revit models ----------
  // "Tower_MEP", "tower mep" and "Tower-MEP.rvt" all count as the same model
  const dfProjKey = p => String(p || "").toLowerCase().replace(/\.(rvt|rfa|rte)$/, "").replace(/[\s_.\-]+/g, " ").trim();
  const dfProjMatch = (a, b) => !!dfProjKey(a) && dfProjKey(a) === dfProjKey(b);
  // The open task linked to this model that you worked on most recently
  function dfTaskForProject(S, proj){
    if (!dfProjKey(proj)) return null;
    let best = null, bestT = -Infinity;
    for (const t of dfOpenTasks(S)) {
      if (!dfProjMatch(t.p, proj)) continue;
      let last = t.created || 0;
      for (const x of S.sessions) if (x.k === t.id && x.e > last) last = x.e;
      if (S.running && S.running.k === t.id) last = Infinity;
      if (last > bestT) { bestT = last; best = t; }
    }
    return best;
  }
  // Model names seen so far (Revit time, waits, crashes, linked tasks), most used first
  function dfKnownProjects(S){
    const m = new Map();
    const add = (p, w) => { p = dfxClean(p, 60).trim(); const k = dfProjKey(p); if (!k) return; const o = m.get(k); if (o) o.w += w; else m.set(k, {p, w}); };
    for (const t of S.tasks || []) add(t.p, 36e5);
    for (const u of Object.values(S.usage || {})) for (const [p, v] of Object.entries((u && u.p) || {})) add(p, Number(v) || 0);
    for (const w of S.waits || []) add(w.d, 6e4);
    for (const c of S.crashes || []) add(c.p, 6e4);
    return [...m.values()].sort((a, b) => b.w - a.w).slice(0, 40).map(o => o.p);
  }
  // ---------- Stop reasons: why a session stopped (break, phone call, model issue...) ----------
  const DF_DEF_REASONS = [
    {id:"phone", label:"Phone call", cat:"work"}, {id:"coord", label:"Coordination call", cat:"work"},
    {id:"model", label:"Issue with the model", cat:"work"}, {id:"rework", label:"Design mistake / rework", cat:"work"},
    {id:"info", label:"Waiting for info", cat:"work"}, {id:"it", label:"IT / software issue", cat:"work"},
    {id:"help", label:"Helping a colleague", cat:"work"},
    {id:"break", label:"Break", cat:"personal"}, {id:"coffee", label:"Coffee / tea", cat:"personal"},
    {id:"toilet", label:"Toilet", cat:"personal"}, {id:"lunch", label:"Lunch", cat:"personal"},
    {id:"leave", label:"Personal leave", cat:"personal"}
  ];
  const dfReasonIdOk = id => typeof id === "string" && /^[a-z0-9_-]{1,16}$/.test(id);
  function dfSanReasons(raw){
    if (!Array.isArray(raw) || !raw.length) return DF_DEF_REASONS.map(r => ({...r}));
    const seen = new Set(), out = [];
    for (const r of raw) {
      if (!r || !dfReasonIdOk(r.id) || seen.has(r.id)) continue;
      seen.add(r.id);
      out.push({id: r.id, label: dfxClean(r.label, 30).trim() || "Other", cat: r.cat === "personal" ? "personal" : "work"});
      if (out.length >= 20) break;
    }
    return out.length ? out : DF_DEF_REASONS.map(r => ({...r}));
  }
  function dfSanStops(raw){
    if (!Array.isArray(raw)) return [];
    return raw.filter(x => x && Number.isFinite(x.s) && x.s <= Date.now() && dfReasonIdOk(x.r))
      .slice(-3000).map(x => ({s: Math.round(x.s), r: x.r, l: dfxClean(x.l, 30), c: x.c === "personal" ? "personal" : "work"}));
  }
  function dfAddStop(S, s, reason){
    if (!reason || !dfReasonIdOk(reason.id)) return;
    if (!Array.isArray(S.stops)) S.stops = [];
    S.stops = S.stops.filter(x => Math.abs(x.s - s) > 1000);   // re-answering replaces
    S.stops.push({s, r: reason.id, l: reason.label, c: reason.cat === "personal" ? "personal" : "work"});
    S.stops.sort((p, q) => p.s - q.s);
    if (S.stops.length > 3000) S.stops = S.stops.slice(-3000);
  }
  // Longest a reason can last (minutes); after that the time counts as lost again
  const DF_STOP_CAPS = {coffee: 15, toilet: 10, break: 20, lunch: 60, leave: 600, phone: 30, coord: 60, model: 60, rework: 60, info: 60, it: 60, help: 30, crash: 30};
  const dfStopCap = x => DF_STOP_CAPS[x.r] || (x.c === "personal" ? 30 : 60);
  // Each stop lasts until the next focus session or meeting, the next stop, the end of the shift, or now
  function dfStopList(S, now, a, b){
    const stops = (S.stops || []).filter(x => x.s >= a - DFX_DAY && x.s < b).sort((p, q) => p.s - q.s);
    if (!stops.length) return [];
    const starts = S.sessions.map(x => x.s).concat((S.meetings || []).map(m => m.s));
    if (S.running) starts.push(S.running.s);
    if (S.meetingNow) starts.push(S.meetingNow.s);
    starts.sort((p, q) => p - q);
    // A reason only lasts while Deep Focus is running: closing the app (or sleep) ends it
    const pres = dfxMerge(dfxIn(S.presence || [], a - DFX_DAY, b + 1).map(p => ({s: p.s, e: p.e})));
    const out = [];
    for (let i = 0; i < stops.length; i++) {
      const x = stops[i], sh = dfShift(S, x.s);
      if (x.r === "end" || x.s >= sh.b) continue;        // "end" = finished, nothing after it is explained
      let e = Math.min(now, sh.b, i + 1 < stops.length ? stops[i+1].s : Infinity);
      for (const t of starts) if (t > x.s) { e = Math.min(e, t); break; }
      if ((S.presence || []).length) {
        const blk = pres.find(p => p.s <= x.s + 60e3 && p.e >= x.s - 60e3);
        e = blk ? Math.min(e, blk.e) : x.s;
      }
      e = Math.min(e, x.s + dfStopCap(x) * 6e4);         // a reason can't run on forever
      const s0 = Math.max(x.s, sh.a);
      if (e - s0 >= 30e3) out.push({s: s0, e, c: x.c, r: x.r, l: x.l});
    }
    return out;
  }
  // Per-reason totals in [a,b)
  function dfStopTotals(S, now, a, b){
    const by = {};
    for (const x of dfStopList(S, now, a, b)) {
      const s = Math.max(x.s, a), e = Math.min(x.e, b); if (e <= s) continue;
      const k = x.r, o = by[k] || (by[k] = {r: x.r, l: x.l, c: x.c, n: 0, t: 0});
      o.n++; o.t += e - s;
    }
    return Object.values(by).sort((p, q) => q.t - p.t);
  }
  // ---------- Your own reminders: at a time on chosen days, or every N minutes ----------
  const dfHMok = s => typeof s === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
  function dfSanCustom(raw){
    if (!Array.isArray(raw)) return [];
    const out = [], seen = new Set();
    for (const r of raw.slice(0, 30)) {
      if (!r || !dfTaskIdOk(r.id) || seen.has(r.id)) continue;
      seen.add(r.id);
      out.push({
        id: r.id, text: dfxClean(r.text, 60).trim() || "Reminder",
        type: r.type === "every" ? "every" : "time",
        time: dfHMok(r.time) ? r.time : "12:30",
        days: Array.isArray(r.days) ? [...new Set(r.days.filter(d => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : [1,2,3,4,5],
        every: Number.isFinite(+r.every) ? Math.min(480, Math.max(10, Math.round(+r.every))) : 60,
        shiftOnly: r.shiftOnly !== false, on: r.on !== false,
        logAs: dfReasonIdOk(r.logAs) ? r.logAs : "",
        last: Number.isFinite(r.last) ? r.last : 0, snooze: Number.isFinite(r.snooze) ? r.snooze : 0
      });
    }
    return out;
  }
  function dfNewReminder(S, o){
    if (!Array.isArray(S.custom)) S.custom = [];
    if (S.custom.length >= 30) return null;
    const r = dfSanCustom([{...o, id: dfNewTaskId()}])[0];
    S.custom.push(r); return r;
  }
  // Returns reminders that are due now and marks them fired (caller saves)
  function dfDueReminders(S, now, opts){
    const due = [], sh = dfShift(S, now), inShift = sh.workday && now >= sh.a && now < sh.b;
    for (const r of S.custom || []) {
      if (!r.on) continue;
      if (r.snooze) { if (now >= r.snooze) { r.snooze = 0; due.push({r, late: false}); } continue; }
      if (r.type === "time") {
        const d0 = dfxSOD(now);
        if (!r.days.includes(new Date(d0).getDay())) continue;
        const t = d0 + dfxHM(r.time);
        if (now >= t && now - t <= 60*6e4 && r.last < t) { r.last = now; due.push({r, late: now - t > 3*6e4, at: t}); }
      } else {
        if ((r.shiftOnly && !inShift) || (opts && opts.away)) { r.last = now; continue; }   // away counts as the break
        if (!r.last || now - r.last > 2*r.every*6e4 + 36e5) { r.last = now; continue; }     // (re)start counting
        if (now - r.last >= r.every*6e4) { r.last = now; due.push({r, late: false}); }
      }
    }
    return due;
  }
  function dfRemWhen(r){
    if (r.type === "every") return `Every ${r.every >= 60 && r.every % 60 === 0 ? (r.every/60) + " h" : r.every + " min"}${r.shiftOnly ? " during your shift" : ""}`;
    const d = r.days.join(",");
    const days = d === "1,2,3,4,5" ? "Weekdays" : d === "0,1,2,3,4,5,6" ? "Every day" : d === "0,6" ? "Weekends" : r.days.map(i => ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"][i]).join(", ");
    const t = new Date(2026, 0, 1, +r.time.slice(0,2), +r.time.slice(3)).toLocaleTimeString([], {hour:"numeric", minute:"2-digit"});
    return `${days} at ${t}`;
  }
  // ---------- Repair: a session must not run through a time the app wasn't running ----------
  // (PC asleep, shut down, restarted overnight). Cuts sessions at gaps of 5+ min in the heartbeat.
  function dfRepairGaps(S, now, since){
    const P = dfxMerge((S.presence || []).map(p => ({s:p.s, e:p.e})));
    if (!P.length) return false;
    const GAP = 5*6e4;
    const gapsIn = (s, e) => {
      const out = [];
      for (const u of dfxMinus(s, e, P)) {
        if (u.e - u.s < GAP) continue;
        const before = P.some(p => p.e <= u.s + 1000 && p.e >= s - 6e4);   // the app was running just before
        const after = P.some(p => p.s >= u.e - 1000 && p.s <= e + 6e4);    // and came back during the session
        if (before && after) out.push(u);
      }
      return out;
    };
    let changed = false;
    const keep = [];
    for (const x of S.sessions) {
      if (x.e < since) { keep.push(x); continue; }
      const g = gapsIn(x.s, x.e);
      if (!g.length) { keep.push(x); continue; }
      changed = true;
      for (const p of dfxMinus(x.s, x.e, g)) if (p.e - p.s >= 60e3) keep.push({...x, s: p.s, e: p.e});
    }
    if (S.running && S.running.s < now) {
      const g = gapsIn(S.running.s, now);
      if (g.length) {
        changed = true;
        const last = g[g.length-1];
        for (const p of dfxMinus(S.running.s, last.s, g)) if (p.e - p.s >= 60e3 && !(S.running.autoF && !dfAutoWindow(S, p.s))) keep.push({s: p.s, e: p.e, t: S.running.t, x: false, ...(S.running.k ? {k: S.running.k} : {})});
        S.running = {...S.running, s: last.e};
      }
    }
    if (changed) S.sessions = keep.sort((p, q) => p.s - q.s);
    return changed;
  }
  // Auto-focus only starts near working hours: from 1 h before the shift to 4 h after it
  function dfAutoWindow(S, now){ const sh = dfShift(S, now); return now >= sh.a - 36e5 && now <= sh.b + 4*36e5; }
  // ---------- Revit crashes (detected from Revit's journal, or reported by the user) ----------
  const DF_CRASH_REASON = {id: "crash", label: "Revit crash", cat: "work"};
  function dfSanCrashes(raw){
    if (!Array.isArray(raw)) return [];
    return raw.filter(c => c && Number.isFinite(c.t) && c.t <= Date.now()).slice(-500)
      .map(c => ({t: Math.round(c.t), p: dfxClean(c.p, 60), k: c.k === "user" ? "user" : "crash"}));
  }
  function dfAddCrash(S, c){
    if (!Array.isArray(S.crashes)) S.crashes = [];
    if (S.crashes.some(x => Math.abs(x.t - c.t) < 6e4)) return false;
    S.crashes.push({t: Math.round(c.t), p: dfxClean(c.p, 60), k: c.k === "user" ? "user" : "crash"});
    S.crashes.sort((p, q) => p.t - q.t);
    if (S.crashes.length > 500) S.crashes = S.crashes.slice(-500);
    return true;
  }
  function dfRemoveCrash(S, t){ S.crashes = (S.crashes || []).filter(x => Math.abs(x.t - t) >= 6e4); }
  // ---------- Lost time while working on a task ----------
  // For each day the task was worked on: from its first start to its last stop (or now, if it is
  // still the current task), every minute that wasn't focus or a meeting counts as lost for the task
  // (unexplained time, interruptions, breaks, Revit waits and time away from the PC).
  const DF_LOSTY = new Set(["bad", "int", "brk", "wait", "away"]);
  function dfTaskLost(S, id, now){
    const byDay = new Map();
    const add = (s, e) => { const d = dfxSOD(s); const o = byDay.get(d); if (o) { o.a = Math.min(o.a, s); o.b = Math.max(o.b, e); } else byDay.set(d, {a: s, b: e}); };
    for (const x of S.sessions) if (x.k === id && x.s > now - 62*DFX_DAY) add(x.s, x.e);
    if (S.running && S.running.k === id) add(S.running.s, now);
    const today = byDay.get(dfxSOD(now));
    if (today && S.currentTask === id && !(dfTask(S, id) || {}).done) today.b = now;
    let lost = 0;
    for (const [d, w] of byDay) {
      const g = dfSegs(S, Math.min(now, d + DFX_DAY - 1));
      for (const sg of g.segs) if (DF_LOSTY.has(sg.type)) { const s = Math.max(sg.s, w.a), e = Math.min(sg.e, w.b); if (e > s) lost += e - s; }
    }
    return lost;
  }
