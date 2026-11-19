"use strict";
// Deep Focus activity monitor (Windows). Reads only: which app is in front, whether
// Revit is responding, and the Revit model name from Revit's own title bar.
// No screenshots, no keystrokes, no window titles of other apps are kept.
const path = require("path");
const os = require("os");

let api = null;
let loadError = "";
function load() {
  if (api !== null) return api;
  api = false;
  if (process.platform !== "win32") { loadError = "not Windows"; return api; }
  try {
    const koffi = require("koffi");
    const user32 = koffi.load("user32.dll");
    const kernel32 = koffi.load("kernel32.dll");
    const POINT = koffi.struct("DF_POINT", { x: "int32", y: "int32" });
    const CURSORINFO = koffi.struct("DF_CURSORINFO", { cbSize: "uint32", flags: "uint32", hCursor: "void *", pt: POINT });
    koffi.struct("DF_FILETIME", { lo: "uint32", hi: "uint32" });
    const LoadCursorW = user32.func("void *LoadCursorW(void *hInst, uintptr_t name)");
    api = {
      GetCursorInfo: user32.func("bool GetCursorInfo(_Inout_ DF_CURSORINFO *pci)"),
      GetProcessTimes: kernel32.func("bool GetProcessTimes(void *h, _Out_ DF_FILETIME *c, _Out_ DF_FILETIME *e, _Out_ DF_FILETIME *k, _Out_ DF_FILETIME *u)"),
      ciSize: koffi.sizeof(CURSORINFO),
      busyCursors: [32514].map(id => { try { return koffi.address(LoadCursorW(null, id)); } catch { return 0n; } }).filter(Boolean),
      GetForegroundWindow: user32.func("void *GetForegroundWindow()"),
      GetWindowThreadProcessId: user32.func("uint32 GetWindowThreadProcessId(void *hWnd, _Out_ uint32 *pid)"),
      GetWindowTextW: user32.func("int GetWindowTextW(void *hWnd, uint8_t *buf, int max)"),
      IsHungAppWindow: user32.func("bool IsHungAppWindow(void *hWnd)"),
      IsWindow: user32.func("bool IsWindow(void *hWnd)"),
      OpenProcess: kernel32.func("void *OpenProcess(uint32 access, bool inherit, uint32 pid)"),
      QueryFullProcessImageNameW: kernel32.func("bool QueryFullProcessImageNameW(void *h, uint32 flags, uint8_t *buf, _Inout_ uint32 *size)"),
      CloseHandle: kernel32.func("bool CloseHandle(void *h)"),
      address: koffi.address
    };
  } catch (e) { api = false; loadError = String(e && e.message || e).slice(0, 300); }
  return api;
}

const CATS = [
  [/^(revit|acad|accoreconsole|roamer|navisworks|revu|dynamosandbox|sketchup|rhino|3dsmax|tekla|archicad|solidworks|inventor|civil3d|map3d|magicad|plant3d)$/i, "design"],
  [/^(excel|winword|powerpnt|onenote|acrobat|acrord32|foxitpdfeditor|foxitphantompdf|sumatrapdf|pdfxedit|notepad\+\+|code|devenv|visio|winproj|msaccess)$/i, "docs"],
  [/^(outlook|olk|hxoutlook|ms-teams|teams|slack|zoom|whatsapp|skype|lync|telegram)$/i, "comms"],
  [/^(chrome|msedge|firefox|brave|opera|iexplore|vivaldi|arc)$/i, "web"]
];
// Windows shell bits and Deep Focus itself don't change the category
const IGNORE = /^(deepfocus|deep focus|electron|searchhost|searchapp|shellexperiencehost|startmenuexperiencehost|lockapp|applicationframehost|textinputhost|systemsettings|taskmgr)$/i;

function classify(name) {
  for (const [re, cat] of CATS) if (re.test(name)) return cat;
  return "other";
}

