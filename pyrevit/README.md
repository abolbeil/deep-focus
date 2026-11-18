# Deep Focus pyRevit extension (optional)

Deep Focus already notices Revit waits from outside Revit. This small extension makes the times exact by logging when Revit starts and finishes opening and syncing a model.

- It only appends one line per event to `%LOCALAPPDATA%\DeepFocus\revit-events.jsonl`.
- It never changes your model, and it adds one button (**Check Link**) that shows whether it's working.
- It's written for pyRevit's IronPython 2.7 engine and works with pyRevit 4.8 and newer.

## Install

The easy way: right-click the Deep Focus widget → **Revit** → **Install pyRevit link**, then reload pyRevit.

By hand: copy the `DeepFocus.extension` folder into your pyRevit extensions folder (for example `%APPDATA%\pyRevit\Extensions`), then reload pyRevit.

## Remove

Right-click the widget → **Revit** → **Remove pyRevit link**, or delete the `DeepFocus.extension` folder and reload pyRevit.
