// Deep Focus report. Renders a print-ready report for a day, a week, a month or any date range.
// H: helpers {segs, goalMs, totals, shift, sod, DAY}; opts: {desktop, save(), pdf(file), csv(text,file), copy(text), close()}
(() => {
  "use strict";
  const DAY = 864e5;
  const pad = n => String(n).padStart(2, "0");
  const dur = ms => { const m = Math.round(ms/6e4); if (m < 60) return m + "m"; const h = Math.floor(m/60), r = m%60; return r ? `${h}h ${r}m` : `${h}h`; };
  const hrs = ms => (ms/36e5).toFixed(2);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const monthKey = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}`;
  const fmtDay = (d, o) => d.toLocaleDateString([], o);
  const safeName = s => String(s).replace(/[^\w \-]+/g, "").trim() || "report";

  function firstTracked(S){
    let t = Infinity;
    for (const p of S.presence || []) t = Math.min(t, p.s);
    for (const x of S.sessions) if (!x.x) t = Math.min(t, x.s);
    for (const m of S.meetings || []) t = Math.min(t, m.s);
    if (S.running) t = Math.min(t, S.running.s);
    return t;
  }
  const ymd = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`; };
  const addDays = (t, n) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime(); };
  const dayStart = t => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
  // First day of the week follows the user's region (Monday in most of Europe, Sunday in the US, Saturday in much of the Gulf).
  const FIRST = (() => { try { const l = new Intl.Locale(navigator.language); const w = l.getWeekInfo ? l.getWeekInfo() : l.weekInfo; const f = w && w.firstDay; return Number.isInteger(f) ? f % 7 : 1; } catch { return 1; } })();
  const DOW = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
  const weekStart = t => { const d = new Date(dayStart(t)); return addDays(d.getTime(), -((d.getDay() - FIRST + 7) % 7)); };
  // A report period: a = first day (start), b = day after the last day (start)
  function makeRange(kind, a, b){
    const A = new Date(a), L = new Date(addDays(b, -1));
    let title, eyebrow, key;
    if (kind === "month") { title = A.toLocaleDateString([], {month:"long", year:"numeric"}); eyebrow = "Monthly focus report"; key = `${A.getFullYear()}-${pad(A.getMonth()+1)}`; }
    else {
      key = `${ymd(a)}_${ymd(addDays(b, -1))}`;
      if (kind === "day") { title = A.toLocaleDateString([], {weekday:"long", day:"numeric", month:"long", year:"numeric"}); eyebrow = "Daily focus report"; }
      else { title = `${fmtDay(A, {day:"numeric", month:"short"})} – ${fmtDay(L, {day:"numeric", month:"short", year:"numeric"})}`; eyebrow = kind === "week" ? "Weekly focus report" : "Focus report"; }
    }
    return {kind, a, b, title, eyebrow, key, days: Math.round((b - a) / DAY)};
  }
  const monthRange = t => { const d = new Date(t); return makeRange("month", new Date(d.getFullYear(), d.getMonth(), 1).getTime(), new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime()); };
  const dayRange = t => makeRange("day", dayStart(t), addDays(dayStart(t), 1));
  const weekRange = t => makeRange("week", weekStart(t), addDays(weekStart(t), 7));
  function parseYMD(s){ const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ""); return m ? new Date(+m[1], +m[2]-1, +m[3]).getTime() : NaN; }

  function compute(S, H, range, now){
    if (range instanceof Date) range = monthRange(range.getTime());
    const today = H.sod(now), goal = S.goal * 6e4;
    const auto = firstTracked(S);
    const manual = parseYMD(S.report?.from);
    const start = Number.isFinite(manual) ? manual : (Number.isFinite(auto) ? H.sod(auto) : today + DAY);
    const days = [];
    for (let d0 = range.a; d0 < range.b; d0 = addDays(d0, 1)) {
      const i = new Date(d0).getDate();
      const sh = H.shift(S, d0);
      const r = {i, d0, date: new Date(d0), workday: sh.workday, shiftMs: sh.b - sh.a, focus:0, meet:0, over:0, lost:0, idle:0, wait:0, away:0, int:0, brk:0, goalMs:0, hit:false, status:"future"};
      if (d0 > today) { days.push(r); continue; }
      if (d0 < start) { r.status = "nottracked"; days.push(r); continue; }
      const g = H.segs(S, Math.min(now, d0 + DAY - 1));
      r.focus = g.focused; r.over = g.over; r.meet = g.meet; r.lost = g.lost; r.idle = g.idle; r.wait = g.wait || 0; r.away = g.away || 0; r.int = g.int || 0; r.brk = g.brk || 0;
      r.goalMs = H.goalMs(S, d0, d0 + DAY, now); r.hit = r.goalMs >= goal;
      const any = g.focused + g.over + g.meet + g.lost + r.wait + r.away + r.int + r.brk > 0;
      if (!sh.workday) r.status = any ? "extra" : "off";
      else r.status = any ? (d0 === today ? "today" : "tracked") : "nodata";
      days.push(r);
    }
    const tracked = days.filter(d => d.status === "tracked" || d.status === "today" || d.status === "extra");
    const work = days.filter(d => d.workday && d.status !== "future");
    const workTracked = tracked.filter(d => d.workday);
    const sum = k => tracked.reduce((t, d) => t + d[k], 0);
    const totFocus = sum("focus") + sum("over");
    const shiftTracked = workTracked.reduce((t, d) => t + d.focus + d.lost + d.meet, 0);
    const hitDays = workTracked.filter(d => d.hit).length;
    const sessions = S.sessions.filter(x => !x.x && x.s >= range.a && x.s < range.b && x.s >= start);
    const longest = sessions.reduce((m, x) => Math.max(m, x.e - x.s), 0);
    const atSessGoal = sessions.filter(x => x.e - x.s >= (S.sessionGoal || 50) * 6e4).length;
    const best = workTracked.reduce((b, d) => (!b || d.focus + d.over > b.focus + b.over) ? d : b, null);
    let firstT = tracked[0]?.d0, lastT = tracked[tracked.length-1]?.d0;
    // Revit waits this month
    const m0 = Math.max(range.a, start), m1 = range.b;
    const waits = (S.waits || []).filter(w => w.s >= m0 && w.s < m1);
    const byKind = {};
    for (const w of waits) { const b = byKind[w.k] || (byKind[w.k] = {n:0, t:0, max:0}); const d = w.e - w.s; b.n++; b.t += d; b.max = Math.max(b.max, d); }
    const opens = {};
    for (const w of waits) if (w.k === "open" && w.d) { const o = opens[w.d] || (opens[w.d] = {n:0, t:0}); o.n++; o.t += w.e - w.s; }
    const slowOpen = Object.entries(opens).map(([d, o]) => ({d, avg: o.t / o.n, n: o.n})).sort((p, q) => q.avg - p.avg).slice(0, 3);
    const waitByDoc = {};
    for (const w of waits) if (w.d) waitByDoc[w.d] = (waitByDoc[w.d] || 0) + (w.e - w.s);
    const stopTot = H.stopTotals ? H.stopTotals(S, now, m0, m1) : [];
    const crashes = (S.crashes || []).filter(c => c.t >= m0 && c.t < m1);
    // Tasks with time this month, or completed this month
    const taskRows = [];
    for (const t of S.tasks || []) {
      const inMonth = {ms: 0, n: 0};
      for (const x of S.sessions) if (x.k === t.id && x.s >= m0 && x.s < m1) { inMonth.ms += x.e - x.s; inMonth.n++; }
      const doneHere = t.done && t.done >= m0 && t.done < m1;
      if (!inMonth.ms && !doneHere) continue;
      let total = 0, first = Infinity;
      for (const x of S.sessions) if (x.k === t.id) { total += x.e - x.s; first = Math.min(first, x.s); }
      taskRows.push({name: t.name, p: t.p || "", done: t.done, doneHere, month: inMonth.ms, sessions: inMonth.n, total, first, lost: H.taskLost ? H.taskLost(S, t.id, now) : 0});
    }
    taskRows.sort((p, q) => (q.doneHere - p.doneHere) || (q.month - p.month));
    // Task time grouped by Revit model
    const taskByModel = {};
    for (const t of taskRows) if (t.p) { const o = taskByModel[t.p] || (taskByModel[t.p] = {ms: 0, n: 0}); o.ms += t.month; o.n++; }
    // App and project time this month
    const apps = {}, projects = {};
    for (const [k, u] of Object.entries(S.usage || {})) {
      const t = new Date(+k.slice(0,4), +k.slice(5,7) - 1, +k.slice(8,10)).getTime();
      if (t < m0 - DAY + 1 || t >= m1) continue;
      for (const [c, v] of Object.entries(u.c || {})) apps[c] = (apps[c] || 0) + v;
      for (const [p, v] of Object.entries(u.p || {})) projects[p] = (projects[p] || 0) + v;
    }
    return {range, days, goal, start, m0, m1, sessionList: sessions, tracked, work, workTracked, totFocus,
      totMeet: sum("meet"), totOver: sum("over"), totLost: sum("lost"), totIdle: sum("idle"), totWait: sum("wait"), totAway: sum("away"),
      byKind, slowOpen, waitByDoc, apps, projects, waitCount: waits.length, taskRows, taskByModel, stopTot, crashes, totInt: sum("int"), totBrk: sum("brk"),
      avgFocus: workTracked.length ? workTracked.reduce((t, d) => t + d.focus + d.over, 0) / workTracked.length : 0,
      avgLost: workTracked.length ? workTracked.reduce((t, d) => t + d.lost, 0) / workTracked.length : 0,
      share: shiftTracked ? workTracked.reduce((t, d) => t + d.focus, 0) / shiftTracked : 0,
      hitDays, sessions: sessions.length, avgSession: sessions.length ? sessions.reduce((t, x) => t + x.e - x.s, 0) / sessions.length : 0,
      longest, atSessGoal, best, firstT, lastT};
  }

  const KIND = {open:"Opening", sync:"Syncing", save:"Saving", export:"Exporting", busy:"Busy (auto-detected)"};
  const APP = {design:"Design apps", docs:"Documents", comms:"Email & chat", web:"Web", other:"Other"};
  function summaryText(S, R){

    const period = R.firstT ? `${fmtDay(new Date(R.firstT), {day:"numeric", month:"short"})} – ${fmtDay(new Date(R.lastT), {day:"numeric", month:"short"})}` : "no tracked days";
    const L = [
      `${R.range.eyebrow} — ${R.range.title}`,
      S.report?.name ? `Prepared by: ${S.report.name}` : null,
      `Tracked: ${period} (${R.workTracked.length} of ${R.work.length} workdays so far)`,
      `Shift: ${S.shift.start}–${S.shift.end} · goal ${dur(R.goal)} deep focus per day`,
      ``,
      `Deep focus: ${dur(R.totFocus)} total · average ${dur(R.avgFocus)} per tracked workday`,
      `Days at ${dur(R.goal)} goal: ${R.hitDays} of ${R.workTracked.length}${R.workTracked.length ? ` (${Math.round(R.hitDays / R.workTracked.length * 100)}%)` : ""}`,
      `Share of tracked shift time in deep focus: ${Math.round(R.share * 100)}%`,
      `Meetings: ${dur(R.totMeet)} · Overtime focus: ${dur(R.totOver)} · Lost: ${dur(R.avgLost)} per day`,
      R.totWait ? `Waiting on Revit: ${dur(R.totWait)} (${Object.entries(R.byKind).sort((p, q) => q[1].t - p[1].t).map(([k, b]) => `${KIND[k] || k} ${dur(b.t)}`).join(", ")})` : null,
      Object.keys(R.projects).length ? `Projects: ${Object.entries(R.projects).sort((p, q) => q[1] - p[1]).slice(0, 4).map(([p, v]) => `${p} ${dur(v)}`).join(" · ")}` : null,
      R.best ? `Best day: ${fmtDay(R.best.date, {weekday:"short", day:"numeric", month:"short"})} — ${dur(R.best.focus + R.best.over)}` : null,
      R.sessions ? `Sessions reaching the ${S.sessionGoal || 50}-minute goal: ${R.atSessGoal} of ${R.sessions} (longest ${dur(R.longest)})` : null
    ].filter(x => x !== null);
    { const work = R.stopTot.filter(x => x.c === "work"), pers = R.stopTot.filter(x => x.c === "personal");
      if (work.length) L.push(`Interruptions: ${work.slice(0, 5).map(x => `${x.l} ${dur(x.t)} (${x.n})`).join(", ")}`);
      if (pers.length) L.push(`Personal breaks: ${dur(pers.reduce((p, q) => p + q.t, 0))} in total`); }
    if (R.crashes.length) L.push(`Revit crashes: ${R.crashes.length}` + ((R.stopTot.find(x => x.r === "crash") || {}).t ? ` (${dur(R.stopTot.find(x => x.r === "crash").t)} lost to recovery)` : ""));
    if (R.taskRows.length) {
      const dn = R.taskRows.filter(t => t.doneHere);
      L.push("", `Tasks completed: ${dn.length}` + (R.taskRows.length - dn.length ? ` · in progress: ${R.taskRows.length - dn.length}` : ""));
      for (const t of R.taskRows.slice(0, 12)) L.push(`- ${t.name}${t.p ? " [" + t.p + "]" : ""}: ${dur(t.month)}${t.doneHere ? " (completed " + fmtDay(new Date(t.done), {day:"numeric", month:"short"}) + ")" : " (in progress)"}`);
    }
    const note = (S.report?.notes || {})[R.range.key];
    if (note) L.push("", "Notes:", note);
    return L.join("\n");
  }

  function csvText(R){
    const rows = [["Date","Weekday","Status","Focus (h)","Meetings (h)","Overtime (h)","Revit wait (h)","Lost (h)","Away (h)","Untracked (h)","Goal met"]];
    const label = {nottracked:"Not tracked", off:"Day off", nodata:"No data", tracked:"Tracked", today:"Today (partial)", extra:"Extra day", future:"Future"};
    for (const d of R.days) {
      if (d.status === "future") continue;
      const has = !["nottracked","off","nodata"].includes(d.status);
      rows.push([ymd(d.d0), fmtDay(d.date, {weekday:"short"}), label[d.status],
        has ? hrs(d.focus) : "", has ? hrs(d.meet) : "", has ? hrs(d.over) : "", has ? hrs(d.wait) : "", has ? hrs(d.lost) : "", has ? hrs(d.away) : "", has ? hrs(d.idle) : "",
        has && d.workday ? (d.hit ? "Yes" : "No") : ""]);
    }
    if (R.crashes.length) {
      rows.push([], ["Revit crash", "Model", "Detected"]);
      for (const c of R.crashes) rows.push([new Date(c.t).toISOString().replace("T", " ").slice(0, 16), c.p || "", c.k === "crash" ? "Automatically" : "Reported"]);
    }
    if (R.taskRows.length) {
      rows.push([], ["Task","Revit model","Status","Completed","In period (h)","Sessions","Total (h)","Paused (h)"]);
      for (const t of R.taskRows) rows.push([t.name, t.p, t.done ? "Completed" : "In progress", t.done ? new Date(t.done).toISOString().slice(0, 10) : "", hrs(t.month), String(t.sessions), hrs(t.total), hrs(t.lost)]);
    }
    return rows.map(r => r.map(c => /[",\n]/.test(c) ? `"${String(c).replace(/"/g, '""')}"` : c).join(",")).join("\r\n");
  }

  const SEG_NAME = {ok:"Deep focus", over:"Overtime", meet:"Meeting", wait:"Waiting on Revit", int:"Interruption", brk:"Break", bad:"Unexplained", idle:"Not tracked", away:"Away"};
  function render(root, S, H, opts){
    // One day: an hour-by-hour bar of the day, then each session with its task
    function dayTimeline(R){
      const sec = el("section", "rp-sec rp-daysec");
      sec.append(el("h2", null, "The day hour by hour"));
      const g = H.segs(S, Math.min(now, range.b - 1));
      const tl = el("div", "rp-tl");
      for (const s of g.segs) {
        const i = el("i", "t-" + s.type);
        i.style.left = g.pct(s.s).toFixed(3) + "%"; i.style.width = Math.max(0.15, g.pct(s.e) - g.pct(s.s)).toFixed(3) + "%";
        i.title = `${SEG_NAME[s.type] || s.type}${s.r ? ": " + s.r : ""} ${new Date(s.s).toLocaleTimeString([], {hour:"2-digit", minute:"2-digit"})}–${new Date(s.e).toLocaleTimeString([], {hour:"2-digit", minute:"2-digit"})}`;
        tl.append(i);
      }
      for (const t of [g.sh.a, g.sh.b]) if (t > g.A && t < g.B) { const e = el("b", "rp-tl-edge"); e.style.left = g.pct(t).toFixed(3) + "%"; tl.append(e); }
      const ax = el("div", "rp-tl-axis");
      const hours = Math.round(g.len / 36e5), step = hours > 10 ? 2 : 1;
      for (let h = 0; h <= hours; h += step) ax.append(el("span", null, new Date(g.A + h * 36e5).toLocaleTimeString([], {hour:"numeric"})));
      const leg = el("div", "rp-legend");
      const used = new Set(g.segs.map(s => s.type));
      for (const [cls, txt] of [["ok","Deep focus"],["over","Overtime"],["meet","Meetings"],...(S.smart?.revit !== false || R.totWait ? [["wait","Waiting on Revit"]] : []),["int","Interruptions"],["brk","Breaks"],["away","Away"],["bad","Unexplained"],["idle","Not tracked"]]) if (used.has(cls)) { const s = el("span"); s.append(el("i", cls === "away" ? "awy" : cls), document.createTextNode(txt)); leg.append(s); }
      sec.append(tl, ax, leg);
      const list = R.sessionList.slice().sort((p, q) => p.s - q.s);
      if (list.length) {
        sec.append(el("h2", "rp-h2gap", "Sessions"));
        const t = el("table", "rp-table rp-mini"); const th = el("tr");
        for (const h of ["Time", "Task / session", "Length"]) th.append(el("th", null, h));
        const tb = el("tbody");
        for (const x of list) {
          const tr = el("tr");
          tr.append(el("td", null, `${new Date(x.s).toLocaleTimeString([], {hour:"2-digit", minute:"2-digit"})}–${new Date(x.e).toLocaleTimeString([], {hour:"2-digit", minute:"2-digit"})}`), el("td", "rp-tname", x.t || "Focus"), el("td", "c-ok", dur(x.e - x.s)));
          tb.append(tr);
        }
        const thd = el("thead"); thd.append(th); t.append(thd, tb); sec.append(t);
      }
      return sec;
    }
    const now = Date.now();
    let range = opts.month ? monthRange(opts.month.getTime()) : monthRange(now);
    S.report = S.report || {name:"", manager:"", from:"", notes:{}};

    function draw(){
      const R = compute(S, H, range, now);
      const key = range.key;
      const one = range.kind === "day";
      root.replaceChildren();

      // ---- Toolbar (screen only) ----
      const bar = el("div", "rp-toolbar no-print");
      const left = el("div", "rp-tgroup");
      if (opts.close) { const b = el("button", "rp-btn", "← Back"); b.onclick = opts.close; left.append(b); }
      const prev = el("button", "rp-btn", "‹"); prev.setAttribute("aria-label", "Previous period");
      const next = el("button", "rp-btn", "›"); next.setAttribute("aria-label", "Next period");
      const shift = dir => {
        if (range.kind === "month") { const d = new Date(range.a); return monthRange(new Date(d.getFullYear(), d.getMonth() + dir, 1).getTime()); }
        const n = range.days;
        return makeRange(range.kind, addDays(range.a, dir * n), addDays(range.b, dir * n));
      };
      next.disabled = range.b > dayStart(now);
      prev.onclick = () => { range = shift(-1); draw(); };
      next.onclick = () => { range = shift(1); draw(); };
      const mlab = el("strong", "rp-mlab", range.title);
      left.append(prev, mlab, next);
      const right = el("div", "rp-tgroup");
      const fname = `Focus report - ${range.kind === "month" ? new Date(range.a).toLocaleDateString("en", {month:"long", year:"numeric"}) : range.key.replace("_", " to ")}${S.report.name ? " - " + S.report.name : ""}`;
      if (opts.pdf) { const b = el("button", "rp-btn primary", "Save PDF"); b.onclick = () => opts.pdf(safeName(fname) + ".pdf"); right.append(b); }
      if (opts.csv) { const b = el("button", "rp-btn", "Export CSV"); b.onclick = () => opts.csv(csvText(R), safeName(fname) + ".csv"); right.append(b); }
      const cs = el("button", "rp-btn", "Copy summary"); cs.onclick = () => opts.copy(summaryText(S, R), "Summary copied. Paste it into Teams or an email."); right.append(cs);
      if (!opts.csv) { const ct = el("button", "rp-btn", "Copy table"); ct.onclick = () => opts.copy(csvText(R).replace(/,/g, "\t"), "Table copied. Paste it into Excel."); right.append(ct); }
      bar.append(left, right);

      // Period picker: quick choices and a custom range
      const picks = el("div", "rp-picks no-print");
      const preset = (label, r) => {
        const b = el("button", "rp-pill" + (r.key === range.key && r.kind === range.kind ? " on" : ""), label);
        b.onclick = () => { range = r; draw(); }; picks.append(b);
      };
      preset("Today", dayRange(now));
      preset("Yesterday", dayRange(addDays(dayStart(now), -1)));
      preset("This week", weekRange(now));
      preset("Last week", weekRange(addDays(weekStart(now), -7)));
      preset("This month", monthRange(now));
      { const d = new Date(now); preset("Last month", monthRange(new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime())); }
      const cust = el("span", "rp-custom");
      const f1 = el("input"); f1.type = "date"; f1.id = "rpFromD"; f1.value = ymd(range.a); f1.max = ymd(now); f1.setAttribute("aria-label", "From");
      const f2 = el("input"); f2.type = "date"; f2.id = "rpToD"; f2.value = ymd(addDays(range.b, -1)); f2.max = ymd(now); f2.setAttribute("aria-label", "To");
      const go = el("button", "rp-btn", "Show");
      go.onclick = () => {
        const a = parseYMD(f1.value), z = parseYMD(f2.value);
        if (!Number.isFinite(a) || !Number.isFinite(z)) return;
        const lo = Math.min(a, z), hi = Math.max(a, z), n = Math.round((hi - lo) / DAY) + 1;
        if (n > 92) { f2.value = ymd(addDays(lo, 91)); return; }
        range = makeRange(n === 1 ? "day" : "custom", lo, addDays(hi, 1)); draw();
      };
      cust.append(el("span", "rp-hint2", "From"), f1, el("span", "rp-hint2", "to"), f2, go);
      picks.append(cust);

      const fields = el("div", "rp-fields no-print");
      const field = (label, id, val, ph, type = "text") => {
        const w = el("label", "rp-field"); w.htmlFor = id;
        const sp = el("span", null, label); const inp = el("input"); inp.id = id; inp.type = type; inp.value = val || ""; inp.placeholder = ph; inp.maxLength = 40;
        w.append(sp, inp); fields.append(w); return inp;
      };
      const fName = field("Prepared by", "rpName", S.report.name, "Your name");
      const fMgr = field("For", "rpMgr", S.report.manager, "Manager's name");
      const fFrom = field("Count from", "rpFrom", S.report.from, "", "date");
      fName.onchange = () => { S.report.name = fName.value.trim().slice(0, 40); opts.save(); draw(); };
      fMgr.onchange = () => { S.report.manager = fMgr.value.trim().slice(0, 40); opts.save(); draw(); };
      fFrom.onchange = () => { S.report.from = /^\d{4}-\d{2}-\d{2}$/.test(fFrom.value) ? fFrom.value : ""; opts.save(); draw(); };
      const hint = el("span", "rp-hint", Number.isFinite(parseYMD(S.report.from)) ? "Manual start date. Clear it to use the first day the app recorded." : `Auto: first recorded day is ${Number.isFinite(firstTracked(S)) ? fmtDay(new Date(firstTracked(S)), {day:"numeric", month:"short", year:"numeric"}) : "not yet"}.`);
      fields.append(hint);

      // ---- Paper ----
      const paper = el("article", "rp-paper");
      const head = el("header", "rp-head");
      const hl = el("div");
      hl.append(el("div", "rp-eyebrow", range.eyebrow), el("h1", "rp-title", range.title));
      const meta = [S.report.name && `Prepared by ${S.report.name}`, S.report.manager && `for ${S.report.manager}`, `${S.shift.label} ${S.shift.start}–${S.shift.end}`, `Goal ${dur(R.goal)} deep focus / day`].filter(Boolean).join(" · ");
      hl.append(el("p", "rp-meta", meta));
      const hr = el("div", "rp-period");
      hr.append(el("span", "rp-k", "Tracked period"), el("b", null, R.firstT ? `${fmtDay(new Date(R.firstT), {day:"numeric", month:"short"})} – ${fmtDay(new Date(R.lastT), {day:"numeric", month:"short"})}` : "Not started"),
        el("span", "rp-k", one ? (R.workTracked.length ? "Workday tracked" : R.work.length ? "Not tracked" : "Weekend") : `${R.workTracked.length} of ${R.work.length} workdays tracked`));
      head.append(hl, hr);
      paper.append(head);

      // KPIs
      const kpis = el("section", "rp-kpis");
      const kpi = (v, l, sub, cls) => { const k = el("div", "rp-kpi" + (cls ? " " + cls : "")); k.append(el("b", null, v), el("span", null, l)); if (sub) k.append(el("small", null, sub)); kpis.append(k); };
      kpi(dur(R.totFocus), "Deep focus", `${R.sessions} sessions`, "ok");
      if (one) {
        kpi(R.totFocus >= R.goal ? "Reached" : dur(Math.max(0, R.goal - R.totFocus)), `${dur(R.goal)} goal`, R.totFocus >= R.goal ? `${dur(R.totFocus - R.goal)} over goal` : "short of goal");
        kpi(R.longest ? dur(R.longest) : "—", "Longest session", R.sessions ? `avg ${dur(R.avgSession)}` : "—");
      } else {
        kpi(dur(R.avgFocus), "Avg per workday", R.avgFocus >= R.goal ? "Above goal" : `${dur(Math.max(0, R.goal - R.avgFocus))} below goal`);
        kpi(`${R.hitDays} / ${R.workTracked.length}`, `Days at ${dur(R.goal)}`, R.workTracked.length ? `${Math.round(R.hitDays / R.workTracked.length * 100)}% of tracked days` : "—");
      }
      kpi(`${Math.round(R.share * 100)}%`, "Shift in deep focus", "of tracked shift time");
      kpi(dur(R.totMeet), "Meetings", one ? "calls detected" : R.workTracked.length ? `${dur(R.totMeet / R.workTracked.length)} / day` : "—", "meet");
      kpi(dur(R.totOver), "Overtime focus", "outside shift hours", "over");
      kpi(dur(R.avgLost), one ? "Lost" : "Lost / day", "app open, not focusing", "bad");
      kpi(R.sessions ? `${R.atSessGoal} / ${R.sessions}` : "—", `Sessions ≥ ${S.sessionGoal || 50}m`, R.longest ? `longest ${dur(R.longest)} · avg ${dur(R.avgSession)}` : "—");
      const appTot = Object.values(R.apps).reduce((p, q) => p + q, 0);
      const topP = Object.entries(R.projects).sort((p, q) => q[1] - p[1])[0];
      // People who don't use Revit see interruptions and breaks instead of the Revit figures
      const rv = S.smart?.revit !== false || R.totWait > 0 || R.crashes.length > 0;
      paper.classList.toggle("rp-norevit", !rv);
      if (rv) kpi(R.totWait ? dur(R.totWait) : "—", "Waiting on Revit", R.waitCount ? `${R.waitCount} opens, syncs & saves` : "no waits recorded", "wait");
      else kpi(dur(R.totInt), "Interruptions", "calls, questions, model issues", "int");
      kpi(R.workTracked.length ? dur(R.totAway / R.workTracked.length) : "—", one ? "Away" : "Away / day", "idle 5+ min or locked");
      kpi(appTot ? dur(appTot) : "—", "Active on PC", appTot && R.apps.design ? `${Math.round(R.apps.design / appTot * 100)}% in design apps` : "—");
      if (rv) kpi(topP ? topP[0] : "—", "Top project", topP ? dur(topP[1]) + " in Revit" : "—", "proj");
      else kpi(dur(R.totBrk), "Breaks", "coffee, lunch, stretches", "brk");
      paper.append(kpis);

      // Calendar + legend
      const calWrap = el("section", "rp-sec rp-calsec");
      calWrap.append(el("h2", null, "Daily focus vs goal"));
      const cal = el("div", "rp-cal");
      for (let k = 0; k < 7; k++) cal.append(el("div", "rp-dow", DOW[(FIRST + k) % 7]));
      const offset = (new Date(range.a).getDay() - FIRST + 7) % 7;
      for (let i = 0; i < offset; i++) cal.append(el("div", "rp-cell blank"));
      for (const d of R.days) {
        const c = el("div", "rp-cell " + d.status);
        c.append(el("span", "rp-dn", String(d.i)));
        const f = d.focus + d.over;
        if (["tracked","today","extra"].includes(d.status)) {
          const ratio = Math.min(1, d.goalMs / R.goal);
          c.style.setProperty("--fillc", ["#e3f4ea", "#c6e9d4", "#a3dbba", "#7ccb9d", "#4fb87f"][Math.min(4, Math.floor(ratio * 5))]);
          if (d.hit) c.classList.add("hit");
          c.append(el("span", "rp-dv", dur(f)));
          c.title = `${fmtDay(d.date, {weekday:"long", day:"numeric", month:"long"})}: ${dur(f)} focus, ${dur(d.meet)} meetings, ${dur(d.lost)} lost`;
        } else c.append(el("span", "rp-dv", ({nottracked:"Not tracked", off:"Off", nodata:"No data", future:""})[d.status]));
        cal.append(c);
      }
      const leg = el("div", "rp-legend");
      for (const [cls, txt] of [["ok","Deep focus"],["over","Overtime"],["meet","Meetings"],...(S.smart?.revit !== false || R.totWait ? [["wait","Waiting on Revit"]] : []),["int","Interruptions"],["brk","Breaks"],["bad","Unexplained"],["idle","Not tracked"]]) { const s = el("span"); s.append(el("i", cls), document.createTextNode(txt)); leg.append(s); }
      calWrap.append(cal);

      // Stacked bars
      const barsSec = el("section", "rp-sec");
      barsSec.append(el("h2", null, "Where the hours went"));
      const maxMs = Math.max(R.goal * 1.6, ...R.days.map(d => d.focus + d.over + d.meet + d.lost + d.wait + d.int + d.brk), (R.days[0]?.shiftMs || 8*36e5));
      const chart = el("div", "rp-bars");
      const gl = el("div", "rp-goal"); gl.style.bottom = (R.goal / maxMs * 100).toFixed(2) + "%"; gl.append(el("span", null, `${dur(R.goal)} goal`));
      chart.append(gl);
      for (const d of R.days) {
        const col = el("div", "rp-col" + (d.workday ? "" : " we"));
        const st = el("div", "rp-stack");
        if (d.status === "nottracked" || d.status === "nodata") {
          const g = el("i", "idle"); g.style.height = (d.workday ? d.shiftMs / maxMs * 100 : 0).toFixed(2) + "%"; st.append(g);
        } else {
          for (const [k, cls] of [["lost","bad"],["brk","brk"],["int","int"],["meet","meet"],["wait","wait"],["over","over"],["focus","ok"]]) {
            if (!d[k]) continue; const b = el("i", cls); b.style.height = (d[k] / maxMs * 100).toFixed(2) + "%"; st.append(b);
          }
        }
        col.append(st, el("small", null, String(d.i)));
        col.title = d.status === "nottracked" ? `${d.i}: not tracked` : `${d.i}: ${dur(d.focus)} focus · ${dur(d.over)} overtime · ${dur(d.meet)} meetings · ${dur(d.wait)} Revit wait · ${dur(d.lost)} lost`;
        chart.append(col);
      }
      barsSec.append(chart, leg);
      if (range.kind === "day") paper.append(dayTimeline(R));
      else paper.append(calWrap, barsSec);

      // Interruptions & breaks
      if (R.stopTot.length) {
        const is = el("section", "rp-sec rp-ints");
        const work = R.stopTot.filter(x => x.c === "work"), pers = R.stopTot.filter(x => x.c === "personal");
        is.append(el("h2", null, "Interruptions and breaks"));
        if (work.length) {
          const t = el("table", "rp-table rp-mini"); const th = el("tr");
          for (const h of ["Work interruption", "Times", "Total", "Average"]) th.append(el("th", null, h));
          const tb = el("tbody");
          for (const x of work) { const tr = el("tr"); tr.append(el("td", null, x.l), el("td", null, String(x.n)), el("td", "c-int", dur(x.t)), el("td", null, dur(x.t / x.n))); tb.append(tr); }
          const thd = el("thead"); thd.append(th); t.append(thd, tb); is.append(t);
        }
        if (pers.length) {
          const n = pers.reduce((p, q) => p + q.n, 0), tt = pers.reduce((p, q) => p + q.t, 0);
          if (S.reportBreaks) {
            const t = el("table", "rp-table rp-mini"); const th = el("tr");
            for (const h of ["Personal break", "Times", "Total"]) th.append(el("th", null, h));
            const tb = el("tbody");
            for (const x of pers) { const tr = el("tr"); tr.append(el("td", null, x.l), el("td", null, String(x.n)), el("td", "c-brk", dur(x.t))); tb.append(tr); }
            const thd = el("thead"); thd.append(th); t.append(thd, tb); is.append(t);
          } else is.append(el("p", "rp-note", `Personal breaks: ${n} · ${dur(tt)} in total (shown as a total only).`));
        }
        paper.append(is);
      }

      // Tasks
      if (R.taskRows.length) {
        const ts = el("section", "rp-sec rp-tasks");
        const doneN = R.taskRows.filter(t => t.doneHere).length;
        ts.append(el("h2", null, `Tasks · ${doneN} completed, ${R.taskRows.length - doneN} in progress`));
        const tw = el("div", "rp-twrap"); const t = el("table", "rp-table rp-mini"); const th = el("tr");
        const hasP = R.taskRows.some(x => x.p);
        for (const h of ["Task", ...(hasP ? ["Model"] : []), "Status", range.kind === "month" ? "This month" : "In period", "Sessions", "Total time", "Paused"]) th.append(el("th", null, h));
        const tb = el("tbody");
        for (const r of R.taskRows) {
          const tr = el("tr");
          tr.append(el("td", "rp-tname", r.name));
          if (hasP) tr.append(el("td", "rp-tproj", r.p || "–"));
          tr.append(el("td", r.doneHere ? "c-hit" : "c-idle", r.done ? `✓ Completed ${fmtDay(new Date(r.done), {day:"numeric", month:"short"})}` : "In progress"),
            el("td", "c-ok", dur(r.month)), el("td", null, String(r.sessions)), el("td", null, dur(r.total)), el("td", "c-idle", r.lost >= 6e4 ? dur(r.lost) : "–"));
          tb.append(tr);
        }
        const thd = el("thead"); thd.append(th); t.append(thd, tb); tw.append(t); ts.append(tw);
        const bm = Object.entries(R.taskByModel).sort((p, q) => q[1].ms - p[1].ms);
        if (bm.length) {
          const line = el("p", "rp-bymodel");
          line.append(el("b", null, "Task time by model: "), document.createTextNode(bm.map(([p, o]) => `${p} ${dur(o.ms)} (${o.n} task${o.n > 1 ? "s" : ""})`).join(" · ")));
          ts.append(line);
        }
        paper.append(ts);
      }

      // Revit waits and where active time went
      if (R.waitCount || appTot || R.crashes.length) {
        const xs = el("section", "rp-sec rp-xsec");
        if (R.waitCount) {
          xs.append(el("h2", null, "Waiting on Revit"));
          const t = el("table", "rp-table rp-mini"); const th = el("tr");
          for (const h of ["Activity", "Times", "Total", "Average", "Longest"]) th.append(el("th", null, h));
          const tb2 = el("tbody");
          for (const [k, b] of Object.entries(R.byKind).sort((p, q) => q[1].t - p[1].t)) {
            const tr = el("tr"); tr.append(el("td", null, KIND[k] || k), el("td", null, String(b.n)), el("td", "c-wait", dur(b.t)), el("td", null, dur(b.t / b.n)), el("td", null, dur(b.max))); tb2.append(tr);
          }
          const thd = el("thead"); thd.append(th); t.append(thd, tb2); xs.append(t);
          if (R.slowOpen.length) xs.append(el("p", "rp-note", "Slowest models to open: " + R.slowOpen.map(o => `${o.d} (avg ${dur(o.avg)}, ${o.n}×)`).join(" · ")));
        }
        if (R.crashes.length) {
          const ct = R.stopTot.find(x => x.r === "crash");
          xs.append(el("h2", R.waitCount ? "rp-h2gap" : null, `Revit crashes · ${R.crashes.length}${ct ? ` · ${dur(ct.t)} lost to recovery` : ""}`));
          const t = el("table", "rp-table rp-mini"); const th = el("tr");
          for (const h of ["When", "Model", "Detected"]) th.append(el("th", null, h));
          const tb = el("tbody");
          for (const c of R.crashes) { const tr = el("tr"); tr.append(el("td", null, new Date(c.t).toLocaleString([], {weekday:"short", day:"numeric", month:"short", hour:"2-digit", minute:"2-digit"})), el("td", null, c.p || "–"), el("td", "c-idle", c.k === "crash" ? "Automatically" : "Reported")); tb.append(tr); }
          const thd = el("thead"); thd.append(th); t.append(thd, tb); xs.append(t);
        }
        if (appTot) {
          xs.append(el("h2", "rp-h2gap", "Where active computer time went"));
          const ub = el("div", "rp-ubar");
          for (const c of ["design", "docs", "comms", "web", "other"]) { const v = R.apps[c] || 0; if (!v) continue; const i = el("i", "u-" + c); i.style.width = (v / appTot * 100).toFixed(2) + "%"; ub.append(i); }
          const ul2 = el("div", "rp-uleg");
          for (const c of ["design", "docs", "comms", "web", "other"]) { const v = R.apps[c] || 0; if (!v) continue; const sp = el("span"); sp.append(el("i", "u-" + c), document.createTextNode(`${APP[c]} ${dur(v)} (${Math.round(v / appTot * 100)}%)`)); ul2.append(sp); }
          xs.append(ub, ul2);
          const pr = Object.entries(R.projects).sort((p, q) => q[1] - p[1]).slice(0, 8);
          if (pr.length) {
            const t = el("table", "rp-table rp-mini"); const th = el("tr");
            for (const h of ["Project (Revit model)", "Active time", "Waiting on Revit"]) th.append(el("th", null, h));
            const tb3 = el("tbody");
            for (const [p, v] of pr) { const tr = el("tr"); tr.append(el("td", null, p), el("td", "c-ok", dur(v)), el("td", "c-wait", R.waitByDoc[p] ? dur(R.waitByDoc[p]) : "–")); tb3.append(tr); }
            const thd = el("thead"); thd.append(th); t.append(thd, tb3); xs.append(t);
          }
        }
        paper.append(xs);
      }

      // Table
      const tSec = el("section", "rp-sec rp-tsec" + (range.kind === "day" ? " rp-hide" : ""));
      tSec.append(el("h2", null, "Day by day"));
      const tw = el("div", "rp-twrap"); const tbl = el("table", "rp-table");
      const thead = el("thead"); const trh = el("tr");
      for (const h of ["Date","Focus","Overtime","Meetings","Revit wait","Lost","Away","Untracked","Goal"]) trh.append(el("th", h === "Revit wait" ? "c-wait" : null, h));
      thead.append(trh); tbl.append(thead);
      const tb = el("tbody");
      for (const d of R.days) {
        if (d.status === "future") continue;
        if (d.status === "off") continue;
        const tr = el("tr", d.status);
        tr.append(el("td", null, fmtDay(d.date, {weekday:"short", day:"numeric"})));
        if (d.status === "nottracked" || d.status === "nodata") {
          const td = el("td", "rp-na", d.status === "nottracked" ? "Not tracked" : "No data recorded"); td.colSpan = 8; tr.append(td);
        } else {
          tr.append(el("td", "c-ok", dur(d.focus)), el("td", "c-over", d.over ? dur(d.over) : "–"), el("td", "c-meet", d.meet ? dur(d.meet) : "–"),
            el("td", "c-wait", d.wait ? dur(d.wait) : "–"), el("td", "c-bad", d.lost ? dur(d.lost) : "–"), el("td", "c-idle", d.away ? dur(d.away) : "–"), el("td", "c-idle", d.idle ? dur(d.idle) : "–"),
            el("td", d.hit ? "c-hit" : "c-miss", d.workday ? (d.hit ? "✓ Met" : d.status === "today" ? "In progress" : "–") : "Extra"));
        }
        tb.append(tr);
      }
      const tf = el("tfoot"); const trf = el("tr");
      trf.append(el("td", null, "Total"), el("td", "c-ok", dur(R.tracked.reduce((t, d) => t + d.focus, 0))), el("td", "c-over", dur(R.totOver)), el("td", "c-meet", dur(R.totMeet)), el("td", "c-wait", dur(R.totWait)), el("td", "c-bad", dur(R.totLost)), el("td", "c-idle", dur(R.totAway)), el("td", "c-idle", dur(R.totIdle)), el("td", null, `${R.hitDays} met`));
      tf.append(trf); tbl.append(tb, tf); tw.append(tbl); tSec.append(tw);
      paper.append(tSec);

      // Highlights + notes
      const hSec = el("section", "rp-sec rp-hsec");
      hSec.append(el("h2", null, "Highlights"));
      const ul = el("ul", "rp-high");
      const hi = [];
      if (R.best) hi.push(`Best day: ${fmtDay(R.best.date, {weekday:"long", day:"numeric"})} with ${dur(R.best.focus + R.best.over)} of deep focus.`);
      if (R.workTracked.length) hi.push(`Reached the ${dur(R.goal)} goal on ${R.hitDays} of ${R.workTracked.length} tracked workdays.`);
      if (R.totMeet) hi.push(`Meetings took ${dur(R.totMeet)} (${R.workTracked.length ? Math.round(R.totMeet / R.workTracked.reduce((t, d) => t + d.shiftMs, 0) * 100) : 0}% of shift time).`);
      { const w0 = R.stopTot.find(x => x.c === "work"); if (w0) hi.push(`Biggest interruption: ${w0.l}, ${dur(w0.t)} over ${w0.n} time${w0.n > 1 ? "s" : ""}.`); }
      if (R.crashes.length) hi.push(`Revit crashed ${R.crashes.length} time${R.crashes.length > 1 ? "s" : ""} in this period.`);
      if (R.totWait) hi.push(`${dur(R.totWait)} spent waiting on Revit (opening, syncing, saving), not counted as lost time.`);
      if (R.totOver) hi.push(`${dur(R.totOver)} of extra focus outside shift hours.`);
      if (R.days.some(d => d.status === "nottracked")) { const nt = R.days.filter(d => d.status === "nottracked"); hi.push(nt.length === 1 ? `${fmtDay(nt[0].date, {day:"numeric", month:"short"})} was before tracking started and is excluded.` : `${fmtDay(nt[0].date, {day:"numeric", month:"short"})} – ${fmtDay(nt[nt.length-1].date, {day:"numeric", month:"short"})} were before tracking started and are excluded from all figures.`); }
      if (!hi.length) hi.push("Nothing was tracked in this period.");
      for (const t of hi) ul.append(el("li", null, t));
      hSec.append(ul);
      hSec.append(el("h2", null, "Comments"));
      const ta = el("textarea", "rp-notes no-print"); ta.id = "rpNotes"; ta.maxLength = 2000; ta.rows = 4;
      ta.placeholder = "Add context for your manager: projects, blockers, leave days…";
      ta.value = S.report.notes[key] || "";
      const pn = el("p", "rp-notes-print print-only", ta.value || "—");
      ta.oninput = () => { pn.textContent = ta.value || "—"; };
      ta.onchange = () => { const v = ta.value.slice(0, 2000); if (v) S.report.notes[key] = v; else delete S.report.notes[key]; opts.save(); };
      hSec.append(ta, pn);
      paper.append(hSec);

      paper.append(el("footer", "rp-foot", `Generated by Deep Focus on ${fmtDay(new Date(now), {day:"numeric", month:"long", year:"numeric"})} · recorded automatically on this ${opts.desktop ? "PC" : "browser"} · times in local time`));

      root.append(bar, picks, fields, paper);
    }
    draw();
  }

  window.DFReport = Object.freeze({render, compute, summaryText, csvText, makeRange, monthRange, dayRange, weekRange});
})();
