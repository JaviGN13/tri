"""Keep a Windows PC from going to sleep by inactivity while a reading runs (the screen may still turn off).

Windows drops the request by itself when the process ends. Closing the lid or choosing "Sleep" still works, and no
power setting is changed. Other systems: nothing to do."""
from __future__ import annotations

import logging
import sys

log = logging.getLogger(__name__)

ES_SYSTEM_REQUIRED, ES_CONTINUOUS = 0x00000001, 0x80000000


def keep_awake() -> bool:
    """True when Windows accepted the request."""
    if sys.platform != "win32":
        return False
    import ctypes
    fn = ctypes.windll.kernel32.SetThreadExecutionState
    fn.argtypes, fn.restype = [ctypes.c_uint], ctypes.c_uint
    ok = fn(ES_CONTINUOUS | ES_SYSTEM_REQUIRED) != 0
    if not ok:
        log.warning("Windows no aceptó mantener el PC despierto durante la lectura")
    return ok
