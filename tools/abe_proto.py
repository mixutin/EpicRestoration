"""Schema-driven protobuf-net codec for the Angry Birds Epic 3.0.1 data files.

Python standard library only. The field names and tags are in abe_schema.json,
which was generated from the [ProtoMember] attributes in the game's metadata.

JSON conventions
  * a field that is absent on the wire is absent in the JSON; a field that is
    present with its default value (0, "", false) stays present
  * enums are written as names, unknown numbers as integers
  * Dictionary<K,V> becomes an object; a missing key or value on the wire is
    written with a "$pairs" list so that nothing is lost
  * DateTime (protobuf-net bcl.DateTime) becomes an ISO string
  * unknown fields go to "$unknown": [[tag, wiretype, value], ...]
  * a message that would not re-encode to the same bytes becomes {"$raw": base64}
"""
import base64, datetime, json, math, os, re, struct

HERE = os.path.dirname(os.path.abspath(__file__))
SCHEMA = json.load(open(os.path.join(HERE, "abe_schema.json"), encoding="utf-8"))
TYPES, ENUMS = SCHEMA["types"], SCHEMA["enums"]
ENUM_REV = {}
for _e, _v in ENUMS.items():
    _r = ENUM_REV[_e] = {}
    for _num, _name in _v.items():
        _r.setdefault(_name, int(_num))
EPOCH = datetime.datetime(1970, 1, 1)
SCALE_US = {0: 86400000000, 1: 3600000000, 2: 60000000, 3: 1000000, 4: 1000}


class DecodeError(ValueError):
    pass


def rv(b, i):
    r = s = 0
    while True:
        if i >= len(b) or s > 63:
            raise DecodeError("bad varint")
        c = b[i]; i += 1
        r |= (c & 127) << s; s += 7
        if c < 128:
            return r, i


def wv(n):
    n &= 0xFFFFFFFFFFFFFFFF
    o = bytearray()
    while n > 127:
        o.append(n & 127 | 128); n >>= 7
    o.append(n)
    return bytes(o)


def wire(b):
    """Split a message into (tag, wiretype, value) without a schema."""
    i, o = 0, []
    while i < len(b):
        k, i = rv(b, i)
        f, w = k >> 3, k & 7
        if f == 0:
            raise DecodeError("tag 0")
        if w == 0:
            v, i = rv(b, i)
        else:
            if w == 2:
                n, i = rv(b, i)
            elif w in (1, 5):
                n = 8 if w == 1 else 4
            else:
                raise DecodeError("wiretype %d" % w)
            v = bytes(b[i:i + n]); i += n
            if len(v) != n:
                raise DecodeError("truncated")
        o.append((f, w, v))
    return o


def put(tag, w, v):
    k = wv(tag << 3 | w)
    if w == 0:
        return k + wv(v)
    return k + (wv(len(v)) if w == 2 else b"") + v


def split_generic(t):
    m = re.match(r"(\w+)<(.*)>$", t)
    if not m:
        return None, []
    depth, parts, cur = 0, [], ""
    for c in m[2]:
        if c == "," and depth == 0:
            parts.append(cur); cur = ""; continue
        depth += (c == "<") - (c == ">")
        cur += c
    return m[1], parts + [cur]


def f32(v):
    d = struct.unpack("<f", v)[0]
    if math.isnan(d) or math.isinf(d):
        return "0x" + v.hex()
    for p in range(1, 18):
        s = float("%.*g" % (p, d))
        try:
            if struct.pack("<f", s) == v:
                return s
        except OverflowError:
            pass
    return d


def signed(v, bits):
    v &= (1 << 64) - 1
    if v >> 63:
        v -= 1 << 64
    return v


