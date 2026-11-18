<div align="center">

<img src="src/icon.png" width="84" alt="">

# Deep Focus

**A small always-on-top focus tracker for Windows.**
Click to start, click to stop, and see where your day really went.

Free · Open source · Private · Works offline

[**Download for Windows**](https://github.com/abolbeil/deep-focus/releases/latest) · [Try it in your browser](https://abolbeil.github.io/deep-focus/) · [Report a problem](https://github.com/abolbeil/deep-focus/issues/new/choose)

<img src="docs/screenshots/widget.png" width="430" alt="The Deep Focus widget: a timer, today's focus against the goal, and a coloured bar of the day">

</div>

## Why

Most of us can't say how many hours of real, uninterrupted work we did today. Deep Focus answers that with as little effort as possible: a small widget sits on top of your other windows, you click it when you start focused work, and a coloured bar fills up through the day. It can also start and stop by itself, notice calls and meetings, and ask why you stopped, so the numbers stay honest without you having to keep a timesheet.

## Features

- **Tiny widget, always visible.** A timer, today's total against your goal, and a bar of the day. Drag it anywhere; it stays on top.
- **One click to start or stop.** Or let it start by itself after a few minutes of steady work, and pause when you walk away.
- **The colours of your day.** Focus, overtime, meetings, interruptions, breaks, time away and untracked time, each with its own colour.
- **Tasks.** Pick a task and every session counts toward it. See the running total and a log of every session. Rename, delete or finish it, with Undo if you slip.
- **Stop reasons.** When you stop, one tap says why: coffee, a call, a model issue. "Lost" time turns into an honest record.
- **Meetings.** Teams, Zoom, Webex and browser calls are noticed automatically and shown in purple.
- **Reports.** Today, yesterday, a week, a month or any dates you choose. Save as PDF or CSV, or copy a short summary.
- **Coach.** Your pace toward the daily goal, your best focus hours, and gentle tips.
- **Reminders.** 20-20-20 eye breaks, stretches, a break after long focus, and your own (lunch, medicine).
- **Themes.** Six colour themes, light and dark.
- **For Revit users (optional).** Time spent waiting on model loads and syncs, crash detection, and tasks that switch with the model you're working in.

<p align="center">
<img src="docs/screenshots/dashboard.png" width="300" alt="The dashboard with the focus dial, tasks and the work day">
&nbsp;
<img src="docs/screenshots/report-month.png" width="470" alt="A monthly focus report with figures, a calendar and a chart">
</p>

## Get started

1. Download the **DeepFocus-Windows-x64** zip from the [latest release](https://github.com/abolbeil/deep-focus/releases/latest).
2. Unzip it anywhere, for example into Documents, and keep the folder together.
3. Double-click **DeepFocus.exe**. A short welcome asks for your working hours, daily goal and theme.

> Windows SmartScreen may warn you because the app isn't code-signed. Click **More info**, then **Run anyway**.

No installer, no account, no admin rights. To remove it, delete the folder (and `%APPDATA%\Deep Focus` if you want your history gone too).

Not on Windows? The [browser version](https://abolbeil.github.io/deep-focus/) has the dashboard, tasks and reports, and keeps everything in your browser.

## Using it

| Do this | To |
| --- | --- |
| Click the widget | Start or stop focusing |
| Right-click the widget | Tasks, themes, reminders, reports and settings |
| Drag the widget | Move it anywhere |
| <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>F</kbd> | Start or stop, from any app |
| <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>D</kbd> | Finish the current task |
| <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>M</kbd> | Start a meeting |
| <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>T</kbd> | Click-through on or off (hold <kbd>Ctrl</kbd> over the widget to use it) |
| <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>W</kbd> | Show or hide the widget |

The **Guide** button in the dashboard explains everything else.

### The colours of your day

| Colour | Means |
| --- | --- |
| Green | Focused, inside your working hours |
| Blue | Overtime: focus outside your working hours |
| Purple | Meetings and calls |
| Orange | Interruptions (calls, questions, model issues) |
| Teal | Breaks (coffee, lunch, stretches) |
| Amber | Waiting on Revit (load, sync, save) |
| Red | Lost: the app was open in your working hours, but you weren't focusing |
| Slate | Away from the computer (idle or locked) |
| Grey | Not tracked: the app wasn't running. Never counted as lost. |

### Reports

Open **Report** from the widget menu or the dashboard. Pick Today, Yesterday, This week, Last week, This month, Last month, or your own dates. A single day shows an hour-by-hour bar and every session with its task. Save it as PDF or CSV, or copy a summary into an email.

<p align="center"><img src="docs/screenshots/report-day.png" width="560" alt="A daily focus report with an hour-by-hour bar and a list of sessions"></p>

### Revit (optional)

Tick **I use Autodesk Revit** in the welcome, or later in the widget menu under **Revit**. Deep Focus then:

- notices when Revit is busy loading, syncing or saving, and counts that as waiting rather than lost time;
- reads Revit's own journal to tell a normal close from a crash, and asks you to confirm;
- lets you link a task to a model, and switches to that task when the model is in front.

Everything is read from outside Revit. Nothing runs inside it unless you choose to install the small optional [pyRevit extension](pyrevit/) for exact load and sync times.

## Privacy

- Your data stays on your computer: `%APPDATA%\Deep Focus`, with a daily backup in `Documents\Deep Focus\Backups`.
- The app makes **no internet connections**. It blocks all network requests and uses system fonts.
- App tracking only looks at which kind of app is in front (design app, email, chat, browser) and, for Revit, the model name in the title bar. It never reads your screen, keystrokes or documents.
- Call detection checks which apps Windows says are using the microphone. It never listens.

More detail in [SECURITY.md](SECURITY.md).

## Build it yourself

You need [Node.js](https://nodejs.org) 18 or newer.

```bash
git clone https://github.com/abolbeil/deep-focus.git
cd deep-focus
npm install
npm start          # build and run the app
npm run check      # build, compile every script and run the logic tests
npm run package    # make out/DeepFocus-Windows-x64-vX.Y.Z.zip
```

`npm run package` works on Windows, macOS and Linux; it downloads the official Electron build for Windows.

How the code is laid out:

| Path | What it is |
| --- | --- |
| `src/main.js` | Electron main process: the widget window, menus, tray, hotkeys, backups, reminders |
| `src/monitor.js` | Reads the foreground app and Revit's state through the Windows API (koffi) |
| `src/widget.html` | The always-on-top widget |
| `src/dashboard.html` | The dashboard. Also the browser version on its own |
| `src/segs.js` | Shared logic: day bar, tasks, stop reasons, reminders, data cleaning |
| `src/core.js` | The widget's data layer (segs.js is inserted at build time) |
| `src/report.*` | Reports, shared by the dashboard and the report window |
| `pyrevit/` | Optional pyRevit extension for exact Revit times |
| `scripts/` | Build, package and check scripts |

## Contributing

Ideas, bug reports and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

[MIT](LICENSE). Free to use, change and share, at home or at work.
