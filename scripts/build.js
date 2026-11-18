#!/usr/bin/env node
// Builds the app from src/ into out/:
//   out/app  the Electron app (widget, dashboard, report, main process)
//   out/web  the browser version (one self-contained page, works offline)
//
// Shared code lives in one place and is inserted here:
//   src/segs.js            -> core.js (desktop) and the dashboard page
//   src/report.js / .css   -> the dashboard page and the report window
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const SRC = path.join(ROOT, "src");
const OUT = path.join(ROOT, "out");
const APP = path.join(OUT, "app");
const WEB = path.join(OUT, "web");
const pkg = require(path.join(ROOT, "package.json"));
const read = f => fs.readFileSync(path.join(SRC, f), "utf8");

// System fonts only: nothing is fetched from the internet
const FONTS = '--f-display:"Segoe UI Variable Display","Segoe UI",system-ui,-apple-system,sans-serif;\n' +
              '  --f-mono:"Cascadia Mono","Cascadia Code",Consolas,ui-monospace,SFMono-Regular,Menlo,monospace;';
const CSP = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src blob:">`;

function must(text, find, label) {
  if (!text.includes(find)) throw new Error(`build: could not find ${label || JSON.stringify(find.slice(0, 60))}`);
}
function includeSegs(text) {
  const mark = "  /* @include segs.js (inserted by scripts/build.js) */\n";
  must(text, mark, "the segs.js include marker");
  return text.replace(mark, () => read("segs.js") + "\n");
}
function includeReport(text) {
  must(text, "/*RP-CSS-START*/\n/*RP-CSS-END*/", "the report CSS marker");
  must(text, '<script id="rp-js">\n</script>', "the report JS marker");
  return text
    .replace("/*RP-CSS-START*/\n/*RP-CSS-END*/", () => "/*RP-CSS-START*/\n" + read("report.css") + "/*RP-CSS-END*/")
    .replace('<script id="rp-js">\n</script>', () => '<script id="rp-js">\n' + read("report.js") + "</script>");
}
const subFonts = css => css.replace(/--f-display:[^;]+;\s*--f-mono:[^;]+;/, FONTS);

// ----- the dashboard page, shared by both builds -----
let page = includeReport(includeSegs(read("dashboard.html")));
page = page.replace(/<link rel="preconnect"[^>]*>\n?/g, "").replace(/<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com[^>]*>\n?/g, "");
const head = page.split("<style>")[0];
let style = subFonts(page.split("<style>")[1].split("</style>")[0]);
const body = page.split("</style>").slice(1).join("</style>");
const tokens = style.split("*{box-sizing:border-box}")[0];   // colour tokens for the widget and report window

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(APP, { recursive: true });
fs.mkdirSync(WEB, { recursive: true });

// ----- web version -----
const title = (head.match(/<title>(.*?)<\/title>/) || [, "Deep Focus"])[1];
fs.writeFileSync(path.join(WEB, "index.html"),
  `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n` +
  `<title>${title}</title>\n<meta name="description" content="A free, private focus tracker. Everything stays in your browser.">\n` +
  `<style>${style}</style>\n</head>\n<body>\n${body}\n</body>\n</html>\n`);

// ----- desktop app -----
let desk = body;
for (const [a, b] of [
  [">Pop out widget</button>", ">Show widget</button>"],
  ["  async function popOut(){\n", "  async function popOut(){\n    if (window.dfApp) { window.dfApp.showWidget(); return; }\n"],
  ["  function autoCheck(now){\n", "  function autoCheck(now){\n    if (window.dfApp) return; // the desktop widget owns auto start/stop\n"]
]) { must(desk, a); desk = desk.replace(a, b); }
fs.writeFileSync(path.join(APP, "index.html"),
  `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n${CSP}\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>Deep Focus</title>\n<style>${style}</style>\n</head>\n<body>\n${desk}\n</body>\n</html>\n`);
fs.writeFileSync(path.join(APP, "widget.html"), read("widget.html").replace("/*TOKENS*/", tokens));
fs.writeFileSync(path.join(APP, "report.html"), read("report.html").replace("/*TOKENS*/", tokens).replace("/*RPCSS*/", read("report.css")));
fs.writeFileSync(path.join(APP, "core.js"), includeSegs(read("core.js")));
for (const f of ["main.js", "preload.js", "monitor.js", "report.js", "icon.png"]) fs.copyFileSync(path.join(SRC, f), path.join(APP, f));

// Windows API access (koffi). Only the binaries we need are copied.
const K = path.dirname(require.resolve("koffi/package.json"));
const KD = path.join(APP, "node_modules", "koffi");
fs.mkdirSync(KD, { recursive: true });
for (const f of ["index.js", "indirect.js", "package.json", "LICENSE.txt"]) if (fs.existsSync(path.join(K, f))) fs.copyFileSync(path.join(K, f), path.join(KD, f));
const targets = ["win32_x64"];
if (process.platform !== "win32") targets.push(`${process.platform}_${process.arch}`);   // lets `npm start` run on other systems
for (const t of targets) {
  const from = path.join(K, "build", "koffi", t);
  if (fs.existsSync(from)) fs.cpSync(from, path.join(KD, "build", "koffi", t), { recursive: true });
}
fs.cpSync(path.join(ROOT, "pyrevit", "DeepFocus.extension"), path.join(APP, "pyrevit", "DeepFocus.extension"), { recursive: true });
fs.writeFileSync(path.join(APP, "package.json"), JSON.stringify({
  name: "deep-focus", productName: "Deep Focus", version: pkg.version,
  description: pkg.description, license: pkg.license, main: "main.js"
}, null, 2));

console.log(`Built Deep Focus ${pkg.version}\n  out/app  desktop app\n  out/web  browser version`);
