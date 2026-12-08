"use strict";
const { app, BrowserWindow, Menu, Tray, ipcMain, screen, globalShortcut, nativeImage, session, shell, Notification, dialog, clipboard, powerMonitor } = require("electron");
const { execFile } = require("child_process");
const monitor = require("./monitor.js");
const path = require("path");
const fs = require("fs");

// ---------- Command line ----------
//   --profile=NAME  keep a separate set of data (e.g. for testing), runs beside the normal app
//   --verbose       detailed log, and Ctrl+Shift+I opens developer tools
const ARG = n => process.argv.find(a => a === `--${n}` || a.startsWith(`--${n}=`));
const PROFILE = (() => { const a = ARG("profile"); return (a && a.includes("=") ? a.split("=")[1] : "").replace(/[^\w-]/g, "").slice(0, 20); })();
const DEBUG = !!ARG("verbose");
if (PROFILE) app.setPath("userData", `${app.getPath("userData")} (${PROFILE})`);

// ---------- Log: %APPDATA%\Deep Focus\logs\deepfocus.log (1 MB, one old file kept) ----------
const LOG_DIR = () => path.join(app.getPath("userData"), "logs");
function log(level, ...parts) {
  if (level === "debug" && !DEBUG) return;
  const text = parts.map(p => p instanceof Error ? (p.stack || p.message) : typeof p === "string" ? p : (() => { try { return JSON.stringify(p); } catch { return String(p); } })()).join(" ");
  const line = `${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} ${text}`.slice(0, 4000);
  try {
    fs.mkdirSync(LOG_DIR(), { recursive: true });
    const f = path.join(LOG_DIR(), "deepfocus.log");
    try { if (fs.statSync(f).size > 1e6) fs.renameSync(f, path.join(LOG_DIR(), "deepfocus.old.log")); } catch {}
    fs.appendFileSync(f, line + "\n");
  } catch {}
  if (DEBUG) console.log(line);
}
process.on("uncaughtException", e => log("error", "Uncaught:", e));
process.on("unhandledRejection", e => log("error", "Unhandled promise:", e));
// Page errors, crashes and hangs go to the log too
function watchContents(win, name) {
  const wc = win.webContents;
  wc.on("console-message", e => {
    const lv = { error: 3, warning: 2, info: 1 }[e.level] ?? 0;
    if (lv >= 2 || DEBUG) log(lv >= 3 ? "error" : lv === 2 ? "warn" : "debug", `[${name}] ${e.message} (${path.basename(String(e.sourceId || ""))}:${e.lineNumber})`);
  });
  wc.on("render-process-gone", (_e, d) => log("error", `[${name}] page crashed: ${d.reason} (code ${d.exitCode})`));
  wc.on("unresponsive", () => log("warn", `[${name}] not responding`));
  wc.on("responsive", () => log("info", `[${name}] responding again`));
  wc.on("preload-error", (_e, _p, err) => log("error", `[${name}] preload error:`, err));
  wc.on("did-fail-load", (_e, code, desc, url) => { if (code !== -3) log("error", `[${name}] failed to load ${path.basename(url || "")}: ${desc} (${code})`); });
  if (DEBUG) wc.on("before-input-event", (_e, i) => { if (i.type === "keyDown" && i.control && i.shift && i.key.toLowerCase() === "i") wc.openDevTools({ mode: "detach" }); });
}
function diagnostics() {
  const os = require("os");
  return [
    `Deep Focus ${app.getVersion()}${PROFILE ? ` (profile: ${PROFILE})` : ""}${DEBUG ? " [verbose]" : ""}`,
    `Windows ${os.release()} ${process.arch} · Electron ${process.versions.electron}`,
    `App tracking: ${monitor.available() ? "on" : "off" + (monitor.loadError() ? ` (${monitor.loadError()})` : "")}`,
    `Revit features: ${revitOn() ? "on" : "off"} · Revit waits: ${cfg.revitChecks ? "on" : "off"} · pyRevit link: ${revitLinkInstalled() ? "installed" : "not installed"}`,
    `Call detection: ${cfg.teams ? "on" : "off"}${inCall ? " (in a call)" : ""} · Monitoring paused: ${monitoringPaused() ? "yes" : "no"}`,
    `Widget: size ${cfg.size}, pinned ${cfg.pinned}, click-through ${cfg.clickThrough}, taskbar ${cfg.taskbar}`,
    `Running: ${status.running ? "yes" : "no"} · Open tasks: ${status.tasks.length} · CPU ${ownCpu.toFixed(1)}% · ${Math.round(ownMem)} MB`,
    `Data: ${app.getPath("userData")}`,
    `Log: ${path.join(LOG_DIR(), "deepfocus.log")}`
  ].join("\n");
}

// ---------- Single instance ----------
if (!app.requestSingleInstanceLock()) { app.quit(); }

app.setAppUserModelId("com.deepfocus.widget");

// ---------- Config (window prefs; focus data lives in the pages' storage) ----------
const BASE = { w: 330, h: 86 };
const SIZES = { s: 0.8, m: 1, l: 1.3 };
const DEFAULTS = { x: null, y: null, size: "m", opacity: 1, pinned: true, clickThrough: false, locked: false, hidden: false, teams: true, nudge: true, breaks: true, quietInMeetings: true, revitOffset: 0, pausedUntil: 0, revitChecks: true, taskbar: true };
let cfgPath, cfg = { ...DEFAULTS };

function loadCfg() {
  cfgPath = path.join(app.getPath("userData"), "widget.json");
  try {
    const raw = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
    cfg = {
      x: Number.isFinite(raw.x) ? raw.x : null,
      y: Number.isFinite(raw.y) ? raw.y : null,
      size: SIZES[raw.size] ? raw.size : "m",
      opacity: Number.isFinite(raw.opacity) ? Math.min(1, Math.max(0.3, raw.opacity)) : 1,
      pinned: raw.pinned !== false,
      clickThrough: !!raw.clickThrough,
      locked: !!raw.locked,
      teams: raw.teams !== false,
      nudge: raw.nudge !== false,
      breaks: raw.breaks !== false,
      quietInMeetings: raw.quietInMeetings !== false,
      revitOffset: Number.isFinite(raw.revitOffset) && raw.revitOffset >= 0 ? raw.revitOffset : 0,
      pausedUntil: Number.isFinite(raw.pausedUntil) ? raw.pausedUntil : 0,
      revitChecks: raw.revitChecks !== false,
      taskbar: raw.taskbar !== false,
      hidden: false
    };
  } catch { cfg = { ...DEFAULTS }; }
}
let saveTimer;
function saveCfg() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2)); } catch {}
  }, 300);
}

// ---------- Windows ----------
let widget = null, dash = null, tray = null, reportWin = null;
let status = { running: false, skin: "auto", goal: 300, auto: true, meeting: false, manualMeeting: false, meetCount: false, sessionGoal: 50, remind: { eyes: true, eyeMin: 20, stretch: true, stretchMin: 60 }, smart: { autoFocus: true, autoPause: true, revit: true }, tasks: [], cur: "", task: "", tip: "Deep Focus" };
const ICON = path.join(__dirname, "icon.png");

const secureWebPrefs = () => ({
  preload: path.join(__dirname, "preload.js"),
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
  webSecurity: true,
  spellcheck: false,
  devTools: !app.isPackaged
});

function sizeOf() {
  const k = SIZES[cfg.size];
  return { width: Math.round(BASE.w * k), height: Math.round(BASE.h * k), zoom: k };
}

function defaultPos(width) {
  const wa = screen.getPrimaryDisplay().workArea;
  return { x: wa.x + wa.width - width - 18, y: wa.y + 18 };
}

function onScreen(x, y, w, h) {
  return screen.getAllDisplays().some(d => {
    const a = d.workArea;
    return x + w > a.x + 20 && x < a.x + a.width - 20 && y + 10 > a.y && y < a.y + a.height - 20;
  });
}

