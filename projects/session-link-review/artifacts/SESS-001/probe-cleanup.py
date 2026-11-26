"""No tracker imports: isolate dangling symlink cleanup on this Windows runtime."""
import os
from pathlib import Path
import shutil
import sys
import tempfile

print(sys.executable, sys.version, flush=True)
for target_first in (True, False):
    root = Path(tempfile.mkdtemp(prefix="sess001-probe-"))
    target = root / "outside.txt"
    folder = root / "artifacts"
    folder.mkdir()
    link = folder / "escape.txt"
    target.write_text("secret", encoding="utf-8")
    link.symlink_to(target)
    print("target_first", target_first, "before", list(folder.iterdir()), link.is_symlink(), os.lstat(link), flush=True)
    if target_first:
        target.unlink()
        print("after target unlink", list(folder.iterdir()), "lexists", os.path.lexists(link), "is_symlink", link.is_symlink(), flush=True)
    else:
        link.unlink()
        print("target preserved", target.read_text(), flush=True)
    try:
        shutil.rmtree(root)
        print("rmtree OK", flush=True)
    except OSError as error:
        print("rmtree FAILED", repr(error), "remaining", list(root.rglob("*")), flush=True)
        # This runtime cannot unlink the dangling link: restore our target first.
        target.write_text("restored", encoding="utf-8")
        link.unlink()
        shutil.rmtree(root)
        print("explicit link unlink then rmtree OK", flush=True)
