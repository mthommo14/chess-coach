"""Vercel runs this between installing the packages and packing them (see pyproject.toml).

Stockfish needs Node, which is 120 MB here and comes with 85 MB of headers and npm that nothing uses. Over 225 MB
Vercel leaves packages out and fetches them again at every start, so this keeps only the program, compressed to 34 MB.
`stockfish.py` unpacks it the first time a position is checked, which takes half a second.
"""

import shutil
import subprocess
import sys
import sysconfig
from compression import zstd
from pathlib import Path

if sys.prefix == sys.base_prefix:
    raise SystemExit("This removes installed files, so it only runs inside a virtual environment.")

package = Path(sysconfig.get_path("purelib")) / "nodejs_wheel"
node = package / "bin" / "node"
if sys.platform == "linux":
    subprocess.run([node, "--version"], check=True)  # a site that cannot run Stockfish must not go out
else:  # `deploy.sh --dry-run` on another computer packs the program for Vercel's, and cannot start it
    with node.open("rb") as program:
        if program.read(4) != b"\x7fELF":
            raise SystemExit(f"{node} is no program for Linux.")
with (
    node.open("rb") as program,
    zstd.open(Path(__file__).with_name("stockfish") / "node.zst", "wb", level=10) as packed,
):
    shutil.copyfileobj(program, packed, 1 << 20)
# With its record, so that the next build, which may start from this one's packages, installs it again.
for part in (package, *package.parent.glob("nodejs_wheel_binaries-*.dist-info")):
    shutil.rmtree(part)
