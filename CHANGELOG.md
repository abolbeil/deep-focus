# Changelog

## 1.0.2 (2026-12-08)

- Security: Electron 33 (end of life since April 2025) updated to Electron 45.6.1, with current Chromium
  security fixes. koffi updated to 2.16.4.
- Build tools: archiver 8 and a small checked unzip replace extract-zip; `npm audit` reports no known
  vulnerabilities.
- Accessibility (WCAG 2.2 AA, checked with axe in all six themes, light and dark):
  - Higher-contrast text for the widget's focus and lost figures, report colours, calendar days and
    welcome notes. The Sakura accent is slightly deeper.
  - The focus button's spoken name now matches what it shows; the dashboard has a main heading and landmark.
- Reports: the calendar and "This week" start on the first day of the week for your region (for example
  Sunday in the US and Saudi Arabia, Monday in Europe and the UAE).
- Copying a report summary or diagnostics works with Electron's new asynchronous clipboard.

## 1.0.1 (2026-12-07)

- "Launch at Windows startup": an entry left pointing at a missing Deep Focus.exe, or into another Windows
  user's profile (for example after that account was deleted), is removed at start.
- Build and release workflows: actions pinned to exact commits.

## 1.0.0 (2026-11-18)

First public release.

- Always-on-top widget: click to start and stop, drag to move, right-click menu, tray icon, keyboard shortcuts.
- Welcome setup on first run: working hours, daily goal, theme, reminders, Revit.
- Day bar with focus, overtime, meetings, interruptions, breaks, waits, away and untracked time.
- Automatic start and pause from app activity; idle and lock detection.
- Teams, Zoom, Webex and browser call detection.
- Tasks with running totals and session logs. Rename, link to a model, delete, finish or reopen.
- Undo for every delete and for finishing a task; remove a wrong session from a task's log.
- Stop reasons with sensible caps, so a forgotten reason never eats the afternoon.
- Reports for any day, week, month or date range, as PDF, CSV or a copied summary.
- Coach with pace to goal, best focus hours and tips.
- Reminders: 20-20-20 eye breaks, stretches, long-focus breaks and custom reminders.
- Revit (optional): wait detection, crash detection from journals, tasks linked to models, optional pyRevit extension.
- Daily backups, restore, and start fresh.
- Six themes, light and dark. Quick guide in the dashboard.
- Browser version with the dashboard, tasks and reports.
