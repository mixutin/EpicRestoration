#!/usr/bin/env python3
"""Decode and re-encode SerializedBalancingDataContainer and
SerializedEventBalancingDataContainer. Python standard library only.

  balancing.py decode  IN.bytes OUT.json     gzip or plain protobuf in, JSON out
  balancing.py encode  IN.json  OUT.bytes    [--plain] skips gzip
  balancing.py verify  IN.bytes [...]        prove the round trip
  balancing.py tables  IN.bytes              list tables and row counts
"""
import argparse, gzip, hashlib, importlib.util, json, os, sys

_s = importlib.util.spec_from_file_location(
    "abe_proto", os.path.join(os.path.dirname(os.path.abspath(__file__)), "abe_proto.py"))
P = importlib.util.module_from_spec(_s); _s.loader.exec_module(P)


def load(path):
    with open(path, "rb") as f:
        b = f.read()
    return gzip.decompress(b) if b[:2] == b"\x1f\x8b" else b


def decode(b):
    out = {"Version": None, "AllBalancingData": {}}
    for t, w, v in P.wire(b):
        if t == 1:
            e = P.wire(v)
            if [x[:2] for x in e] != [(1, 2), (2, 2)]:
                raise P.DecodeError("container entry")
            name = e[0][2].decode()
            if name in out["AllBalancingData"]:
                raise P.DecodeError("duplicate table " + name)
            rows = P.wire(e[1][2])
            if any(r[:2] != (1, 2) for r in rows):
                raise P.DecodeError("table is not a list of messages: " + name)
            out["AllBalancingData"][name] = [
                P.decode(name, r[2]) if name in P.TYPES else {"$raw": P.base64.b64encode(r[2]).decode()} for r in rows]
        elif t == 2:
            out["Version"] = v.decode()
        else:
            raise P.DecodeError("container tag %d" % t)
    return out


def encode(o):
    out = b""
    for name, rows in o["AllBalancingData"].items():
        body = b"".join(P.put(1, 2, P.encode(name, r) if "$raw" not in r else P.base64.b64decode(r["$raw"])) for r in rows)
        out += P.put(1, 2, P.put(1, 2, name.encode()) + P.put(2, 2, body))
    if o.get("Version") is not None:
        out += P.put(2, 2, o["Version"].encode())
    return out


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("cmd", choices=["decode", "encode", "verify", "tables"])
    a.add_argument("files", nargs="+"); a.add_argument("--plain", action="store_true")
    a = a.parse_args()
    if a.cmd in ("decode", "encode") and len(a.files) != 2:
        sys.exit("need IN and OUT")
    if a.cmd == "decode":
        json.dump(decode(load(a.files[0])), open(a.files[1], "w", encoding="utf-8", newline="\n"), ensure_ascii=False, indent=1)
    elif a.cmd == "encode":
        b = encode(json.load(open(a.files[0], encoding="utf-8")))
        open(a.files[1], "wb").write(b if a.plain else gzip.compress(b, 9, mtime=0))
    elif a.cmd == "tables":
        for n, r in decode(load(a.files[0]))["AllBalancingData"].items():
            print("%6d  %s" % (len(r), n))
    else:
        bad = 0
        for f in a.files:
            b = load(f); text = json.dumps(decode(b), ensure_ascii=False); o = json.loads(text)
            ok = encode(o) == b; bad += not ok
            print("%s %s: %d bytes, md5 %s, %d tables, %d rows, raw fallbacks %d, unknown fields %d" % (
                "EXACT" if ok else "DIFFERENT", os.path.basename(f), len(b), hashlib.md5(b).hexdigest(),
                len(o["AllBalancingData"]), sum(map(len, o["AllBalancingData"].values())),
                P.count(o, "$raw"), P.count(o, "$unknown")))
        sys.exit(bool(bad))


if __name__ == "__main__":
    main()
