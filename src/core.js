// Deep Focus shared logic for the desktop widget.
// Mirrors the dashboard's data model exactly so both windows can share one store.
(() => {
  "use strict";
  const KEY = "deepfocus.v1";
  const DAY = 864e5;
  const SKINS = ["auto", "ember", "tide", "sakura", "matcha", "graphite"];
  const DEF_SHIFT = {label: "Work day", start: "09:00", end: "17:00", days: [1, 2, 3, 4, 5], auto: true};

  const clampNum = (n, lo, hi, d) => Number.isFinite(+n) && String(n).trim() !== "" ? Math.min(hi, Math.max(lo, +n)) : d;
  const cleanText = (s, n = 60) => String(s ?? "").replace(/[\u0000-\u001f]/g, "").slice(0, n);
  const isHM = s => typeof s === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

  /* @include segs.js (inserted by scripts/build.js) */

  function sanitize(raw){
    const out = {v:3, sessions:[], goal:300, minSec:30, skin:"auto", running:null, sample:false, setup:false, mini:false, shift:{...DEF_SHIFT, days:[...DEF_SHIFT.days]}, autoDay:0, presence:[], meetings:[], meetingNow:null, meetCount:false, report:{name:"", manager:"", from:"", notes:{}}, sessionGoal:50, defName:"", remind:{eyes:true, eyeMin:20, stretch:true, stretchMin:60}, waits:[], waitNow:null, away:[], usage:{}, smart:dfSanSmart(null), tasks:[], currentTask:null, stops:[], reasons:dfSanReasons(null), askStop:true, askAway:true, reportBreaks:false, custom:[], crashes:[]};
    if (!raw || typeof raw !== "object") return out;
    if (Array.isArray(raw.sessions)) {
      out.sessions = raw.sessions
        .filter(x => x && Number.isFinite(x.s) && Number.isFinite(x.e) && x.e > x.s && x.e - x.s < DAY)
        .slice(-5000)
        .map(x => ({s: Math.round(x.s), e: Math.round(x.e), t: cleanText(x.t), x: !!x.x, ...(dfTaskIdOk(x.k) ? {k: x.k} : {})}));
    }
    const g0 = clampNum(raw.goal, 10, 960, 300);
    out.goal = (Number(raw.v) || 1) < 3 && g0 === 120 ? 300 : g0; // new default: 5h
    out.minSec = clampNum(raw.minSec, 0, 600, 30);
    out.skin = SKINS.includes(raw.skin) ? raw.skin : "auto";
    if (raw.running && Number.isFinite(raw.running.s) && raw.running.s <= Date.now())
      out.running = {s: raw.running.s, t: cleanText(raw.running.t), auto: !!raw.running.auto, autoF: !!raw.running.autoF, ...(dfTaskIdOk(raw.running.k) ? {k: raw.running.k} : {})};
    out.sample = !!raw.sample; out.mini = !!raw.mini;
    out.setup = raw.setup === true || (Array.isArray(raw.sessions) && raw.sessions.some(x => x && !x.x)) || (Array.isArray(raw.tasks) && raw.tasks.length > 0);
    out.autoDay = Number.isFinite(raw.autoDay) ? raw.autoDay : 0;
    out.presence = dfSanPresence(raw.presence);
    out.meetings = dfSanPresence(raw.meetings);
    if (raw.meetingNow && Number.isFinite(raw.meetingNow.s) && raw.meetingNow.s <= Date.now()) out.meetingNow = {s: raw.meetingNow.s, manual: !!raw.meetingNow.manual};
    out.meetCount = !!raw.meetCount;
    out.sessionGoal = clampNum(raw.sessionGoal, 5, 240, 50);
    out.defName = cleanText(raw.defName, 30);
    const rm = raw.remind && typeof raw.remind === "object" ? raw.remind : {};
    out.remind = {eyes: rm.eyes !== false, eyeMin: clampNum(rm.eyeMin, 10, 60, 20), stretch: rm.stretch !== false, stretchMin: clampNum(rm.stretchMin, 15, 180, 60)};
    out.waits = dfSanWaits(raw.waits);
    if (raw.waitNow && Number.isFinite(raw.waitNow.s) && raw.waitNow.s <= Date.now()) out.waitNow = {s: raw.waitNow.s, k: DF_KINDS.includes(raw.waitNow.k) ? raw.waitNow.k : "busy", d: dfxClean(raw.waitNow.d, 80)};
    out.away = dfSanPresence(raw.away);
    out.usage = dfSanUsage(raw.usage);
    out.smart = dfSanSmart(raw.smart);
    out.tasks = dfSanTasks(raw.tasks);
    out.stops = dfSanStops(raw.stops);
    out.custom = dfSanCustom(raw.custom);
    out.crashes = dfSanCrashes(raw.crashes);
    out.reasons = dfSanReasons(raw.reasons);
    out.askStop = raw.askStop !== false; out.askAway = raw.askAway !== false; out.reportBreaks = !!raw.reportBreaks;
    out.currentTask = out.tasks.some(t => t.id === raw.currentTask && !t.done) ? raw.currentTask : null;
    const rp = raw.report;
    if (rp && typeof rp === "object") {
      out.report.name = cleanText(rp.name, 40); out.report.manager = cleanText(rp.manager, 40);
      out.report.from = /^\d{4}-\d{2}-\d{2}$/.test(rp.from || "") ? rp.from : "";
      if (rp.notes && typeof rp.notes === "object")
        for (const [k, v] of Object.entries(rp.notes).slice(0, 120))
          if (/^\d{4}-\d{2}(-\d{2}_\d{4}-\d{2}-\d{2})?$/.test(k) && typeof v === "string" && v) out.report.notes[k] = v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").slice(0, 2000);
    }
    const sh = raw.shift;
    if (sh && typeof sh === "object") {
      out.shift.label = cleanText(sh.label, 30) || DEF_SHIFT.label;
      if (isHM(sh.start)) out.shift.start = sh.start;
      if (isHM(sh.end)) out.shift.end = sh.end;
      if (Array.isArray(sh.days)) out.shift.days = [...new Set(sh.days.filter(d => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
      out.shift.auto = sh.auto !== false;
    }
    return out;
  }

  const load = () => { try { return sanitize(JSON.parse(localStorage.getItem(KEY))); } catch { return sanitize(null); } };
  const save = S => { try { localStorage.setItem(KEY, JSON.stringify(S)); return true; } catch { return false; } };

  const startOfDay = ts => { const d = new Date(ts); d.setHours(0,0,0,0); return d.getTime(); };
  const hmToMs = hm => { const [h, m] = hm.split(":").map(Number); return (h*60 + m) * 6e4; };
  const pad = n => String(n).padStart(2, "0");
  function fmtClock(ms){ const s = Math.max(0, Math.floor(ms/1000)), h = Math.floor(s/3600), m = Math.floor(s%3600/60), x = s%60; return h ? `${h}:${pad(m)}:${pad(x)}` : `${pad(m)}:${pad(x)}`; }
  function fmtDur(ms){ const m = Math.round(ms/6e4); if (m < 60) return m + "m"; const h = Math.floor(m/60), r = m%60; return r ? `${h}h ${r}m` : `${h}h`; }
  const fmtTime = ts => new Date(ts).toLocaleTimeString([], {hour:"2-digit", minute:"2-digit"});

  function shiftFor(S, ts){
    const d0 = startOfDay(ts);
    const a = d0 + hmToMs(S.shift.start);
    let b = d0 + hmToMs(S.shift.end);
    if (b <= a) b += DAY;
    return {a, b, workday: S.shift.days.includes(new Date(d0).getDay())};
  }

  function focusIn(S, a, b, now){
    let t = 0;
    for (const x of S.sessions) { const s = Math.max(x.s, a), e = Math.min(x.e, b); if (e > s) t += e - s; }
    if (S.running) { const s = Math.max(S.running.s, a), e = Math.min(now, b); if (e > s) t += e - s; }
    return t;
  }

  const shiftSegs = dfSegs;

  function defaultLabel(S){ const now = Date.now(), sh = shiftFor(S, now); return (sh.workday && now >= sh.a && now < sh.b) ? (S.defName || S.shift.label) : (S.defName || "Focus"); }

  function start(S, label, auto = false){
    if (S.running) return false;
    const tk = dfCurTask(S);
    S.running = {s: Date.now(), t: tk ? tk.name : cleanText(label), auto, ...(tk ? {k: tk.id} : {})};
    save(S); return true;
  }
  function stop(S, at){
    if (!S.running) return false;
    const end = Math.min(at ?? Date.now(), Date.now());
    const sess = {s: S.running.s, e: end, t: S.running.t, x: false, ...(S.running.k ? {k: S.running.k} : {})};
    S.running = null;
    if (sess.e - sess.s >= S.minSec*1000) S.sessions.push(sess);
    save(S); return true;
  }
  // Auto start at shift start, auto stop at shift end. Returns true if state changed.
  function autoCheck(S, now){
    if (S.running && S.running.auto) {
      const sh = shiftFor(S, S.running.s);
      if (now >= sh.b) return stop(S, sh.b);
    }
    if (!S.shift.auto || S.running) return false;
    const sh = shiftFor(S, now), today = startOfDay(now);
    if (sh.workday && now >= sh.a && now < sh.a + 5*6e4 && S.autoDay !== today) {
      S.autoDay = today; return start(S, S.defName || S.shift.label, true);
    }
    return false;
  }

  window.DFCore = Object.freeze({KEY, DAY, SKINS, sanitize, load, save, startOfDay, fmtClock, fmtDur, fmtTime, shiftFor, focusIn, shiftSegs, beat: dfBeat, meeting: dfMeeting, closeStale: dfCloseStale, goalMs: dfGoalMs, totals: dfTotals, insights: dfInsights, shiftOf: dfShift, addWait: dfAddWait, markAway: dfMarkAway, use: dfUse, dayKey: dfDayKey, CATS: DF_CATS, curTask: dfCurTask, addStop: dfAddStop, taskLost: dfTaskLost, projMatch: dfProjMatch, taskForProject: dfTaskForProject, knownProjects: dfKnownProjects, addCrash: dfAddCrash, removeCrash: dfRemoveCrash, CRASH_REASON: DF_CRASH_REASON, repair: dfRepairGaps, autoWindow: dfAutoWindow, dueReminders: dfDueReminders, stopTotals: dfStopTotals, openTasks: dfOpenTasks, taskTime: dfTaskTime, finishTask: dfFinishTask, task: dfTask, defaultLabel, start, stop, autoCheck});
})();
