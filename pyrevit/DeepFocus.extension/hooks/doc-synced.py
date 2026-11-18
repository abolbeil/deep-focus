# -*- coding: utf-8 -*-
"""Deep Focus: Revit finished syncing with central."""
# Runs inside Revit on every doc-synced event. Must be fast and must never raise.
try:
    from pyrevit import EXEC_PARAMS
    import deepfocus_log as dfl
    args = EXEC_PARAMS.event_args
    dfl.write('sync', 'end', doc=getattr(args, 'Document', None), status=dfl.status_of(args))
except Exception:
    pass
