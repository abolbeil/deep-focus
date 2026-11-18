# -*- coding: utf-8 -*-
"""Deep Focus: Revit started opening a model."""
# Runs inside Revit on every doc-opening event. Must be fast and must never raise.
try:
    from pyrevit import EXEC_PARAMS
    import deepfocus_log as dfl
    args = EXEC_PARAMS.event_args
    dfl.write('open', 'start', path=getattr(args, 'PathName', None))
except Exception:
    pass