def dt_dec(b):
    f = {t: v for t, _, v in wire(b)}
    z = f.get(1, 0); n = (z >> 1) ^ -(z & 1); sc = f.get(2, 0)
    if sc == 15:
        s = "min" if n == -1 else "max"
    elif sc == 5:
        s = (EPOCH + datetime.timedelta(microseconds=n // 10)).isoformat(timespec="microseconds") + str(n % 10)
    else:
        s = (EPOCH + datetime.timedelta(microseconds=n * SCALE_US[sc])).isoformat()
    if dt_enc(s) != b:
        raise DecodeError("non-canonical DateTime")
    return s


def dt_enc(s):
    if s in ("min", "max"):
        n, sc = (-1 if s == "min" else 1), 15
    else:
        extra = 0
        m = re.match(r"(.*\.\d{6})(\d)$", s)
        if m:
            s, extra = m[1], int(m[2])
        us = (datetime.datetime.fromisoformat(s) - EPOCH) // datetime.timedelta(microseconds=1)
        n, sc = us * 10 + extra, 5
        if n == 0:
            sc = 0
        else:
            for k in range(5):
                if n % (SCALE_US[k] * 10) == 0:
                    n, sc = n // (SCALE_US[k] * 10), k
                    break
    o = b""
    if n:
        o += put(1, 0, (n << 1) ^ (n >> 63))
    if sc:
        o += put(2, 0, sc)
    return o


WIRE = {"string": 2, "byte[]": 2, "DateTime": 2, "float": 5, "double": 1}


def wt(t):
    if t in WIRE:
        return WIRE[t]
    return 2 if t in TYPES or t.startswith("KeyValuePair<") else 0


def dec1(t, w, v):
    if w != wt(t):
        raise DecodeError("wiretype %d for %s" % (w, t))
    if t == "string":
        return v.decode("utf-8")
    if t == "byte[]":
        return base64.b64encode(v).decode()
    if t == "bool":
        if v > 1:
            raise DecodeError("bool")
        return bool(v)
    if t in ("uint", "ulong"):
        return v
    if t in ("int", "long"):
        return signed(v, 64)
    if t == "float":
        return f32(v)
    if t == "double":
        return struct.unpack("<d", v)[0]
    if t == "DateTime":
        return dt_dec(v)
    if t.startswith("enum:"):
        n = signed(v, 64); s = ENUMS[t[5:]].get(str(n))
        return s if s is not None and ENUM_REV[t[5:]][s] == n else n
    if t.startswith("KeyValuePair<"):
        _, (a, b) = split_generic(t)
        return list(pair_dec(a, b, v))
    return decode(t, v)


def enc1(t, v):
    if t == "string":
        return v.encode("utf-8")
    if t == "byte[]":
        return base64.b64decode(v)
    if t == "bool":
        return int(bool(v))
    if t in ("int", "uint", "long", "ulong"):
        return int(v)
    if t == "float":
        return bytes.fromhex(v[2:]) if isinstance(v, str) else struct.pack("<f", v)
    if t == "double":
        return struct.pack("<d", v)
    if t == "DateTime":
        return dt_enc(v)
    if t.startswith("enum:"):
        return ENUM_REV[t[5:]][v] if isinstance(v, str) else int(v)
    if t.startswith("KeyValuePair<"):
        _, (a, b) = split_generic(t)
        return pair_enc(a, b, v[0], v[1])
    return encode(t, v)


def pair_dec(kt, vt, b):
    k, vals, el = None, [], split_generic(vt)
    et = el[1][0] if el[0] == "List" else vt
    for t, w, v in wire(b):
        if t == 1:
            k = dec1(kt, w, v)
        elif t == 2:
            vals.append(dec1(et, w, v))
        else:
            raise DecodeError("map entry tag %d" % t)
    if el[0] == "List":
        return k, vals
    if len(vals) > 1:
        raise DecodeError("map entry repeated")
    return k, (vals[0] if vals else None)


def pair_enc(kt, vt, k, v):
    o = b"" if k is None else put(1, wt(kt), enc1(kt, k))
    g, a = split_generic(vt)
    if g == "List":
        for x in v or []:
            o += put(2, wt(a[0]), enc1(a[0], x))
    elif v is not None:
        o += put(2, wt(vt), enc1(vt, v))
    return o


def jkey(k):
    return k if isinstance(k, str) else str(k)


def unkey(t, k):
    if t in ("int", "uint", "long", "ulong") or t.startswith("enum:") and re.match(r"-?\d+$", k):
        return int(k)
    return k


def field_dec(t, items):
    g, a = split_generic(t)
    if g == "List":
        o, et = [], a[0]
        for w, v in items:
            o.append(dec1(et, w, v))
        return o
    if g == "Dictionary":
        ps = []
        for w, v in items:
            if w != 2:
                raise DecodeError("map wiretype")
            ps.append(pair_dec(a[0], a[1], v))
        if any(k is None for k, _ in ps) or len({jkey(k) for k, _ in ps}) != len(ps):
            return {"$pairs": [list(p) for p in ps]}
        return {jkey(k): v for k, v in ps}
    if len(items) != 1:
        raise DecodeError("singular field repeated")
    return dec1(t, *items[0])


def field_enc(tag, t, v):
    g, a = split_generic(t)
    if g == "List":
        return b"".join(put(tag, wt(a[0]), enc1(a[0], x)) for x in v)
    if g == "Dictionary":
        ps = v["$pairs"] if "$pairs" in v else [(unkey(a[0], k), x) for k, x in v.items()]
        return b"".join(put(tag, 2, pair_enc(a[0], a[1], k, x)) for k, x in ps)
    return put(tag, wt(t), enc1(t, v))


def _decode(tn, b):
    T = TYPES[tn]
    while "base" in T:              # derived types are always read from their root
        tn = T["base"]; T = TYPES[tn]
    return _dec_level(tn, b)


def _dec_level(tn, b):
    T, o, by, unk = TYPES[tn], {}, {}, []
    for t, w, v in wire(b):
        by.setdefault(t, []).append((w, v))
    subs = T.get("sub", {})
    for t, items in by.items():
        ts = str(t)
        if ts in subs:
            if len(items) != 1 or items[0][0] != 2:
                raise DecodeError("subtype")
            s = subs[ts]; inner = _dec_level(s, items[0][1])
            o["$type"] = inner.pop("$type", s.split(".")[-1])
            for k, v in inner.items():
                if k in o:
                    raise DecodeError("name clash")
                o[k] = v
        elif ts in T["f"]:
            name, ft = T["f"][ts]
            o[name] = field_dec(ft, items)
        else:
            unk += [[t, w, v if w == 0 else base64.b64encode(v).decode()] for w, v in items]
    if unk:
        o["$unknown"] = unk
    return o


def _enc_level(tn, o, chain):
    T, out = TYPES[tn], b""
    if chain:                       # protobuf-net writes the subtype before base fields
        s = chain[0]
        out += put(TYPES[s]["baseTag"], 2, _enc_level(s, o, chain[1:]))
    for ts, (name, ft) in T["f"].items():
        if name in o and o[name] is not None:
            out += field_enc(int(ts), ft, o[name])
    return out


def _known(tn, chain):
    return {n for t in [tn] + chain for n, _ in TYPES[t]["f"].values()} | {"$type", "$unknown"}


def encode(tn, o):
    if "$raw" in o:
        return base64.b64decode(o["$raw"])
    while "base" in TYPES[tn]:
        tn = TYPES[tn]["base"]
    chain, want = [], o.get("$type")
    if want:
        s = next(t for t in TYPES if t.endswith("." + want) and "base" in TYPES[t])
        while s != tn:
            chain.insert(0, s); s = TYPES[s]["base"]
    extra = set(o) - _known(tn, chain)
    if extra:
        raise KeyError("unknown field(s) for %s: %s" % (tn, ", ".join(sorted(extra))))
    out = _enc_level(tn, o, chain)
    for t, w, v in o.get("$unknown", []):
        out += put(t, w, v if w == 0 else base64.b64decode(v))
    return out


def decode(tn, b):
    """bytes -> dict of real field names; guaranteed to re-encode to the same bytes."""
    try:
        o = _decode(tn, b)
        if encode(tn, o) == b:
            return o
    except (DecodeError, UnicodeDecodeError, OverflowError, KeyError):
        pass
    return {"$raw": base64.b64encode(b).decode()}


def count(o, key):
    if isinstance(o, dict):
        return (key in o) + sum(count(v, key) for v in o.values())
    if isinstance(o, list):
        return sum(count(v, key) for v in o)
    return 0
