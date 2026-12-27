#!/usr/bin/env python3
"""Copy the files that make_data.py needs out of your own game's OBB file.
Python standard library only. No network access. The OBB is only read.

  unpack_game.py main.4821.com.rovio.gold.obb       into server-archive/packed-in-game

The files belong to Rovio: keep them out of git and do not share them. The program
takes only the files it needs. The game holds others with secrets, and leaves them there.
"""
import argparse, importlib.util, os, re, struct, sys, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
_s = importlib.util.spec_from_file_location("abe_make_data", os.path.join(HERE, "make_data.py"))
M = importlib.util.module_from_spec(_s); _s.loader.exec_module(M)

MAX_ENTRY = 64 * 1024 * 1024


class UnpackError(Exception):
    pass


def text_assets(data, names):
    """Unity stores a TextAsset as: name length, name, zeros up to 4 bytes, size, content."""
    for name in names:
        text = name.encode()
        head = struct.pack("<I", len(text)) + text + bytes(-len(text) % 4)
        at = data.find(head)
        while at >= 0:
            start = at + len(head) + 4
            if start <= len(data):
                size, = struct.unpack_from("<I", data, start - 4)
                if 0 < size <= len(data) - start:
                    yield name, data[start:start + size]
            at = data.find(head, at + 1)


def unpack(obb, names):
    found = {}
    try:
        with zipfile.ZipFile(obb) as z:
            for info in z.infolist():
                if not re.fullmatch(r"assets/bin/Data/[0-9a-f]{32}", info.filename) or info.file_size > MAX_ENTRY:
                    continue
                for name, content in text_assets(z.read(info), names):
                    if found.setdefault(name, content) != content:
                        raise UnpackError("found two different files named %s" % name)
    except (OSError, zipfile.BadZipFile) as e:
        raise UnpackError("cannot read the OBB: %s" % e) from None
    missing = [n for n in names if n not in found]
    if missing:
        raise UnpackError("not in this OBB: %s. It must be main.4821.com.rovio.gold.obb of version 3.0.27463.4821" % ", ".join(missing))
    return found


def main(argv=None):
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("obb")
    a.add_argument("--out", default=os.path.join(M.ROOT, "server-archive", "packed-in-game"))
    a = a.parse_args(argv)
    try:
        files = {n + ".bytes": b for n, b in unpack(a.obb, [n[:-len(".bytes")] for n in M.PACKED]).items()}
        old = {n: os.path.join(a.out, n) for n in files if os.path.exists(os.path.join(a.out, n))}
        for name, path in old.items():
            if M.read(path) != files[name]:
                raise UnpackError("%s is there already with other contents. Move it away first" % path)
        os.makedirs(a.out, exist_ok=True)
        for name in files.keys() - old.keys():
            with open(os.path.join(a.out, name), "xb") as f:
                f.write(files[name])
    except (UnpackError, OSError) as e:
        print("unpack_game: %s" % e, file=sys.stderr); return 1
    print("%d new files, %d were there already: %s" % (len(files) - len(old), len(old), a.out))
    return 0


if __name__ == "__main__":
    sys.exit(main())
