"""
Runs another script inside Blender and saves its output + any error to logs/<script>.log
(the Microsoft Store Blender launcher does not show console output).

Usage:
  blender-launcher.exe --background [file.blend] --python scripts/run.py -- scripts/02_dress_brahman.py
"""
import os
import sys
import traceback
import contextlib

target = sys.argv[sys.argv.index("--") + 1]
project = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
log_dir = os.path.join(project, "logs")
os.makedirs(log_dir, exist_ok=True)
extra = sys.argv[sys.argv.index("--") + 2:]
log_path = os.path.join(log_dir, "_".join([os.path.splitext(os.path.basename(target))[0]] + extra) + ".log")
target_path = os.path.join(project, target) if not os.path.isabs(target) else target

with open(log_path, "w", encoding="utf-8") as log, contextlib.redirect_stdout(log), contextlib.redirect_stderr(log):
    try:
        code = compile(open(target_path, encoding="utf-8").read(), target_path, "exec")
        exec(code, {"__name__": "__main__", "__file__": target_path})
        print("\n== DONE OK ==")
    except Exception:
        traceback.print_exc()
        print("\n== FAILED ==")