function createWidget() {
  const { width, height } = sizeOf();
  let { x, y } = cfg;
  if (x === null || y === null || !onScreen(x, y, width, height)) ({ x, y } = defaultPos(width));

  widget = new BrowserWindow({
    x, y, width, height,
    frame: false, transparent: true, resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
    hasShadow: false, skipTaskbar: !cfg.taskbar, alwaysOnTop: cfg.pinned, show: false,
    backgroundColor: "#00000000", title: "Deep Focus", icon: ICON,
    webPreferences: { ...secureWebPrefs(), backgroundThrottling: false }
  });
  watchContents(widget, "widget");
  widget.setMenu(null);
  applyPinned();
  widget.setOpacity(cfg.opacity);
  widget.loadFile(path.join(__dirname, "widget.html"));
  widget.webContents.on("did-finish-load", () => {
    widget.webContents.setZoomFactor(sizeOf().zoom);
    pushCfg();
    applyClickThrough();
    widget.webContents.send("df:meeting", { active: inCall });
    widget.showInactive();
  });
  widget.on("closed", () => { widget = null; });
  // Windows drops "always on top" when other top-most windows (Teams pop-ups, full-screen apps,
  // Show desktop) take over: put it straight back
  widget.on("always-on-top-changed", (_e, onTop) => { if (!onTop && cfg.pinned) setTimeout(applyPinned, 150); });
  widget.on("minimize", () => { if (!userHidden) setTimeout(() => { widget?.restore(); applyPinned(); }, 150); });
}

function openDashboard(hash) {
  hash = typeof hash === "string" ? hash : "";
  if (dash) { if (hash) dash.loadFile(path.join(__dirname, "index.html"), { hash }); dash.show(); dash.focus(); return; }
  dash = new BrowserWindow({
    width: 500, height: 900, minWidth: 380, minHeight: 500,
    title: "Deep Focus", icon: ICON, autoHideMenuBar: true, show: false,
    backgroundColor: "#0f0d17",
    webPreferences: secureWebPrefs()
  });
  watchContents(dash, "dashboard");
  dash.setMenu(null);
  dash.loadFile(path.join(__dirname, "index.html"), hash ? { hash } : undefined);
  dash.once("ready-to-show", () => dash.show());
  dash.on("closed", () => { dash = null; });
}

function openReport() {
  if (reportWin) { reportWin.show(); reportWin.focus(); return; }
  reportWin = new BrowserWindow({
    width: 940, height: 1000, minWidth: 420, minHeight: 500,
    title: "Deep Focus · Report", icon: ICON, autoHideMenuBar: true, show: false,
    backgroundColor: "#0f0d17",
    webPreferences: secureWebPrefs()
  });
  watchContents(reportWin, "report");
  reportWin.setMenu(null);
  reportWin.loadFile(path.join(__dirname, "report.html"));
  reportWin.once("ready-to-show", () => reportWin.show());
  reportWin.on("closed", () => { reportWin = null; });
}
const safeFile = n => String(n || "report").replace(/[^\w \-.]+/g, "").replace(/\.+$/, "").slice(0, 100) || "report";
async function askSave(title, name, ext) {
  const base = safeFile(name).replace(new RegExp("\\." + ext + "$", "i"), "");
  return dialog.showSaveDialog(reportWin, { title, defaultPath: path.join(app.getPath("documents"), base + "." + ext), filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
}
ipcMain.handle("df:save-pdf", async (e, name) => {
  if (!reportWin || e.sender !== reportWin.webContents) return { ok: false };
  const r = await askSave("Save report as PDF", name, "pdf");
  if (r.canceled || !r.filePath) return { ok: false, canceled: true };
  try {
    const data = await reportWin.webContents.printToPDF({ pageSize: "A4", printBackground: true, preferCSSPageSize: true });
    fs.writeFileSync(r.filePath, data);
    shell.showItemInFolder(r.filePath);
    return { ok: true, file: path.basename(r.filePath) };
  } catch { return { ok: false }; }
});
ipcMain.handle("df:save-csv", async (e, text, name) => {
  if (!reportWin || e.sender !== reportWin.webContents) return { ok: false };
  const r = await askSave("Export report as CSV", name, "csv");
  if (r.canceled || !r.filePath) return { ok: false, canceled: true };
  try { fs.writeFileSync(r.filePath, "\ufeff" + String(text).slice(0, 1e6), "utf8"); shell.showItemInFolder(r.filePath); return { ok: true, file: path.basename(r.filePath) }; }
  catch { return { ok: false }; }
});
// Electron 44+ made clipboard writes asynchronous; this works with either form.
const copyText = text => Promise.resolve().then(() => clipboard.writeText(String(text))).then(() => true, () => false);
ipcMain.handle("df:copy", async (e, text) => {
  const ok = [reportWin, dash, widget].some(w => w && e.sender === w.webContents);
  return ok ? copyText(String(text).slice(0, 50000)) : false;
});
ipcMain.on("df:open-report", openReport);

// ---------- Behaviours ----------
let userHidden = false, menuOpen = false;
function keepOnTop() {
  if (!widget || userHidden) return;
  try {
    if (widget.isMinimized()) widget.restore();
    if (!widget.isVisible()) widget.showInactive();
    if (cfg.pinned) {
      if (!widget.isAlwaysOnTop()) applyPinned();
      if (!menuOpen) widget.moveTop();
    }
  } catch {}
}
function applyPinned() {
  if (!widget) return;
  if (cfg.pinned) { widget.setAlwaysOnTop(true, "screen-saver"); widget.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); }
  else widget.setAlwaysOnTop(false);
}
function applyClickThrough() {
  if (!widget) return;
  if (cfg.clickThrough) widget.setIgnoreMouseEvents(true, { forward: true });
  else widget.setIgnoreMouseEvents(false);
}
function pushCfg() { widget?.webContents.send("df:cfg", { clickThrough: cfg.clickThrough, locked: cfg.locked, nudge: cfg.nudge, breaks: cfg.breaks }); }

// ---------- Teams call detection ----------
// Windows records which apps are using the microphone. While Teams holds the mic
// (a call or meeting), its LastUsedTimeStop is 0. Read-only registry query, no shell.
const MIC_KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone";
const REG_EXE = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "reg.exe");
let inCall = false, polling = false;
// Apps whose use of the microphone means "in a call": Teams (new and classic), Zoom, Webex,
// Skype, Slack huddles, and browsers / WebView2 (Teams or Meet on the web, new Teams' media).
const CALL_APPS = /(teams|zoom|webex|skype|slack|whatsapp|lync|ringcentral|gotomeeting|bluejeans|3cx|msedgewebview2|msedge|chrome|firefox|brave|opera|vivaldi)/i;
let micApps = [];
const ftToMs = hex => parseInt(hex, 16) / 1e4 - 11644473600000;
function micAppName(key) {
  const seg = key.split("\\").pop() || "";
  return seg.split("#").pop().replace(/\.exe$/i, "").replace(/_[a-z0-9]{13}$/i, "");
}
// Returns the names of call apps holding the microphone right now
function parseMic(out, nowMs = Date.now()) {
  const apps = [];
  let key = "", start = null, stop = null;
  const flush = () => {
    if (!key || stop !== 0 || !/\\microphone\\/i.test(key)) return;
    if (start !== null && nowMs - start > 12 * 36e5) return;      // stale entry left by a crashed app
    const name = micAppName(key);
    if (name && CALL_APPS.test(key) && !apps.includes(name)) apps.push(name);
  };
  for (const line of String(out).split(/\r?\n/)) {
    if (/^HKEY_/i.test(line)) { flush(); key = line.trim(); start = null; stop = null; continue; }
    let mm = line.match(/LastUsedTimeStop\s+REG_QWORD\s+0x([0-9a-f]+)/i);
    if (mm) { stop = parseInt(mm[1], 16) === 0 ? 0 : 1; continue; }
    mm = line.match(/LastUsedTimeStart\s+REG_QWORD\s+0x([0-9a-f]+)/i);
    if (mm) start = ftToMs(mm[1]);
  }
  flush();
  return apps;
}
function reportCall(active) {
  if (active === inCall) return;
  inCall = active;
  widget?.webContents.send("df:meeting", { active });
}
function pollTeams() {
  if (process.platform !== "win32" || !cfg.teams) { reportCall(false); return; }
  if (monitoringPaused()) return;
  if (polling) return; polling = true;
  execFile(REG_EXE, ["query", MIC_KEY, "/s"], { windowsHide: true, timeout: 8000, maxBuffer: 4 * 1024 * 1024 }, (_err, out) => {
    polling = false;
    const apps = parseMic(out || "");
    if (apps.join() !== micApps.join()) { micApps = apps; rebuildTray(); }
    reportCall(apps.length > 0);
  });
}