const USER = (() => { try { return os.userInfo().username.toLowerCase(); } catch { return ""; } })();
// "Autodesk Revit 2024 - [Tower_MEP_jsmith - Floor Plan: Level 1]"  ->  "Tower_MEP"
function revitProject(title) {
  const m = /^Autodesk Revit[^-\[]*-\s*\[?(.*?)\]?\s*$/i.exec(title || "");
  if (!m) return "";
  let name = m[1].split(" - ")[0].trim().replace(/\.(rvt|rfa|rte)$/i, "");
  if (USER && name.toLowerCase().endsWith("_" + USER)) name = name.slice(0, -USER.length - 1);
  name = name.replace(/\s*\((recovery|detached)\)\s*$/i, "");
  if (!name || /^(home|recent files|autodesk revit.*)$/i.test(name)) return "";
  return name.slice(0, 60);
}

const wbuf = Buffer.alloc(1024), pbuf = Buffer.alloc(1040);
let lastCat = "", revitHwnd = null, revitPid = 0, revitProc = null, cpuPrev = null;

// Revit processor use, in cores (1.0 = one core fully busy), averaged since the last sample
function revitCpu(a) {
  if (!revitPid) return 0;
  try {
    if (!revitProc) { const h = a.OpenProcess(0x1000, false, revitPid); if (!h || a.address(h) === 0n) { revitPid = 0; return 0; } revitProc = h; cpuPrev = null; }
    const c = {}, e = {}, k = {}, u = {};
    if (!a.GetProcessTimes(revitProc, c, e, k, u) || (e.lo || e.hi)) {   // exited
      a.CloseHandle(revitProc); revitProc = null; revitPid = 0; cpuPrev = null; return 0;
    }
    const busyMs = ((k.hi * 4294967296 + k.lo) + (u.hi * 4294967296 + u.lo)) / 1e4, now = Date.now();
    const prev = cpuPrev; cpuPrev = { busyMs, now };
    if (!prev || now <= prev.now) return 0;
    return Math.max(0, (busyMs - prev.busyMs) / (now - prev.now));
  } catch { return 0; }
}
function busyCursor(a) {
  try {
    const ci = { cbSize: a.ciSize, flags: 0, hCursor: null, pt: { x: 0, y: 0 } };
    if (!a.GetCursorInfo(ci) || !ci.hCursor) return false;
    const h = a.address(ci.hCursor);
    return a.busyCursors.includes(h);
  } catch { return false; }
}

function procName(a, pid) {
  const h = a.OpenProcess(0x1000, false, pid);
  if (!h || a.address(h) === 0n) return "";
  try {
    const size = [520];
    if (!a.QueryFullProcessImageNameW(h, 0, pbuf, size)) return "";
    return path.basename(pbuf.toString("utf16le", 0, size[0] * 2)).replace(/\.exe$/i, "");
  } finally { a.CloseHandle(h); }
}

// Returns {cat, proj, revitBusy, revitFront, revitCursor, revitCpu, available}
function sample(opts) {
  const revitChecks = !opts || opts.revitChecks !== false;
  const a = load();
  if (!a) return { cat: "", proj: "", revitBusy: false, revitFront: false, revitCursor: false, revitCpu: 0, available: false };
  try {
    const hwnd = a.GetForegroundWindow();
    let name = "", proj = "", fgPid = 0;
    if (hwnd && a.address(hwnd) !== 0n) {
      const pid = [0];
      a.GetWindowThreadProcessId(hwnd, pid);
      fgPid = pid[0];
      if (fgPid) name = procName(a, fgPid);
      if (/^revit$/i.test(name)) {
        revitHwnd = hwnd;
        if (fgPid !== revitPid) { if (revitProc) { try { a.CloseHandle(revitProc); } catch {} } revitProc = null; revitPid = fgPid; cpuPrev = null; }
        const n = a.GetWindowTextW(hwnd, wbuf, 512);
        proj = revitProject(wbuf.toString("utf16le", 0, Math.max(0, n) * 2));
      }
    }
    const lockScreen = !name || /^(lockapp|logonui)$/i.test(name);
    if (lockScreen) lastCat = "";
    else if (!IGNORE.test(name)) lastCat = classify(name);
    let revitBusy = false;
    if (revitHwnd) {
      if (!revitChecks) revitBusy = false;
      else if (a.IsWindow(revitHwnd)) revitBusy = !!a.IsHungAppWindow(revitHwnd);
      else revitHwnd = null;
    }
    const revitFront = /^revit$/i.test(name);
    return { cat: lastCat, proj: lastCat === "design" ? proj : "", revitBusy, revitFront, lockScreen,
      revitCursor: revitChecks && revitFront && busyCursor(a), revitCpu: revitChecks ? revitCpu(a) : 0, available: true };
  } catch {
    return { cat: lastCat, proj: "", revitBusy: false, revitFront: false, revitCursor: false, revitCpu: 0, available: true };
  }
}

module.exports = { sample, revitProject, classify, available: () => !!load(), loadError: () => loadError };
