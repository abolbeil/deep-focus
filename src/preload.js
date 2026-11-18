// Minimal, validated bridge between the pages and the main process.
const { contextBridge, ipcRenderer } = require("electron");

const num = v => (Number.isFinite(v) ? v : 0);

contextBridge.exposeInMainWorld("dfApp", {
  isDesktop: true,
  menu: () => ipcRenderer.send("df:menu"),
  dragStart: (x, y) => ipcRenderer.send("df:drag-start", num(x), num(y)),
  dragMove: (x, y) => ipcRenderer.send("df:drag-move", num(x), num(y)),
  dragEnd: () => ipcRenderer.send("df:drag-end"),
  expand: h => ipcRenderer.send("df:expand", Number.isFinite(h) ? Math.max(0, Math.min(400, h)) : 0),
  setInteractive: on => ipcRenderer.send("df:interactive", !!on),
  status: s => ipcRenderer.send("df:status", {
    tasks: Array.isArray(s?.tasks) ? s.tasks.slice(0, 15).map(t => ({ id: String(t?.id ?? "").slice(0, 20), name: String(t?.name ?? "").slice(0, 80), p: String(t?.p ?? "").slice(0, 60) })) : [],
    cur: String(s?.cur ?? "").slice(0, 20),
    lastDone: s?.lastDone ? { id: String(s.lastDone.id ?? "").slice(0, 20), name: String(s.lastDone.name ?? "").slice(0, 80) } : null,
    task: String(s?.task ?? "").slice(0, 80),
    running: !!s?.running,
    skin: String(s?.skin ?? "auto").slice(0, 20),
    goal: num(s?.goal),
    auto: !!s?.auto,
    meeting: !!s?.meeting,
    manualMeeting: !!s?.manualMeeting,
    meetCount: !!s?.meetCount,
    sessionGoal: num(s?.sessionGoal),
    smart: { autoFocus: !!s?.smart?.autoFocus, autoPause: !!s?.smart?.autoPause, askStop: !!s?.smart?.askStop, followModel: !!s?.smart?.followModel, revit: !!s?.smart?.revit },
    remind: { eyes: !!s?.remind?.eyes, eyeMin: num(s?.remind?.eyeMin), stretch: !!s?.remind?.stretch, stretchMin: num(s?.remind?.stretchMin) },
    tip: String(s?.tip ?? "").slice(0, 120)
  }),
  showWidget: () => ipcRenderer.send("df:show-widget"),
  openDashboard: () => ipcRenderer.send("df:open-dashboard"),
  openReport: () => ipcRenderer.send("df:open-report"),
  savePdf: name => ipcRenderer.invoke("df:save-pdf", String(name ?? "").slice(0, 120)),
  saveCsv: (text, name) => ipcRenderer.invoke("df:save-csv", String(text ?? "").slice(0, 1e6), String(name ?? "").slice(0, 120)),
  copy: text => ipcRenderer.invoke("df:copy", String(text ?? "").slice(0, 50000)),
  onCmd: cb => ipcRenderer.on("df:cmd", (_e, c) => cb(c)),
  notify: (kind, text) => ipcRenderer.send("df:notify", ["break", "goal", "auto", "custom"].includes(kind) ? kind : "nudge", String(text ?? "").slice(0, 200)),
  onActivity: cb => ipcRenderer.on("df:activity", (_e, a) => cb(a)),
  onWait: cb => ipcRenderer.on("df:wait", (_e, w) => cb(w)),
  backup: text => ipcRenderer.send("df:backup", String(text ?? "").slice(0, 8e6)),
  fresh: () => ipcRenderer.send("df:fresh"),
  onRestore: cb => ipcRenderer.on("df:restore", (_e, t) => cb(t)),
  onRevitClosed: cb => ipcRenderer.on("df:revit-closed", (_e, ev) => cb(ev)),
  onRemind: cb => ipcRenderer.on("df:remind", (_e, r) => cb(r)),
  onMeeting: cb => ipcRenderer.on("df:meeting", (_e, m) => cb(m)),
  onCfg: cb => ipcRenderer.on("df:cfg", (_e, c) => cb(c))
});
