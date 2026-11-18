# Contributing to Deep Focus

Thanks for helping. Bug reports, ideas and pull requests are all welcome.

## Reporting a bug or asking for a feature

Open an [issue](https://github.com/abolbeil/deep-focus/issues/new/choose). For bugs, say what you did, what you expected, and what happened instead. A screenshot of the widget or dashboard helps a lot. Your Windows version and the Deep Focus version (right-click the widget → About Deep Focus) help too.

## Working on the code

```bash
npm install
npm start        # build and run
npm run check    # run before every pull request
```

- Edit files in `src/`. The `out/` folder is generated: don't edit it.
- Shared logic (day bar, tasks, stop reasons, data cleaning) lives in `src/segs.js`. The build inserts it into both the widget (`core.js`) and the dashboard, so change it once.
- Reports live in `src/report.js` and `src/report.css`. The build inserts them into the dashboard and the report window.
- `src/dashboard.html` also works on its own as the browser version (`out/web/index.html`). Desktop-only features check `window.dfApp`.
- Windows API calls are in `src/monitor.js`. On other systems it reports "not available" and the app still runs, so you can work on most things on macOS or Linux.

## Guidelines

- **Privacy first.** No network access, no analytics, no reading screen content or keystrokes. Pull requests that add any of these won't be accepted.
- **Keep it light.** The widget runs all day: avoid work on every tick, and prefer polling every few seconds to tight loops.
- **Validate everything** that crosses from a page to the main process, and everything loaded from storage.
- **Plain language** in the interface: short sentences, no jargon.
- Match the existing style: plain JavaScript, no frameworks, no build step beyond `scripts/build.js`.

## Releasing (maintainers)

1. Update `version` in `package.json` and add a section to `CHANGELOG.md`.
2. Commit, then tag: `git tag v1.2.0 && git push --tags`.
3. The **Release** workflow builds the Windows zip and attaches it to a new GitHub release.
