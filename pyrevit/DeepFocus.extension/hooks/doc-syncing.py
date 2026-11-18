# -*- coding: utf-8 -*-
"""Deep Focus: Revit started syncing with central."""
# Runs inside Revit on every doc-syncing event. Must be fast and must never raise.
try:
    from pyrevit import EXEC_PARAMS
    import deepfocus_log as dfl
    args = EXEC_PARAMS.event_args
    dfl.write('sync', 'start', doc=getattr(args, 'Document', None))
except Exception:
    pass
