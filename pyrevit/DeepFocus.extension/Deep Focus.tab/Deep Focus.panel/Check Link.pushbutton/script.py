# -*- coding: utf-8 -*-
__title__ = 'Check\nLink'
__author__ = 'Deep Focus'
__version__ = '1.0.0'
__doc__ = 'Checks that Revit can talk to the Deep Focus widget and shows the latest recorded Revit opens and syncs.'

import os
import json
import time
from pyrevit import forms
import deepfocus_log as dfl

LABELS = {'open': 'Opening', 'sync': 'Syncing', 'save': 'Saving', 'export': 'Exporting'}


def _fmt(ms):
    s = int(ms / 1000)
    if s < 60:
        return '%ds' % s
    return '%dm %02ds' % (s // 60, s % 60)


def _recent_waits(path, limit):
    pending = {}
    done = []
    try:
        f = open(path, 'r')
        try:
            lines = f.readlines()[-400:]
        finally:
            f.close()
    except Exception:
        return done
    for line in lines:
        try:
            r = json.loads(line)
        except Exception:
            continue
        key = '%s|%s' % (r.get('ev'), r.get('pid'))
        if r.get('ph') == 'start':
            pending[key] = r
        elif r.get('ph') == 'end' and key in pending:
            s = pending.pop(key)
            done.append((r.get('ev'), r.get('doc') or s.get('doc') or '?', r.get('t', 0) - s.get('t', 0), r.get('t', 0)))
    done = done[-limit:]
    done.reverse()
    return done


dfl.write('ping', 'end')
path = dfl._log_path()
ok = os.path.exists(path)
lines = []
lines.append('Link file: ' + path)
lines.append('Status: ' + ('working - Deep Focus will show Revit waits in amber.' if ok else 'could not write the file.'))
waits = _recent_waits(path, 8)
if waits:
    lines.append('')
    lines.append('Latest Revit waits:')
    for ev, doc_name, dur, t in waits:
        when = time.strftime('%d %b %H:%M', time.localtime(t / 1000.0))
        lines.append('  %s  %-9s %-8s %s' % (when, LABELS.get(ev, ev), _fmt(dur), doc_name))
else:
    lines.append('')
    lines.append('No waits recorded yet. Open, save or sync a model and check again.')

forms.alert('\n'.join(lines), title='Deep Focus link')