// ---------- Notifications ----------
const TITLES = { custom: "Reminder", auto: "Deep Focus", nudge: "Deep Focus", break: "Time for a short break", goal: "Session goal reached", eye: "20-20-20 eye break", stretch: "Stretch break" };
function notify(kind, body) {
  if (!Notification.isSupported()) return;
  if (kind === "nudge" && !cfg.nudge) return;
  if (kind === "break" && !cfg.breaks) return;
  const n = new Notification({ title: TITLES[kind] || "Deep Focus", body, icon: ICON, silent: kind !== "nudge" && kind !== "custom" });
  if (kind === "custom") n.on("click", showWidget);
  if (kind === "nudge") n.on("click", () => { if (!status.running) sendCmd("toggle"); });
  n.show();
}

// ---------- Automatic tracking: active app, away, Revit waits ----------
let locked = false, lockAt = 0;
let revitPending = {};            // "ev|pid" -> {s, d}
let revitLastEvent = 0, lastSample = null;
const REVIT_LOG = path.join(process.env.LOCALAPPDATA || path.join(require("os").homedir(), "AppData", "Local"), "DeepFocus", "revit-events.jsonl");
const KINDS = new Set(["open", "sync", "save", "export"]);

function pendingRevit() {
  let best = null;
  const now = Date.now();
  for (const [key, p] of Object.entries(revitPending)) {
    if (now - p.s > 4 * 36e5) { delete revitPending[key]; continue; }   // never closed
    if (!best || p.s < best.s) best = { s: p.s, k: p.k, d: p.d };
  }
  return best;
}
const revitOn = () => status.smart?.revit !== false;
let sampleN = 0;
function readRevitLog() {
  if (!revitOn()) return;
  if (monitoringPaused()) return;
  let st;
  try { st = fs.statSync(REVIT_LOG); } catch { return; }
  if (st.size < cfg.revitOffset) cfg.revitOffset = 0;           // file was rotated
  if (st.size === cfg.revitOffset) return;
  let text = "";
  try {
    const fd = fs.openSync(REVIT_LOG, "r");
    try {
      const len = Math.min(st.size - cfg.revitOffset, 1024 * 1024);
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, cfg.revitOffset);
      text = buf.toString("utf8");
    } finally { fs.closeSync(fd); }
  } catch { return; }
  const lastNl = text.lastIndexOf("\n");
  if (lastNl < 0) return;
  cfg.revitOffset += Buffer.byteLength(text.slice(0, lastNl + 1), "utf8");
  saveCfg();
  for (const line of text.slice(0, lastNl).split("\n")) {
    let r; try { r = JSON.parse(line); } catch { continue; }
    if (!r || !Number.isFinite(r.t)) continue;
    revitLastEvent = Math.max(revitLastEvent, r.t);
    if (!KINDS.has(r.ev)) continue;
    const key = r.ev + "|" + (r.pid || 0), doc = String(r.doc || "").slice(0, 80);
    if (r.ph === "start") revitPending[key] = { s: r.t, k: r.ev, d: doc };
    else if (r.ph === "end" && revitPending[key]) {
      const p = revitPending[key]; delete revitPending[key];
      const w = { s: p.s, e: r.t, k: r.ev, d: doc || p.d };
      if (w.e > w.s && w.e - w.s < 4 * 36e5) widget?.webContents.send("df:wait", w);
    }
  }
  pushActivity();
}
const monitoringPaused = () => cfg.pausedUntil > Date.now();
function pauseMonitoring(until) { cfg.pausedUntil = until; saveCfg(); pushActivity(); rebuildTray(); }
function resumeMonitoring() {
  cfg.pausedUntil = 0;
  try { cfg.revitOffset = fs.statSync(REVIT_LOG).size; } catch {}    // skip Revit events from the paused time
  revitPending = {}; saveCfg(); pushActivity(); rebuildTray();
}
function pushActivity() {
  const now = Date.now();
  if (cfg.pausedUntil && now >= cfg.pausedUntil) resumeMonitoring();
  if (monitoringPaused()) { widget?.webContents.send("df:activity", { paused: true }); return; }
  const s = monitor.sample({ revitChecks: cfg.revitChecks && revitOn() });
  if (DEBUG && ++sampleN % 12 === 1) log("debug", "sample", { cat: s.cat, proj: s.proj, revitFront: s.revitFront, revitBusy: s.revitBusy, cpu: s.revitCpu });
  if (s.proj) lastRevitProj = s.proj;
  lastSample = s;
  let idle = 0; try { idle = powerMonitor.getSystemIdleTime(); } catch {}
  // Windows' own lock state, so a wake or restart overnight never counts as working
  let sysLocked = false; try { sysLocked = powerMonitor.getSystemIdleState(300) === "locked"; } catch {}
  if ((sysLocked || s.lockScreen) && !locked) { locked = true; lockAt = now - Math.min(idle, 300) * 1000; }
  else if (!sysLocked && !s.lockScreen && locked && idle < 60) locked = false;
  const awaySince = locked ? lockAt : idle >= 300 ? now - idle * 1000 : 0;
  // Revit is "busy" (opening, syncing, loading links...) when it is not responding, shows the
  // busy cursor while in front, or keeps a core working hard while you aren't using it.
  const cpuBusy = s.revitCpu >= 1.0 && (!s.revitFront || idle >= 20);   // a full core, while you aren't using Revit
  const busy = s.revitBusy || s.revitCursor || cpuBusy;
  widget?.webContents.send("df:activity", { cat: locked ? "" : s.cat, proj: s.proj, busy, ev: pendingRevit(), awaySince, idle, available: s.available });
}
function pyRevitInstalled() {
  const ad = app.getPath("appData"), pf = process.env.ProgramFiles || "C:\\Program Files";
  return [path.join(ad, "pyRevit-Master"), path.join(ad, "pyRevit"), path.join(pf, "pyRevit-Master"), path.join(pf, "pyRevit CLI")]
    .some(p => { try { return fs.existsSync(p); } catch { return false; } });
}
async function aboutPyRevit() {
  const r = await dialog.showMessageBox({
    type: "info", buttons: ["OK", "Open pyRevit website"], defaultId: 0, cancelId: 0, title: "Revit waits",
    message: "Revit waits are already tracked automatically.",
    detail: "Deep Focus detects when Revit is busy (opening, syncing, loading links, saving) from its busy cursor, \"Not responding\" state and heavy processor use. No plugin is needed.\n\nIf you ever install pyRevit (free, open source), Deep Focus can also record the exact start and end of each open, sync, save and export, split by model. Ask IT before installing software on a work PC."
  });
  if (r.response === 1) shell.openExternal("https://github.com/pyrevitlabs/pyRevit/releases");
}
function revitLinkInstalled() {
  try { return fs.existsSync(path.join(app.getPath("appData"), "pyRevit", "Extensions", "DeepFocus.extension")); } catch { return false; }
}
// Keep an installed Revit link in step with this version (e.g. renamed hook files)
function updateRevitLink() {
  try {
    const src = path.join(__dirname, "pyrevit", "DeepFocus.extension");
    const dest = path.join(app.getPath("appData"), "pyRevit", "Extensions", "DeepFocus.extension");
    if (!fs.existsSync(dest)) return;
    const want = fs.readdirSync(path.join(src, "hooks")).sort().join("|");
    const have = fs.readdirSync(path.join(dest, "hooks")).sort().join("|");
    const same = want === have && fs.readFileSync(path.join(src, "lib", "deepfocus_log.py"), "utf8") === fs.readFileSync(path.join(dest, "lib", "deepfocus_log.py"), "utf8");
    if (same) return;
    fs.rmSync(dest, { recursive: true, force: true });
    fs.cpSync(src, dest, { recursive: true, force: true });
    new Notification({ title: "Deep Focus", body: "Revit link updated. In Revit, click pyRevit > Reload to use it.", icon: ICON }).show();
  } catch {}
}
async function installRevitLink() {
  const src = path.join(__dirname, "pyrevit", "DeepFocus.extension");
  const dest = path.join(app.getPath("appData"), "pyRevit", "Extensions", "DeepFocus.extension");
  const r = await dialog.showMessageBox({
    type: "question", buttons: ["Install", "Cancel"], defaultId: 0, cancelId: 1, title: "Install Revit link",
    message: "Install the Deep Focus link for Revit (pyRevit)?",
    detail: "This copies a small pyRevit extension to:\n" + dest + "\n\nIt records when Revit starts and finishes opening, syncing, saving and exporting, so Deep Focus can show that time as \"Waiting on Revit\". Only times and model names are recorded, on this PC.\n\nAfter installing, click Reload in the pyRevit tab (or restart Revit). A \"Deep Focus\" tab with a Check Link button will appear."
  });
  if (r.response !== 0) return;
  try {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.rmSync(dest, { recursive: true, force: true });          // remove old hook files too
    fs.cpSync(src, dest, { recursive: true, force: true });
    log("info", `pyRevit link installed to ${dest}`);
    dialog.showMessageBox({ type: "info", title: "Revit link installed", message: "Revit link installed.", detail: "In Revit, click pyRevit > Reload (or restart Revit). Then use Deep Focus > Check Link to confirm." });
  } catch (e) {
    log("error", "pyRevit link install failed:", e);
    dialog.showMessageBox({ type: "error", title: "Couldn't install", message: "Couldn't copy the extension.", detail: String(e && e.message || e) + "\n\nYou can copy the DeepFocus.extension folder from the Deep Focus download into your pyRevit extensions folder manually." });
  }
}

