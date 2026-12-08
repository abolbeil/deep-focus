#!/usr/bin/env node
// Packages the built app (out/app) into a portable Windows folder and zip:
//   out/DeepFocus/                         DeepFocus.exe and everything it needs
//   out/DeepFocus-Windows-x64-vX.Y.Z.zip   the download for GitHub Releases
// Works on Windows, macOS and Linux: it downloads the official Electron build for Windows.
"use strict";
const fs = require("fs");
const path = require("path");
const { downloadArtifact } = require("@electron/get");
const yauzl = require("yauzl");
const ResEdit = require("resedit");

const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "out");
const APP = path.join(OUT, "app");
const DIST = path.join(OUT, "DeepFocus");
const pkg = require(path.join(ROOT, "package.json"));
const electronVersion = require("electron/package.json").version;
// --test-kit adds shortcuts for local testing: a separate test profile and a detailed log
const TEST_KIT = process.argv.includes("--test-kit");

function setExeResources(exePath) {
  const exe = ResEdit.NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true });
  const res = ResEdit.NtExecutableResource.from(exe);
  const ico = ResEdit.Data.IconFile.from(fs.readFileSync(path.join(ROOT, "src", "icon.ico")));
  const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
  const id = groups.length ? groups[0].id : 1, lang = groups.length ? groups[0].lang : 1033;
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, id, lang, ico.icons.map(i => i.data));
  const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0];
  const [a, b, c] = pkg.version.split(".").map(n => parseInt(n, 10) || 0);
  vi.setStringValues({ lang: 1033, codepage: 1200 }, {
    FileDescription: "Deep Focus", ProductName: "Deep Focus", CompanyName: "Deep Focus (open source)",
    OriginalFilename: "DeepFocus.exe", InternalName: "DeepFocus", LegalCopyright: "MIT licence"
  });
  vi.setFileVersion(a, b, c, 0, 1033); vi.setProductVersion(a, b, c, 0, 1033);
  vi.outputToResourceEntries(res.entries);
  res.outputResource(exe);
  fs.writeFileSync(exePath, Buffer.from(exe.generate()));
}

// Unzips the official Electron download. Every entry must stay inside `dir`, and links are refused.
async function extract(zipFile, dir) {
  const root = path.resolve(dir);
  const zip = await yauzl.openPromise(zipFile, { lazyEntries: true, validateEntrySizes: true });
  await new Promise((resolve, reject) => {
    zip.on("error", reject);
    zip.on("end", resolve);
    zip.on("entry", entry => {
      const target = path.resolve(root, entry.fileName);
      const mode = (entry.externalFileAttributes >>> 16) & 0o170000;
      if (target !== root && !target.startsWith(root + path.sep)) return reject(new Error("Unsafe path in zip: " + entry.fileName));
      if (mode === 0o120000) return reject(new Error("Link in zip refused: " + entry.fileName));
      if (/\/$/.test(entry.fileName)) { fs.mkdirSync(target, { recursive: true }); return zip.readEntry(); }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      zip.openReadStream(entry, (err, rs) => {
        if (err) return reject(err);
        const ws = fs.createWriteStream(target);
        ws.on("error", reject); ws.on("close", () => zip.readEntry());
        rs.on("error", reject); rs.pipe(ws);
      });
    });
    zip.readEntry();
  });
  zip.close();
}

async function zipFolder(dir, file) {
  const { ZipArchive } = await import("archiver");
  return new Promise((resolve, reject) => {
    const out = fs.createWriteStream(file);
    const zip = new ZipArchive({ zlib: { level: 9 } });
    out.on("close", resolve); zip.on("error", reject);
    zip.pipe(out); zip.directory(dir, path.basename(dir)); zip.finalize();
  });
}

(async () => {
  if (!fs.existsSync(path.join(APP, "main.js"))) throw new Error("Run `npm run build` first.");
  console.log(`Downloading Electron ${electronVersion} for Windows x64…`);
  const zip = await downloadArtifact({ version: electronVersion, artifactName: "electron", platform: "win32", arch: "x64" });
  fs.rmSync(DIST, { recursive: true, force: true });
  await extract(zip, DIST);

  fs.renameSync(path.join(DIST, "electron.exe"), path.join(DIST, "DeepFocus.exe"));
  fs.rmSync(path.join(DIST, "resources", "default_app.asar"), { force: true });
  fs.cpSync(APP, path.join(DIST, "resources", "app"), { recursive: true });
  // Only the Windows koffi binary belongs in the Windows download
  const kb = path.join(DIST, "resources", "app", "node_modules", "koffi", "build", "koffi");
  for (const d of fs.readdirSync(kb)) if (d !== "win32_x64") fs.rmSync(path.join(kb, d), { recursive: true, force: true });
  fs.cpSync(path.join(ROOT, "pyrevit", "DeepFocus.extension"), path.join(DIST, "pyRevit", "DeepFocus.extension"), { recursive: true });
  fs.copyFileSync(path.join(ROOT, "docs", "READ ME.txt"), path.join(DIST, "READ ME.txt"));
  fs.copyFileSync(path.join(ROOT, "LICENSE"), path.join(DIST, "LICENSE.txt"));
  fs.renameSync(path.join(DIST, "LICENSE"), path.join(DIST, "LICENSE.electron.txt"));
  setExeResources(path.join(DIST, "DeepFocus.exe"));
  if (TEST_KIT) {
    const cmd = (name, args) => fs.writeFileSync(path.join(DIST, name), `@echo off\r\nstart "" "%~dp0DeepFocus.exe" ${args}\r\n`);
    cmd("1 - Try as a new user (test data).cmd", "--profile=test --verbose");
    cmd("2 - Run with my real data (debug log).cmd", "--verbose");
  }

  const file = path.join(OUT, TEST_KIT ? `DeepFocus-TestKit-v${pkg.version}.zip` : `DeepFocus-Windows-x64-v${pkg.version}.zip`);
  fs.rmSync(file, { force: true });
  await zipFolder(DIST, file);
  console.log(`Packaged ${path.relative(ROOT, file)} (${(fs.statSync(file).size / 1048576).toFixed(1)} MB)`);
})().catch(e => { console.error(e.message || e); process.exit(1); });
