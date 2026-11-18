#!/usr/bin/env node
// Quick checks before a commit: builds, compiles every script, and tests the shared logic.
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const assert = require("assert");
const { execFileSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
execFileSync(process.execPath, [path.join(__dirname, "build.js")], { stdio: "inherit" });
let failed = 0;
const test = (name, fn) => { try { fn(); console.log("  ok  " + name); } catch (e) { failed++; console.log("  FAIL " + name + "\n       " + (e.message || e)); } };

console.log("\nCompile");
const files = [];
for (const dir of ["out/app", "out/web"]) for (const f of fs.readdirSync(path.join(ROOT, dir))) files.push(path.join(dir, f));
for (const f of files) {
  const full = path.join(ROOT, f);
  if (f.endsWith(".js")) test(f, () => new vm.Script(fs.readFileSync(full, "utf8"), { filename: f }));
  if (f.endsWith(".html")) {
    const scripts = [...fs.readFileSync(full, "utf8").matchAll(/<script(?: id="[^"]*")?>([\s\S]*?)<\/script>/g)];
    scripts.forEach((m, i) => test(`${f} script ${i + 1}`, () => new vm.Script(m[1], { filename: f })));
  }
}

console.log("\nShared logic");
const store = {};
const sandbox = { window: {}, localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } }, console, Date, Math, JSON, Intl };
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, "out/app/core.js"), "utf8"), sandbox);
const C = sandbox.DFCore;

test("a new user starts with the welcome and generic hours", () => {
  const S = C.sanitize(null);
  assert.strictEqual(S.setup, false);
  assert.strictEqual(S.shift.start, "09:00");
  assert.strictEqual(S.shift.end, "17:00");
});
test("existing history skips the welcome", () => {
  const now = Date.now();
  assert.strictEqual(C.sanitize({ sessions: [{ s: now - 36e5, e: now - 18e5, t: "Work" }] }).setup, true);
});
test("model names match loosely", () => {
  assert.ok(C.projMatch("Tower_MEP", "tower mep"));
  assert.ok(C.projMatch("Tower-MEP.rvt", "Tower_MEP"));
  assert.ok(!C.projMatch("Tower_MEP", "Tower_ARCH"));
  assert.ok(!C.projMatch("", ""));
});
test("the most recently used task for a model wins", () => {
  const now = Date.now();
  const S = C.sanitize({ sessions: [{ s: now - 5 * 36e5, e: now - 4 * 36e5, t: "A", k: "aaaaaaa1" }, { s: now - 2 * 36e5, e: now - 36e5, t: "B", k: "bbbbbbb2" }],
    tasks: [{ id: "aaaaaaa1", name: "A", created: now - 9e6, p: "Tower_MEP" }, { id: "bbbbbbb2", name: "B", created: now - 9e6, p: "tower mep" }] });
  assert.strictEqual(C.taskForProject(S, "Tower_MEP").id, "bbbbbbb2");
});
test("unsafe input is cleaned", () => {
  const S = C.sanitize({ goal: 1e9, shift: { start: "99:99" }, tasks: [{ id: "x", name: "<b>\u0000hi" }] });
  assert.ok(S.goal <= 960);
  assert.strictEqual(S.shift.start, "09:00");
});

console.log(failed ? `\n${failed} check(s) failed` : "\nAll checks passed");
process.exit(failed ? 1 : 0);