// ---------- Backups (Documents\Deep Focus\Backups) ----------
const backupDir = () => path.join(app.getPath("documents"), "Deep Focus", PROFILE ? `Backups (${PROFILE})` : "Backups");
function listBackups() {
  try { return fs.readdirSync(backupDir()).filter(f => /^deepfocus-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort(); } catch { return []; }
}
ipcMain.on("df:backup", (e, text) => {
  if (!fromWidget(e) || typeof text !== "string" || text.length < 20) return;
  try {
    JSON.parse(text);
    const dir = backupDir(); fs.mkdirSync(dir, { recursive: true });
    const d = new Date(), name = `deepfocus-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}.json`;
    const tmp = path.join(dir, name + ".tmp");
    fs.writeFileSync(tmp, text, "utf8"); fs.renameSync(tmp, path.join(dir, name));
    const all = listBackups();
    for (const f of all.slice(0, Math.max(0, all.length - 30))) { try { fs.unlinkSync(path.join(dir, f)); } catch {} }
    log("debug", `Backup saved: ${name}`);
  } catch (err) { log("error", "Backup failed:", err); }
});
function restoreFile(file) {
  try {
    const text = fs.readFileSync(file, "utf8");
    JSON.parse(text);
    widget?.webContents.send("df:restore", text);
    log("info", `Restored from ${path.basename(file)}`);
  } catch (err) { log("error", `Restore from ${path.basename(file)} failed:`, err); dialog.showMessageBox({ type: "error", title: "Restore", message: "That file couldn't be read as a Deep Focus backup." }); }
}
async function startFresh() {
  const r = await dialog.showMessageBox({ type: "warning", title: "Start fresh",
    buttons: ["Erase history, keep settings", "Erase everything", "Cancel"], defaultId: 2, cancelId: 2,
    message: "Start Deep Focus fresh?",
    detail: "Erase history removes sessions, tasks, meetings, Revit waits, crashes and report notes, and keeps your shift, goals, reminders, stop reasons and theme.\n\nA full backup is saved first to Documents\\Deep Focus\\Backups, so you can restore it later." });
  if (r.response === 0) { sendCmd({ reset: "history" }); log("info", "Start fresh: history erased"); }
  else if (r.response === 1) { sendCmd({ reset: "all" }); log("info", "Start fresh: everything erased"); }
}
async function restoreFromBackup() {
  const r = await dialog.showOpenDialog({ title: "Restore Deep Focus backup", defaultPath: backupDir(), filters: [{ name: "Deep Focus backup", extensions: ["json"] }], properties: ["openFile"] });
  if (r.canceled || !r.filePaths[0]) return;
  const ok = await dialog.showMessageBox({ type: "warning", buttons: ["Restore", "Cancel"], defaultId: 1, cancelId: 1, title: "Restore backup",
    message: "Replace your current Deep Focus data with this backup?", detail: path.basename(r.filePaths[0]) + "\n\nToday's backup is saved first, so you can undo this by restoring it." });
  if (ok.response === 0) restoreFile(r.filePaths[0]);
}
// Fresh start (e.g. after a reinstall that also cleared app data): offer the newest backup
ipcMain.on("df:fresh", async e => {
  if (!fromWidget(e)) return;
  // Newest backup that holds real history (the app may already have saved an empty one this run)
  const real = listBackups().reverse().find(f => {
    try { const d = JSON.parse(fs.readFileSync(path.join(backupDir(), f), "utf8")); return (Array.isArray(d.sessions) && d.sessions.some(x => x && !x.x)) || (Array.isArray(d.tasks) && d.tasks.length > 0); } catch { return false; }
  });
  if (!real) { openDashboard(); return; }   // first run: the dashboard shows the welcome
  const newest = real;
  const r = await dialog.showMessageBox({ type: "question", buttons: ["Restore", "Start fresh"], defaultId: 0, cancelId: 1, title: "Welcome back",
    message: "Restore your Deep Focus history?", detail: `A backup from ${newest.slice(10, 20)} was found in Documents\\Deep Focus\\Backups.` });
  if (r.response === 0) restoreFile(path.join(backupDir(), newest));
  else openDashboard();
});

// ---------- Revit closing: normal close or crash, from Revit's own journal ----------
// A normal exit ends the journal with "finished recording journal file"; a crash ends it with
// exception lines. If it simply stops and Revit is no longer running, the close is "unknown".
const JRN_ROOT = path.join(process.env.LOCALAPPDATA || path.join(require("os").homedir(), "AppData", "Local"), "Autodesk", "Revit");
const TASKLIST = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tasklist.exe");
const jrnState = new Map();
const jrnStart = Date.now();
let lastTasklist = 0, lastRevitProj = "";
function journalFiles() {
  const out = [];
  let years = [];
  try { years = fs.readdirSync(JRN_ROOT).filter(d => /^Autodesk Revit 20\d\d$/.test(d)); } catch { return out; }
  for (const y of years) {
    const dir = path.join(JRN_ROOT, y, "Journals");
    let files = [];
    try { files = fs.readdirSync(dir).filter(f => /^journal\.\d+\.txt$/i.test(f)); } catch { continue; }
    files.sort((a, b) => parseInt(a.split(".")[1], 10) - parseInt(b.split(".")[1], 10));
    for (const f of files.slice(-2)) out.push(path.join(dir, f));
  }
  return out;
}
function readTail(file, size, n) {
  const fd = fs.openSync(file, "r");
  try { const len = Math.min(n, size); const b = Buffer.alloc(len); fs.readSync(fd, b, 0, len, size - len); return b.toString("latin1"); }
  finally { fs.closeSync(fd); }
}
function reportRevitClose(file, st, kind, t) {
  st.reported = true;
  let dmp = false; try { dmp = fs.readdirSync(path.dirname(file)).some(f => f.startsWith(path.basename(file, ".txt") + ".") && f.endsWith(".dmp")); } catch {}
  log("info", `Revit closed: ${kind}${dmp ? " (crash dump found)" : ""} · journal ${path.basename(file)}`);
  widget?.webContents.send("df:revit-closed", { kind, t, proj: lastRevitProj, dmp, journal: path.basename(file) });
  if (kind !== "normal" && Notification.isSupported()) {
    const when = new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const n = new Notification({ title: kind === "crash" ? "Revit crashed" : "Revit closed", icon: ICON,
      body: kind === "crash" ? `Revit crashed at ${when}${lastRevitProj ? " · " + lastRevitProj : ""}. Logged as a Revit crash.` : `Revit closed at ${when}. Did it crash? Answer on the widget.` });
    n.on("click", showWidget); n.show();
  }
}
function checkJournals() {
  if (!revitOn()) return;
  if (process.platform !== "win32" || monitoringPaused()) return;
  for (const f of journalFiles()) {
    let fst; try { fst = fs.statSync(f); } catch { continue; }
    let st = jrnState.get(f);
    if (!st) {
      st = { size: fst.size, mtime: fst.mtimeMs, grew: false, reported: fst.mtimeMs < jrnStart - 120000 };
      jrnState.set(f, st);
      continue;
    }
    if (st.reported) continue;
    if (fst.size !== st.size) {
      if (fst.size > st.size) st.grew = true;
      st.size = fst.size; st.mtime = fst.mtimeMs;
      let t = ""; try { t = readTail(f, fst.size, 16384); } catch {}
      if (/ExceptionCode=|Exception occurred|unhandledExceptionFilter/i.test(t.slice(-8000))) reportRevitClose(f, st, "crash", fst.mtimeMs);
      else if (/finished recording journal file/i.test(t.slice(-4000))) reportRevitClose(f, st, "normal", fst.mtimeMs);
      continue;
    }
    // Journal went quiet: only a closed Revit leaves it unfinished
    if (st.grew && Date.now() - st.mtime > 60000 && Date.now() - lastTasklist > 60000) {
      lastTasklist = Date.now();
      execFile(TASKLIST, ["/FI", "IMAGENAME eq Revit.exe", "/NH", "/FO", "CSV"], { windowsHide: true, timeout: 8000 }, (_e, out) => {
        if (!/revit\.exe/i.test(out || "") && !st.reported && out !== undefined) reportRevitClose(f, st, "unknown", st.mtime);
      });
    }
  }
}

// ---------- How much Deep Focus itself uses ----------
let ownCpu = 0, ownMem = 0;
function sampleOwnCpu() {
  try {
    const ms = app.getAppMetrics();
    ownCpu = ms.reduce((t, x) => t + (x.cpu && x.cpu.percentCPUUsage || 0), 0) / Math.max(1, require("os").cpus().length);
    ownMem = ms.reduce((t, x) => t + (x.memory && x.memory.workingSetSize || 0), 0) / 1024;
  } catch {}
}
async function removeRevitLink() {
  const dest = path.join(app.getPath("appData"), "pyRevit", "Extensions", "DeepFocus.extension");
  const r = await dialog.showMessageBox({ type: "question", buttons: ["Remove", "Cancel"], defaultId: 0, cancelId: 1, title: "Remove pyRevit link",
    message: "Close Revit first, then click Remove.", detail: "This deletes the Deep Focus link from pyRevit:\n" + dest + "\n\nRevit waits are still detected automatically from outside Revit." });
  if (r.response !== 0) return;
  try { fs.rmSync(dest, { recursive: true, force: true }); dialog.showMessageBox({ type: "info", title: "Removed", message: "pyRevit link removed.", detail: "Restart Revit so it's fully unloaded." }); }
  catch (e) { log("error", "pyRevit link removal failed:", e); dialog.showMessageBox({ type: "error", title: "Couldn't remove", message: "Close Revit and try again.", detail: String(e && e.message || e) }); }
  rebuildTray();
}

// ---------- Health reminders: 20-20-20 eyes and stretching ----------
// Counts active time at the computer; 5+ minutes idle counts as a real break and resets both timers.
const STRETCHES = [
  "Roll your shoulders back 10 times, then tilt your head gently side to side.",
  "Stand up, reach both arms overhead and hold for 15 seconds.",
  "Wrist stretch: arm out, palm up, gently pull the fingers back for 15 seconds each hand.",
  "Stand and do 10 slow calf raises, then walk for a minute.",
  "Clasp your hands behind your back and open your chest for 15 seconds.",
  "Seated twist: turn gently left, then right, 10 seconds each side."
];
let eyeAcc = 0, stretchAcc = 0, stretchIx = 0;
const RM_STEP = 15;
function remindTick() {
  let idle = 0; try { idle = powerMonitor.getSystemIdleTime(); } catch {}
  if (idle >= 300) { eyeAcc = 0; stretchAcc = 0; return; }
  eyeAcc += RM_STEP; stretchAcc += RM_STEP;
  if (cfg.quietInMeetings && status.meeting) return;   // hold reminders until the call ends
  const r = status.remind || {};
  if (r.eyes && eyeAcc >= (r.eyeMin || 20) * 60) {
    eyeAcc = 0;
    notify("eye", "Look at something about 6 metres (20 feet) away for 20 seconds. Blink a few times.");
    widget?.webContents.send("df:remind", { label: "Eyes: look 6 m away", secs: 20 });
  }
  if (r.stretch && stretchAcc >= (r.stretchMin || 60) * 60) {
    stretchAcc = 0;
    notify("stretch", STRETCHES[stretchIx++ % STRETCHES.length]);
    widget?.webContents.send("df:remind", { label: "Stretch break", secs: 30 });
  }
}

// Windows only shows notifications for apps with a Start Menu shortcut carrying the app's ID
function ensureStartMenuShortcut() {
  if (process.platform !== "win32" || !app.isPackaged) return;
  try {
    const lnk = path.join(app.getPath("appData"), "Microsoft", "Windows", "Start Menu", "Programs", "Deep Focus.lnk");
    const want = { target: process.execPath, appUserModelId: "com.deepfocus.widget", description: "Deep Focus widget", icon: process.execPath, iconIndex: 0 };
    let ok = false;
    try { const cur = shell.readShortcutLink(lnk); ok = cur.target === want.target && cur.appUserModelId === want.appUserModelId; } catch {}
    if (!ok) shell.writeShortcutLink(lnk, fs.existsSync(lnk) ? "replace" : "create", want);
  } catch {}
}

function setSize(size) {
  cfg.size = size; saveCfg();
  if (!widget) return;
  const { width, height, zoom } = sizeOf();
  const [x, y] = widget.getPosition();
  widget.setBounds({ x, y, width, height });
  widget.webContents.setZoomFactor(zoom);
}
function setClickThrough(on) {
  cfg.clickThrough = on; saveCfg(); applyClickThrough(); pushCfg(); rebuildTray();
}
function showWidget() { userHidden = false; if (!widget) createWidget(); else { if (widget.isMinimized()) widget.restore(); widget.showInactive(); applyPinned(); widget.moveTop(); } rebuildTray(); }
function hideWidget() { userHidden = true; widget?.hide(); rebuildTray(); }
function toggleWidget() { widget && widget.isVisible() ? hideWidget() : showWidget(); }
function sendCmd(c) { widget?.webContents.send("df:cmd", c); }
function resetPosition() {
  if (!widget) return;
  const { width, height } = sizeOf();
  const p = defaultPos(width);
  widget.setBounds({ ...p, width, height });
  cfg.x = p.x; cfg.y = p.y; saveCfg();
}

// ---------- About ----------
const REPO_URL = "https://github.com/abolbeil/deep-focus";
async function showAbout() {
  const r = await dialog.showMessageBox({ type: "info", title: "About Deep Focus", buttons: ["OK", "Open the project page", "Report a problem"], defaultId: 0, cancelId: 0,
    message: `Deep Focus ${app.getVersion()}`,
    detail: "A small always-on-top focus tracker for Windows.\n\nFree and open source under the MIT licence. Everything stays on this computer: no account, no internet, no tracking.\n\n" + REPO_URL });
  if (r.response === 1) shell.openExternal(REPO_URL);
  if (r.response === 2) shell.openExternal(REPO_URL + "/issues/new");
}

// ---------- Menu (right-click and tray) ----------
const SKIN_NAMES = [["auto", "Aurora (follows Windows)"], ["ember", "Ember"], ["tide", "Tide"], ["sakura", "Sakura"], ["matcha", "Matcha"], ["graphite", "Graphite"]];
const GOALS = [60, 90, 120, 180, 240, 300, 360, 420];
const SESSION_GOALS = [25, 30, 45, 50, 60, 90, 120];

function menuTemplate(fromTray) {
  const startup = app.getLoginItemSettings().openAtLogin;
  return [
    { label: status.running ? (status.task ? `Stop: ${trim(status.task, 40)}` : "Stop focus") : (curTaskName() ? `Start: ${trim(curTaskName(), 40)}` : "Start focus"), accelerator: "Ctrl+Alt+F", click: () => sendCmd("toggle") },
    monitoringPaused()
      ? { label: `Resume monitoring (paused${cfg.pausedUntil < 8e15 ? " until " + new Date(cfg.pausedUntil).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""})`, click: resumeMonitoring }
      : { label: "Pause monitoring", submenu: [
          { label: "For 1 hour", click: () => pauseMonitoring(Date.now() + 36e5) },
          { label: "For 3 hours", click: () => pauseMonitoring(Date.now() + 3 * 36e5) },
          { label: "Until tomorrow", click: () => { const d = new Date(); d.setHours(24, 0, 0, 0); d.setHours(6); pauseMonitoring(d.getTime()); } },
          { label: "Until I resume", click: () => pauseMonitoring(9e15) },
          { type: "separator" },
          { label: "Stops app, Revit and call detection. The timer still works by hand.", enabled: false }
        ] },
    { label: "Tasks", submenu: [
      ...(status.tasks.length ? status.tasks.map(t => ({ label: trim(t.name, 60), type: "radio", checked: status.cur === t.id, click: () => sendCmd({ task: t.id, start: true }) })) : [{ label: "No open tasks", enabled: false }]),
      { label: "No task", type: "radio", checked: !status.cur, click: () => sendCmd({ task: null }) },
      { type: "separator" },
      { label: curTaskName() ? `Finish "${trim(curTaskName(), 40)}"` : "Finish current task", enabled: !!curTaskName(), accelerator: "Ctrl+Alt+D", click: () => sendCmd({ finish: true }) },
      ...(status.lastDone ? [{ label: `Reopen "${trim(status.lastDone.name, 40)}"`, sublabel: "Finished by mistake? Bring it back", click: () => sendCmd({ reopen: status.lastDone.id }) }] : []),
      ...linkItems(),
      { type: "separator" },
      { label: "Add, rename or delete tasks…", click: () => openDashboard() }
    ] },
    status.meeting
      ? { label: status.manualMeeting ? "End meeting" : "In a call (detected)", enabled: status.manualMeeting, click: () => sendCmd({ meeting: false }) }
      : { label: "Start a meeting", accelerator: "Ctrl+Alt+M", click: () => sendCmd({ meeting: true }) },
    { type: "separator" },
    { label: "Open dashboard…", click: () => openDashboard() },
    { label: "Report…", click: openReport },
    { type: "separator" },
    { label: "Widget", submenu: [
      { label: "Theme", submenu: SKIN_NAMES.map(([id, name]) => ({ label: name, type: "radio", checked: status.skin === id, click: () => sendCmd({ skin: id }) })) },
      { label: "Size", submenu: [["Small", "s"], ["Medium", "m"], ["Large", "l"]].map(([l, v]) => ({ label: l, type: "radio", checked: cfg.size === v, click: () => setSize(v) })) },
      { label: "Opacity", submenu: [1, 0.9, 0.8, 0.65, 0.5].map(v => ({ label: Math.round(v * 100) + "%", type: "radio", checked: Math.abs(cfg.opacity - v) < 0.01, click: () => { cfg.opacity = v; saveCfg(); widget?.setOpacity(v); } })) },
      { type: "separator" },
      { label: "Pin on top", type: "checkbox", checked: cfg.pinned, click: i => { cfg.pinned = i.checked; saveCfg(); applyPinned(); } },
      { label: "Click-through", sublabel: "Hold Ctrl over the widget to use it", type: "checkbox", checked: cfg.clickThrough, accelerator: "Ctrl+Alt+T", click: i => setClickThrough(i.checked) },
      { label: "Lock position", type: "checkbox", checked: cfg.locked, click: i => { cfg.locked = i.checked; saveCfg(); pushCfg(); } },
      { label: "Show in taskbar", type: "checkbox", checked: cfg.taskbar, click: i => { cfg.taskbar = i.checked; saveCfg(); widget?.setSkipTaskbar(!cfg.taskbar); } },
      { label: "Reset position", click: resetPosition }
    ] },
    { label: "Goals and hours", submenu: [
      { label: "Daily focus goal", submenu: GOALS.map(m => ({ label: m % 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m / 60}h`, type: "radio", checked: status.goal === m, click: () => sendCmd({ goal: m }) })) },
      { label: "Minimum focus per session", submenu: SESSION_GOALS.map(v => ({ label: `${v} min`, type: "radio", checked: status.sessionGoal === v, click: () => sendCmd({ sessionGoal: v }) })).concat(SESSION_GOALS.includes(status.sessionGoal) ? [] : [{ label: `${status.sessionGoal} min (custom)`, type: "radio", checked: true }]) },
      { label: "Start and stop with my work hours", type: "checkbox", checked: status.auto, click: i => sendCmd({ auto: i.checked }) },
      { label: "Change work hours…", click: () => openDashboard("settings") }
    ] },
    { label: "Meetings", submenu: [
      { label: "Detect calls", sublabel: "Teams, Zoom, Webex and calls in the browser", type: "checkbox", checked: cfg.teams, click: i => { cfg.teams = i.checked; saveCfg(); pollTeams(); } },
      { label: !cfg.teams ? "Call detection is off" : inCall ? `In a call now: ${micApps.join(", ")}` : "No call detected right now", enabled: false },
      { label: "Count meetings toward my goal", type: "checkbox", checked: status.meetCount, click: i => sendCmd({ meetCount: i.checked }) }
    ] },
    { label: "Smart automation", submenu: [
      { label: "Start focus automatically", sublabel: "After a few minutes in design apps or documents", type: "checkbox", checked: !!status.smart?.autoFocus, click: i => sendCmd({ smart: { autoFocus: i.checked } }) },
      { label: "Ask why when I stop", type: "checkbox", checked: !!status.smart?.askStop, click: i => sendCmd({ askStop: i.checked }) },
      { label: "Pause focus when I'm away", type: "checkbox", checked: !!status.smart?.autoPause, click: i => sendCmd({ smart: { autoPause: i.checked } }) },
      { type: "separator" },
      { label: monitor.available() ? "App tracking: on" : "App tracking: not available on this PC", enabled: false },
      { label: `Deep Focus uses ${ownCpu < 0.1 ? "<0.1" : ownCpu.toFixed(1)}% CPU · ${Math.round(ownMem)} MB`, enabled: false }
    ] },
    { label: "Revit", submenu: [
      { label: "I use Autodesk Revit", sublabel: "Model waits, crashes, tasks linked to models", type: "checkbox", checked: revitOn(), click: i => sendCmd({ smart: { revit: i.checked } }) },
      ...(revitOn() ? [
        { type: "separator" },
        { label: "Detect Revit waits", sublabel: "Reads Revit's state from outside, never inside Revit", type: "checkbox", checked: cfg.revitChecks, enabled: monitor.available(), click: i => { cfg.revitChecks = i.checked; saveCfg(); } },
        { label: "Switch task with the Revit model", sublabel: "Tasks linked to a model become current when you work in it", type: "checkbox", checked: status.smart?.followModel !== false, click: i => sendCmd({ smart: { followModel: i.checked } }) },
        { label: "Report a Revit crash now", click: () => sendCmd({ crash: true }) },
        { type: "separator" },
        { label: revitLastEvent ? `Exact Revit times: on via pyRevit (last ${new Date(revitLastEvent).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })})` : pyRevitInstalled() ? (revitLinkInstalled() ? "Exact Revit times: installed, waiting for Revit" : "Exact Revit times: optional, needs the link") : "Exact Revit times: optional, needs pyRevit", enabled: false },
        revitLinkInstalled()
          ? { label: "Remove pyRevit link…", click: removeRevitLink }
          : pyRevitInstalled()
            ? { label: "Install pyRevit link (optional)…", click: installRevitLink }
            : { label: "About exact Revit times (pyRevit)…", click: aboutPyRevit },
        { label: "Open Revit journals folder", click: () => { let p = JRN_ROOT; try { const y = fs.readdirSync(JRN_ROOT).filter(d => /^Autodesk Revit 20\d\d$/.test(d)).sort().pop(); if (y) p = path.join(JRN_ROOT, y, "Journals"); } catch {} shell.openPath(p); } },
        { label: "Open Revit log folder", click: () => { fs.mkdirSync(path.dirname(REVIT_LOG), { recursive: true }); shell.openPath(path.dirname(REVIT_LOG)); } }
      ] : [])
    ] },
    { label: "Reminders", submenu: [
      { label: "20-20-20 eye breaks", sublabel: `Every ${status.remind?.eyeMin || 20} min`, type: "checkbox", checked: !!status.remind?.eyes, click: i => sendCmd({ remind: { eyes: i.checked } }) },
      { label: "Stretch reminders", type: "checkbox", checked: !!status.remind?.stretch, click: i => sendCmd({ remind: { stretch: i.checked } }) },
      { label: "Stretch every", submenu: [30, 45, 60, 90].map(v => ({ label: `${v} min`, type: "radio", checked: status.remind?.stretchMin === v, click: () => sendCmd({ remind: { stretchMin: v } }) })) },
      { type: "separator" },
      { label: "Break after 90 min of focus", type: "checkbox", checked: cfg.breaks, click: i => { cfg.breaks = i.checked; saveCfg(); pushCfg(); } },
      { label: "Nudge me when losing time", type: "checkbox", checked: cfg.nudge, click: i => { cfg.nudge = i.checked; saveCfg(); pushCfg(); } },
      { label: "Hold reminders during meetings", type: "checkbox", checked: cfg.quietInMeetings, click: i => { cfg.quietInMeetings = i.checked; saveCfg(); } },
      { type: "separator" },
      { label: "My reminders (lunch, medicine…)…", click: () => openDashboard("reminders") },
      { label: "Test a reminder now", click: () => { eyeAcc = 1e9; remindTick(); } }
    ] },
    { label: "Backups", submenu: [
      { label: "Restore from backup…", click: restoreFromBackup },
      { label: "Start fresh…", click: startFresh },
      { label: "Open backups folder", click: () => { fs.mkdirSync(backupDir(), { recursive: true }); shell.openPath(backupDir()); } },
      { label: `Saved automatically to Documents\\Deep Focus\\Backups`, enabled: false }
    ] },
    { label: "Launch at Windows startup", type: "checkbox", checked: startup, click: i => app.setLoginItemSettings({ openAtLogin: i.checked, path: process.execPath }) },
    { type: "separator" },
    { label: "Quick guide…", click: () => openDashboard("guide") },
    { label: "Troubleshooting", submenu: [
      { label: "Copy diagnostics", sublabel: "Paste them into a bug report", click: () => { copyText(diagnostics()); log("info", "Diagnostics copied"); } },
      { label: "Open log folder", click: () => { fs.mkdirSync(LOG_DIR(), { recursive: true }); shell.openPath(LOG_DIR()); } },
      ...(DEBUG ? [
        { type: "separator" },
        { label: "Developer tools: widget", click: () => widget?.webContents.openDevTools({ mode: "detach" }) },
        { label: "Developer tools: dashboard", enabled: !!(dash && !dash.isDestroyed()), click: () => dash?.webContents.openDevTools({ mode: "detach" }) },
        { label: "Reload widget", click: () => widget?.webContents.reload() }
      ] : []),
      { type: "separator" },
      { label: "Report a problem on GitHub…", click: () => { copyText(diagnostics()).then(() => shell.openExternal(REPO_URL + "/issues/new?template=bug_report.yml")); } }
    ] },
    { label: "About Deep Focus…", click: showAbout },
    { type: "separator" },
    fromTray
      ? { label: widget && widget.isVisible() ? "Hide widget" : "Show widget", accelerator: "Ctrl+Alt+W", click: toggleWidget }
      : { label: "Hide widget", accelerator: "Ctrl+Alt+W", click: hideWidget },
    { label: "Quit Deep Focus", click: () => app.quit() }
  ];
}

const trim = (t, n) => (t.length > n ? t.slice(0, n - 1) + "…" : t);
// Link the current task to the Revit model last seen in front
function linkItems() {
  const ct = status.tasks.find(t => t.id === status.cur), out = [];
  if (!ct) return out;
  const same = ct.p && lastRevitProj && ct.p.toLowerCase() === lastRevitProj.toLowerCase();
  if (lastRevitProj && !same) out.push({ label: `Link "${trim(ct.name, 30)}" to ${trim(lastRevitProj, 40)}`, click: () => sendCmd({ link: lastRevitProj }) });
  if (ct.p) out.push({ label: `Unlink from ${trim(ct.p, 40)}`, sublabel: same ? "Linked to the model in front" : "", click: () => sendCmd({ link: null }) });
  return out.length ? [{ type: "separator" }, ...out] : out;
}
const curTaskName = () => (status.tasks.find(t => t.id === status.cur) || {}).name || "";
function rebuildTray() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate(menuTemplate(true)));
  tray.setToolTip((PROFILE ? `[${PROFILE}] ` : "") + (status.tip || "Deep Focus"));
}

// ---------- IPC (validated; widget-only actions check the sender) ----------
const fromWidget = e => widget && e.sender === widget.webContents;
let drag = null;

ipcMain.on("df:menu", e => {
  if (!fromWidget(e)) return;
  menuOpen = true;
  Menu.buildFromTemplate(menuTemplate(false)).popup({ window: widget, callback: () => { menuOpen = false; } });
});
ipcMain.on("df:drag-start", (e, x, y) => {
  if (!fromWidget(e) || cfg.locked) return;
  const b = widget.getBounds();
  drag = { ox: x, oy: y, x: b.x, y: b.y, w: b.width, h: b.height };
});
ipcMain.on("df:drag-move", (e, x, y) => {
  if (!fromWidget(e) || !drag || !Number.isFinite(x) || !Number.isFinite(y)) return;
  widget.setBounds({ x: Math.round(drag.x + x - drag.ox), y: Math.round(drag.y + y - drag.oy), width: drag.w, height: drag.h });
});
ipcMain.on("df:drag-end", e => {
  if (!fromWidget(e) || !drag) return;
  drag = null;
  // Snap to the nearest screen edge when close
  const b = widget.getBounds();
  const a = screen.getDisplayMatching(b).workArea, snap = 14;
  let { x, y } = b;
  if (Math.abs(x - a.x) < snap) x = a.x + 4;
  if (Math.abs(a.x + a.width - (x + b.width)) < snap) x = a.x + a.width - b.width - 4;
  if (Math.abs(y - a.y) < snap) y = a.y + 4;
  if (Math.abs(a.y + a.height - (y + b.height)) < snap) y = a.y + a.height - b.height - 4;
  widget.setBounds({ x, y, width: b.width, height: b.height });
  cfg.x = x; cfg.y = y; saveCfg();
});
// Grow the widget for the stop-reason chips, then shrink back (keeps it on screen)
let expandedFrom = null;
ipcMain.on("df:expand", (e, h) => {
  if (!fromWidget(e)) return;
  const { width, height, zoom } = sizeOf();
  const b = widget.getBounds();
  if (h > 0) {
    if (!expandedFrom) expandedFrom = { y: b.y };
    const nh = Math.round(Math.max(BASE.h, h) * zoom);
    const wa = screen.getDisplayMatching(b).workArea;
    const y = Math.min(b.y, wa.y + wa.height - nh - 4);
    widget.setBounds({ x: b.x, y, width, height: nh });
    if (cfg.clickThrough) widget.setIgnoreMouseEvents(false);
  } else {
    const y = expandedFrom ? expandedFrom.y : b.y; expandedFrom = null;
    widget.setBounds({ x: b.x, y, width, height });
    applyClickThrough();
  }
});
ipcMain.on("df:interactive", (e, on) => {
  if (!fromWidget(e) || !cfg.clickThrough) return;
  on ? widget.setIgnoreMouseEvents(false) : widget.setIgnoreMouseEvents(true, { forward: true });
});
let lastTip = "";
ipcMain.on("df:status", (e, s) => {
  if (!fromWidget(e) || !s || typeof s !== "object") return;
  const changed = s.running !== status.running || s.skin !== status.skin || s.goal !== status.goal || s.auto !== status.auto || s.meeting !== status.meeting || s.manualMeeting !== status.manualMeeting || s.meetCount !== status.meetCount || s.cur !== status.cur || s.task !== status.task || JSON.stringify(s.tasks) !== JSON.stringify(status.tasks) || s.sessionGoal !== status.sessionGoal || JSON.stringify(s.remind) !== JSON.stringify(status.remind) || JSON.stringify(s.smart) !== JSON.stringify(status.smart);
  status = { running: !!s.running, skin: String(s.skin), goal: Number(s.goal) || 300, auto: !!s.auto, meeting: !!s.meeting, manualMeeting: !!s.manualMeeting, meetCount: !!s.meetCount, sessionGoal: Number(s.sessionGoal) || 50, remind: { eyes: !!s.remind?.eyes, eyeMin: Number(s.remind?.eyeMin) || 20, stretch: !!s.remind?.stretch, stretchMin: Number(s.remind?.stretchMin) || 60 }, smart: { autoFocus: !!s.smart?.autoFocus, autoPause: !!s.smart?.autoPause, askStop: !!s.smart?.askStop, followModel: !!s.smart?.followModel, revit: s.smart?.revit !== false }, tasks: Array.isArray(s.tasks) ? s.tasks : [], cur: String(s.cur || ""), lastDone: s.lastDone && s.lastDone.id ? s.lastDone : null, task: String(s.task || ""), tip: String(s.tip || "") };
  if (tray && status.tip !== lastTip) { tray.setToolTip((PROFILE ? `[${PROFILE}] ` : "") + status.tip); lastTip = status.tip; }
  if (changed) rebuildTray();
});
ipcMain.on("df:notify", (e, kind, text) => {
  if (!fromWidget(e) || !["nudge", "break", "goal", "auto", "custom"].includes(kind)) return;
  notify(kind, String(text || "").slice(0, 200));
});
ipcMain.on("df:show-widget", showWidget);
ipcMain.on("df:open-dashboard", () => openDashboard());

// ---------- Hardening ----------
app.on("web-contents-created", (_e, wc) => {
  wc.on("will-navigate", ev => ev.preventDefault());
  wc.on("will-attach-webview", ev => ev.preventDefault());
  wc.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
});

// ---------- Lifecycle ----------
app.on("second-instance", () => showWidget());

// 1.0.1: a "Launch at Windows startup" entry left pointing at a missing Deep Focus.exe, or into another
// Windows user's profile (for example after that account was deleted), is removed at every start.
function otherUsersProfile(p) {
  try {
    const me = path.resolve(process.env.USERPROFILE || require("os").homedir()).toLowerCase();
    const users = path.dirname(me);
    const t = path.resolve(String(p)).toLowerCase();
    if (!t.startsWith(users + path.sep)) return false;
    return !(t === me || t.startsWith(me + path.sep));
  } catch { return false; }
}
function repairLoginItems() {
  if (process.platform !== "win32") return;
  try {
    for (const it of app.getLoginItemSettings().launchItems || []) {
      if (it.path && (!fs.existsSync(it.path) || otherUsersProfile(it.path))) {
        app.setLoginItemSettings({ openAtLogin: false, path: it.path, name: it.name });
        log("info", `Removed a stale startup entry: ${it.path}`);
      }
    }
  } catch (e) { log("warn", `Startup entry check failed: ${e && e.message}`); }
}

app.whenReady().then(() => {
  repairLoginItems();
  log("info", `Deep Focus ${app.getVersion()} starting${PROFILE ? ` · profile ${PROFILE}` : ""}${DEBUG ? " · verbose" : ""} · Windows ${require("os").release()} · Electron ${process.versions.electron}`);
  log("info", `App tracking: ${monitor.available() ? "available" : "not available" + (monitor.loadError() ? ` (${monitor.loadError()})` : "")}`);
  app.on("before-quit", () => log("info", "Quitting"));
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  session.defaultSession.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(file|devtools|data|blob):/i.test(d.url) }));

  loadCfg();
  createWidget();

  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
  tray.on("click", showWidget);
  tray.on("double-click", showWidget);
  rebuildTray();

  pollTeams(); setInterval(pollTeams, 10000);
  sampleOwnCpu(); setInterval(sampleOwnCpu, 30000);
  setInterval(remindTick, RM_STEP * 1000);
  powerMonitor.on("lock-screen", () => { eyeAcc = 0; stretchAcc = 0; locked = true; lockAt = Date.now(); pushActivity(); });
  powerMonitor.on("unlock-screen", () => { locked = false; pushActivity(); });
  powerMonitor.on("suspend", () => { locked = true; lockAt = Date.now(); });
  powerMonitor.on("resume", () => { pushActivity(); });   // stays locked until Windows says it is unlocked
  setInterval(pushActivity, 5000);
  setInterval(readRevitLog, 4000);
  checkJournals(); setInterval(checkJournals, 15000);
  readRevitLog();
  ensureStartMenuShortcut();

  globalShortcut.register("Control+Alt+F", () => sendCmd("toggle"));
  globalShortcut.register("Control+Alt+T", () => setClickThrough(!cfg.clickThrough));
  globalShortcut.register("Control+Alt+W", toggleWidget);
  globalShortcut.register("Control+Alt+D", () => sendCmd({ finish: true }));
  globalShortcut.register("Control+Alt+M", () => sendCmd({ meeting: !status.meeting }));

  const recheckScreen = () => {
    if (!widget) return;
    const b = widget.getBounds();
    if (!onScreen(b.x, b.y, b.width, b.height)) resetPosition();
    applyPinned();
  };
  screen.on("display-removed", recheckScreen);
  screen.on("display-metrics-changed", recheckScreen);   // docking, resolution or scaling changes
  setInterval(keepOnTop, 3000);
});

app.on("window-all-closed", e => e?.preventDefault?.());
app.on("will-quit", () => globalShortcut.unregisterAll());
