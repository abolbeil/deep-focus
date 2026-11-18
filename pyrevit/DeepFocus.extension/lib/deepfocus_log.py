# -*- coding: utf-8 -*-
"""Deep Focus link for Revit.

Writes one line per Revit event (start / end of opening, syncing, saving,
exporting...) to %LOCALAPPDATA%\\DeepFocus\\revit-events.jsonl.
The Deep Focus desktop app reads that file and shows the time as
"Waiting on Revit". Only timestamps, the event type and the model name
are written. Nothing leaves this PC.

IronPython 2.7: no f-strings, no u'' literals, every CLR read in try/except.
This module must never raise into Revit: all public functions swallow errors.
"""
import os
import time
import json

_LOG_DIR = None
_MAX_BYTES = 2 * 1024 * 1024


def _log_path():
    global _LOG_DIR
    if _LOG_DIR is None:
        base = os.environ.get('LOCALAPPDATA') or os.path.expanduser('~')
        _LOG_DIR = os.path.join(base, 'DeepFocus')
    if not os.path.isdir(_LOG_DIR):
        os.makedirs(_LOG_DIR)
    return os.path.join(_LOG_DIR, 'revit-events.jsonl')


def _pid():
    try:
        import System
        return System.Diagnostics.Process.GetCurrentProcess().Id
    except Exception:
        return 0


def _strip_ext(name):
    try:
        base = os.path.basename(name)
        if base.lower().endswith('.rvt') or base.lower().endswith('.rfa'):
            base = base[:-4]
        return base
    except Exception:
        return ''


def model_name(doc=None, path=None):
    """Central model name when workshared, otherwise the file name."""
    if doc is not None:
        try:
            if doc.IsWorkshared:
                from Autodesk.Revit.DB import ModelPathUtils
                mp = doc.GetWorksharingCentralModelPath()
                vis = ModelPathUtils.ConvertModelPathToUserVisiblePath(mp)
                if vis:
                    return _strip_ext(vis)
        except Exception:
            pass
        try:
            if doc.PathName:
                return _strip_ext(doc.PathName)
        except Exception:
            pass
        try:
            return _strip_ext(doc.Title)
        except Exception:
            pass
    if path:
        return _strip_ext(path)
    return ''


def write(event, phase, doc=None, path=None, status=None):
    """event: open|sync|save|export|reload|close   phase: start|end"""
    try:
        name = ''
        try:
            name = model_name(doc, path)
        except Exception:
            name = ''
        rec = {
            'v': 1,
            'ev': str(event),
            'ph': str(phase),
            't': int(time.time() * 1000),
            'doc': name[:80],
            'pid': _pid(),
        }
        if status is not None:
            rec['ok'] = str(status)
        p = _log_path()
        try:
            if os.path.exists(p) and os.path.getsize(p) > _MAX_BYTES:
                old = p + '.old'
                if os.path.exists(old):
                    os.remove(old)
                os.rename(p, old)
        except Exception:
            pass
        f = open(p, 'a')
        try:
            f.write(json.dumps(rec) + '\n')
        finally:
            f.close()
    except Exception:
        pass


def status_of(args):
    """Succeeded / Failed / Cancelled from Revit post-event args."""
    try:
        return str(args.Status)
    except Exception:
        return None
