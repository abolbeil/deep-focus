# -*- coding: utf-8 -*-
"""Deep Focus: Revit finished opening a model."""
# Runs inside Revit on every doc-opened event. Must be fast and must never raise.
try:
    from pyrevit import EXEC_PARAMS
    import deepfocus_log as dfl
    args = EXEC_PARAMS.event_args
    dfl.write('open', 'end', doc=getattr(args, 'Document', None), status=dfl.status_of(args))
except Exception:
    pass
