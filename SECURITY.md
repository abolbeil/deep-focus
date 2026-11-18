# Security and privacy

Deep Focus is built to be safe to run on a work computer.

## What it stores, and where

- **History and settings:** in the app's own storage under `%APPDATA%\Deep Focus` (sessions, tasks, stop reasons, meetings, reminders, settings).
- **Backups:** one JSON file per day in `Documents\Deep Focus\Backups` (the last 30 are kept).
- **Revit link (optional):** if you install the pyRevit extension, it appends load and sync times to `%LOCALAPPDATA%\DeepFocus\revit-events.jsonl`.

Nothing is stored anywhere else, and nothing leaves your computer.

## What it reads

- **The window in front:** its process name, so it can tell a design app from email or a browser. For Revit, the title bar, to read the model name.
- **Idle time and lock state:** from Windows, to notice when you're away.
- **Microphone use:** Windows records which apps are using the microphone. Deep Focus reads that list to notice calls. It never opens or listens to the microphone.
- **Revit journals:** the end of Revit's own journal file, to tell a normal close from a crash.

It never reads your screen, keystrokes, clipboard, files or documents.

## How the app is locked down

- Every network request from the app's windows is blocked. Pages are loaded from local files only, under a strict Content Security Policy.
- Windows use context isolation and the Chromium sandbox, with Node.js turned off in every page.
- Pages talk to the main process only through a small, validated bridge (`src/preload.js`). Every message is type-checked and size-limited.
- Permission requests (camera, microphone, notifications from pages, and so on) are denied.
- Stored data is cleaned and validated every time it's loaded.
- The app doesn't need administrator rights and doesn't change system settings. "Launch at Windows startup" uses the standard per-user setting.

## Reporting a vulnerability

Please don't open a public issue for a security problem. Use GitHub's private reporting instead: **Security → Report a vulnerability** on the repository page. You'll get a reply as soon as possible.
