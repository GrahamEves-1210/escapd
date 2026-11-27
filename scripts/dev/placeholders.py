#!/usr/bin/env python3
"""Write a small placeholder PNG for every image the app require()s that isn't on disk.

Some art (assets/gadgets/*.png, ...) is rendered by scripts/blender or other
tools and may be missing from a fresh checkout; Metro refuses to bundle a
require() of a file that doesn't exist. Run from anywhere:

    python3 scripts/dev/placeholders.py            # write the missing ones
    python3 scripts/dev/placeholders.py --dry-run  # only list them

Each placeholder is a 64x64 translucent grey square with a darker border
(plain zlib/struct: Pillow is not needed). Existing files are never touched.
Prints how many it wrote. Placeholders are local only: don't commit them.
"""
import os
import re
import struct
import sys
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC_DIRS = [os.path.join(ROOT, d) for d in ("src", "app")]
REQUIRE = re.compile(r"""require\(\s*['"]([^'"]+\.(?:png|jpe?g|webp))['"]\s*\)""")
CODE_EXT = (".ts", ".tsx", ".js", ".jsx")


def png(width=64, height=64):
    """RGBA PNG bytes: translucent grey with a 2px darker border."""
    rows = []
    for y in range(height):
        row = bytearray([0])  # filter: none
        for x in range(width):
            edge = x < 2 or y < 2 or x >= width - 2 or y >= height - 2
            row += bytes((70, 70, 78, 230) if edge else (150, 150, 160, 160))
        rows.append(bytes(row))

    def chunk(kind, data):
        body = kind + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr)
            + chunk(b"IDAT", zlib.compress(b"".join(rows), 9)) + chunk(b"IEND", b""))


def missing():
    found = set()
    for base in SRC_DIRS:
        for dirpath, dirnames, filenames in os.walk(base):
            dirnames[:] = [d for d in dirnames if d not in ("node_modules", "__tests__")]
            for name in filenames:
                if not name.endswith(CODE_EXT):
                    continue
                path = os.path.join(dirpath, name)
                with open(path, encoding="utf-8", errors="replace") as f:
                    text = f.read()
                for ref in REQUIRE.findall(text):
                    if not ref.startswith("."):
                        continue  # a package's asset, not ours
                    target = os.path.normpath(os.path.join(dirpath, ref))
                    if not os.path.exists(target):
                        found.add(target)
    return sorted(found)


def main():
    dry = "--dry-run" in sys.argv
    targets = missing()
    data = png()
    for target in targets:
        print(("missing " if dry else "wrote ") + os.path.relpath(target, ROOT))
        if not dry:
            os.makedirs(os.path.dirname(target), exist_ok=True)
            # PNG bytes whatever the extension: Metro only needs the file, and browsers sniff the type.
            with open(target, "wb") as f:
                f.write(data)
    verb = "missing" if dry else "wrote"
    print(f"{verb} {len(targets)} placeholder image(s)")


if __name__ == "__main__":
    main()
