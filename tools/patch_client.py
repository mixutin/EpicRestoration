#!/usr/bin/env python3
"""Patch your own copy of Angry Birds Epic 3.0.27463.4821 into a separate app.

  python tools/patch_client.py --rename-only
  python tools/patch_client.py --server http://127.0.0.1:8787 --label "Epic Revive"
  python tools/patch_client.py --server https://epic.example.org
  python tools/patch_client.py --align signed.apk

The new app is called org.epicrevive and installs next to the original. The input APK is
only read. The output is unsigned: this tool never creates a key or signs anything, it
prints the commands for that. Do not share the output, because it contains Rovio's files.
"""
import argparse
import hashlib
import io
import ipaddress
import json
import os
import re
import struct
import subprocess
import sys
import zipfile
import zlib
from collections import namedtuple
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent.parent
APK_SHA256 = "314c9f10bf8afc18ff1a384aa5598be3986103f3e0c5a7f5f5fcd21580b74586"
APK_SIZE = 66222929
OLD_PACKAGE = "com.rovio.gold"
NEW_PACKAGE = "org.epicrevive"  # same length as the old name, so both files keep their layout

MANIFEST = "AndroidManifest.xml"
RESOURCES = "resources.arsc"
METADATA = "assets/bin/Data/Managed/Metadata/global-metadata.dat"
CACERT = "assets/data/certificates/cacert.pem"
OLD_SIGNATURE = {"META-INF/MANIFEST.MF", "META-INF/CERT.SF", "META-INF/CERT.RSA"}

EPIC_OLD = "https://{environment}.abh.chimeraws.com/api/{api_version}/"
TIME_OLD = "https://cloud.rovio.com/identity/2.0/time"
EPIC_PATH = "/api/{api_version}/"
TIME_PATH = "/t"
EPIC_ENTRY, TIME_ENTRY = 0x13698, 0xFC40

# The staging and development hosts follow the production host and have no callers, so a
# long address may run over them.
SDK_OLD = b"https://cloud.rovio.com\0https://mist.rovio.com\0https://smoke.rovio.com\0"
SDK_HOSTS = {"lib/x86/libRCSSDK.so": 0x10E9D26, "lib/armeabi-v7a/libRCSSDK.so": 0xD23C76}

MAX_URL = min(len(EPIC_OLD) - len(EPIC_PATH), len(TIME_OLD) - len(TIME_PATH), len(SDK_OLD) - 1)
OLD_HOSTS = ("cloud.rovio.com", "mist.rovio.com", "smoke.rovio.com", "chimeraws.com")

EXTRA_ROOTS = (
    "GTS Root R1", "GTS Root R3", "GTS Root R4", "ISRG Root X2",
    "SSL.com TLS RSA Root CA 2022", "SSL.com TLS ECC Root CA 2022",
)

ATTR_DEBUGGABLE, ATTR_HARDWARE, ATTR_IS_GAME = 0x0101000F, 0x010102D3, 0x010103F4
LABEL_OLD = "Epic"


class PatchError(Exception):
    pass


def need(ok, message):
    if not ok:
        raise PatchError(message)


def replace_at(data, offset, old, new):
    need(len(old) == len(new), "internal error: replacement has another length")
    need(data[offset:offset + len(old)] == old, f"unexpected old value at 0x{offset:x}")
    data[offset:offset + len(old)] = new


# --- server address -------------------------------------------------------------------

def server_url(text):
    """Return a checked base address without a trailing slash. It may end in an invite code."""
    text = text.strip().rstrip("/")
    match = re.fullmatch(r"((https?)://([a-z0-9.-]+)(?::(\d{1,5}))?)(/i/[\w-]{8,32})?", text, re.IGNORECASE | re.ASCII)
    need(match, "the server must look like https://host or http://127.0.0.1:8787. The only path it can have is an "
                "invite code of 8 to 32 letters, digits, - and _: https://host/i/CODE")
    # Capital letters matter in the code, so only the part before it is changed.
    base, port, invite = match[1].lower(), match[4], match[5] or ""
    need(not invite or invite.startswith("/i/"), "the invite path must start with a small i: /i/CODE")
    url = base + invite
    host = urlsplit(base).hostname
    labels = host.split(".")
    need(all(re.fullmatch(r"[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?", part) for part in labels),
         f"not a valid host name: {host}")
    if port:
        need(0 < int(port) < 65536, "the port must be between 1 and 65535")
    try:
        address = ipaddress.IPv4Address(host)
    except ValueError:
        need(not labels[-1].isdigit(), f"not a valid IP address: {host}")
        address = None
    need(address is None or not address.is_unspecified, "0.0.0.0 is not an address the game can reach")
    if url.startswith("http://"):
        local = host == "localhost" or (address and address.is_private)
        need(local, "plain http is only allowed for this PC or your own network; use https")
    need(len(url) <= MAX_URL,
         f"the address has {len(url)} characters, but at most {MAX_URL} fit in the game "
         f"(for host, port and invite code together: {MAX_URL - 8} with https, {MAX_URL - 7} with http)")
    return url


# --- single files ---------------------------------------------------------------------

def rename_manifest(data):
    data = bytearray(data)
    old, new = OLD_PACKAGE.encode("utf-16-le"), NEW_PACKAGE.encode("utf-16-le")
    need(data.count(old) == 2, "the manifest does not hold the package name exactly twice")
    replace_at(data, 0x652, old + b"\0\0", new + b"\0\0")
    tail = ".permission.C2D_MESSAGE\0".encode("utf-16-le")
    replace_at(data, 0x8D8, old + tail, new + tail)
    return bytes(data)


def make_debuggable(data):
    """Turn the unused isGame="true" of <application> into debuggable="true"."""
    data = bytearray(data)
    offset = 8 + struct.unpack_from("<I", data, 12)[0]
    kind, header, size = struct.unpack_from("<HHI", data, offset)
    need(kind == 0x0180, "the manifest has no resource map after its strings")
    ids = list(struct.unpack_from(f"<{(size - header) // 4}I", data, offset + header))
    need(ids.count(ATTR_IS_GAME) == 1 and ATTR_DEBUGGABLE not in ids, "unexpected manifest attributes")
    name = ids.index(ATTR_IS_GAME)
    id_offset = offset + header + 4 * name

    found = []
    offset += size
    while offset < len(data):
        kind, _, size = struct.unpack_from("<HHI", data, offset)
        need(size >= 8, "damaged manifest")
        if kind == 0x0102:
            start, step, count = struct.unpack_from("<HHH", data, offset + 24)
            base = offset + 16 + start
            names = [struct.unpack_from("<I", data, base + i * step + 4)[0] for i in range(count)]
            if name in names:
                found.append((base, step, names))
        offset += size
    need(len(found) == 1, "isGame is not used exactly once")
    base, step, names = found[0]
    source = names.index(name)
    target = [ids[n] if n < len(ids) else 0 for n in names].index(ATTR_HARDWARE)
    need(target < source, "unexpected attribute order")
    rows = [bytes(data[base + i * step:base + (i + 1) * step]) for i in range(len(names))]
    need(struct.unpack_from("<HBBI", rows[source], 12) == (8, 0, 0x12, 0xFFFFFFFF), "isGame is not true")
    # Android reads attributes in one pass, so they must stay sorted by resource ID.
    rows.insert(target, rows.pop(source))
    data[base:base + step * len(rows)] = b"".join(rows)
    struct.pack_into("<I", data, id_offset, ATTR_DEBUGGABLE)
    return bytes(data)


def rename_resources(data):
    data = bytearray(data)
    old, new = OLD_PACKAGE.encode("utf-16-le"), NEW_PACKAGE.encode("utf-16-le")
    need(data.count(old) == 1, "resources.arsc does not hold the package name exactly once")
    replace_at(data, 0x41444, old.ljust(256, b"\0"), new.ljust(256, b"\0"))
    return bytes(data)


def check_label(text):
    need(0 < len(text) <= 30 and text == text.strip() and text.isprintable(),
         "the label must be 1 to 30 printable characters")
    try:
        text.encode("utf-8")
    except UnicodeEncodeError:
        raise PatchError("the label is not valid text") from None
    return text


def set_label(data, text, index=820, value_at=0x5DCDC):
    """Point string `index` at new text added to the end of the global string pool."""
    data = bytearray(data)
    kind, header, total, _ = struct.unpack_from("<HHII", data, 0)
    need((kind, header, total) == (2, 12, len(data)), "resources.arsc has an unexpected header")
    pool = 12
    kind, header, size, count, styles, flags, strings, _ = struct.unpack_from("<HHIIIIII", data, pool)
    need(kind == 1 and styles == 0 and flags == 0x100 and index < count, "unexpected string pool")
    slot = pool + header + 4 * index
    at = pool + strings + struct.unpack_from("<I", data, slot)[0]
    old = LABEL_OLD.encode()
    need(data[at:at + len(old) + 3] == bytes([len(LABEL_OLD), len(old)]) + old + b"\0",
         "the old app title is not where it should be")
    # Any other use of this string would change its text too.
    value = struct.pack("<HBBI", 8, 0, 3, index)
    need(data.count(value, pool + size) == 1 and data[value_at - 4:value_at + 4] == value,
         "the app title is shared with another resource")

    raw = text.encode("utf-8")
    units = len(text.encode("utf-16-le")) // 2
    need(len(raw) < 128, "the label is too long")
    added = bytes([units, len(raw)]) + raw + b"\0"
    added += bytes(-len(added) % 4)
    struct.pack_into("<I", data, slot, size - strings)
    struct.pack_into("<I", data, pool + 4, size + len(added))
    struct.pack_into("<I", data, 4, total + len(added))
    data[pool + size:pool + size] = added
    return bytes(data)


def replace_literal(data, entry, old, new):
    """Replace one IL2CPP string literal without moving any other."""
    data = bytearray(data)
    magic, version, _, _, text_start, _ = struct.unpack_from("<6I", data, 0)
    need((magic, version) == (0xFAB11BAF, 23), "unexpected global-metadata.dat version")
    old, new = old.encode(), new.encode()
    need(len(new) <= len(old), "the new address does not fit in global-metadata.dat")
    length, offset = struct.unpack_from("<II", data, entry)
    need(length == len(old), f"unexpected literal length at 0x{entry:x}")
    replace_at(data, text_start + offset, old, new.ljust(len(old), b"\0"))
    struct.pack_into("<I", data, entry, len(new))
    return bytes(data)


def replace_sdk_host(data, offset, url):
    data = bytearray(data)
    need(data.count(SDK_OLD) == 1, "the SDK host strings are not present exactly once")
    replace_at(data, offset, SDK_OLD, url.encode().ljust(len(SDK_OLD), b"\0"))
    return bytes(data)


def node_roots():
    """Current public root certificates that Node ships with, as {common name: PEM}."""
    script = (
        "const {X509Certificate:X}=require('node:crypto'),o={};"
        "for(const p of require('node:tls').rootCertificates){const c=new X(p),"
        "n=/^CN=(.*)$/m.exec(c.subject);"
        "if(n&&c.ca&&c.checkIssued(c)&&Date.parse(c.validTo)>Date.now())o[n[1]]=p}"
        "process.stdout.write(JSON.stringify(o))"
    )
    try:
        result = subprocess.run(["node", "-e", script], capture_output=True, text=True, timeout=30, check=True)
    except (OSError, subprocess.SubprocessError) as error:
        raise PatchError(f"could not read root certificates from Node: {error}") from error
    return json.loads(result.stdout)


def pem_bodies(data):
    blocks = re.findall(rb"-----BEGIN CERTIFICATE-----(.*?)-----END CERTIFICATE-----", data, re.DOTALL)
    return {b"".join(block.split()) for block in blocks}


def append_roots(data, roots):
    known = pem_bodies(data)
    out = data if data.endswith(b"\n") else data + b"\n"
    for name in EXTRA_ROOTS:
        need(name in roots, f"this Node version has no root certificate called {name}")
        pem = roots[name].replace("\r\n", "\n").strip().encode()
        if not pem_bodies(pem) <= known:
            out += f"\n{name}\n{'=' * len(name)}\n".encode() + pem + b"\n"
    return out


# --- zip ------------------------------------------------------------------------------

Entry = namedtuple("Entry", "info raw")


def read_entries(apk):
    """Read every entry with its bytes exactly as stored in the file."""
    entries = []
    with zipfile.ZipFile(io.BytesIO(apk)) as archive:
        for info in archive.infolist():
            at = info.header_offset
            need(apk[at:at + 4] == b"PK\3\4" and not info.flag_bits & 1, f"damaged or encrypted entry: {info.filename}")
            need(info.compress_type in (0, 8), f"unknown compression: {info.filename}")
            name, extra = struct.unpack_from("<HH", apk, at + 26)
            start = at + 30 + name + extra
            raw = apk[start:start + info.compress_size]
            need(len(raw) == info.compress_size, f"cut off entry: {info.filename}")
            entries.append(Entry(info, raw))
    names = [entry.info.filename for entry in entries]
    need(len(set(names)) == len(names), "the APK has two entries with the same name")
    return entries


def pack(info, data):
    if info.compress_type == 0:
        return data
    deflate = zlib.compressobj(9, zlib.DEFLATED, -15)
    return deflate.compress(data) + deflate.flush()


def write_apk(entries, edits=None, drop=()):
    """Build a zip. Untouched entries keep their exact bytes; stored ones start on 4 bytes."""
    edits = dict(edits or {})
    out, central, count = bytearray(), bytearray(), 0
    for info, raw in entries:
        if info.filename in drop:
            continue
        crc, size = info.CRC, info.file_size
        if info.filename in edits:
            data = edits.pop(info.filename)
            raw, crc, size = pack(info, data), zlib.crc32(data), len(data)
        name = info.filename.encode("utf-8" if info.flag_bits & 0x800 else "cp437")
        year, month, day, hour, minute, second = info.date_time
        time = hour << 11 | minute << 5 | second // 2
        date = (year - 1980) << 9 | month << 5 | day
        # Sizes are known here, so the data descriptor (bit 3) is not needed.
        common = struct.pack("<HHHHHIIIH", info.extract_version, info.flag_bits & ~8, info.compress_type,
                             time, date, crc, len(raw), size, len(name))
        offset = len(out)
        pad = -(offset + 30 + len(name) + len(info.extra)) % 4 if info.compress_type == 0 else 0
        out += b"PK\3\4" + common + struct.pack("<H", len(info.extra) + pad) + name + info.extra + bytes(pad) + raw
        central += (b"PK\1\2" + struct.pack("<BB", info.create_version, info.create_system) + common
                    + struct.pack("<HHHHII", len(info.extra), len(info.comment), 0, info.internal_attr,
                                  info.external_attr, offset) + name + info.extra + info.comment)
        count += 1
    need(not edits, f"entries missing from the APK: {', '.join(edits)}")
    start = len(out)
    return bytes(out + central + struct.pack("<4sHHHHIIH", b"PK\5\6", 0, 0, count, count, len(central), start, 0))


def old_hosts_in(data):
    return [host for host in OLD_HOSTS if host.encode() in data or host.encode("utf-16-le") in data]


def check_output(before, output, changed, redirected):
    """Re-read the finished file; stop on any difference that was not asked for."""
    after = read_entries(output)
    old = {info.filename: info for info, _ in before}
    new = {info.filename: info for info, _ in after}
    need(set(old) - set(new) == OLD_SIGNATURE and set(new) <= set(old), "the list of files changed")
    different = {name for name in new if new[name].CRC != old[name].CRC or new[name].file_size != old[name].file_size}
    need(different == set(changed), f"unexpected changes: {sorted(different ^ set(changed))}")
    need(all(new[name].compress_type == old[name].compress_type for name in new), "a compression state changed")
    check_alignment(output)
    with zipfile.ZipFile(io.BytesIO(output)) as archive:
        for name in archive.namelist():
            data = archive.read(name)  # also checks the CRC
            if redirected:
                need(not old_hosts_in(data), f"old server address left in {name}")


def check_alignment(output):
    with zipfile.ZipFile(io.BytesIO(output)) as archive:
        for info in archive.infolist():
            name, extra = struct.unpack_from("<HH", output, info.header_offset + 26)
            need(info.compress_type != 0 or (info.header_offset + 30 + name + extra) % 4 == 0,
                 f"not aligned: {info.filename}")


# --- commands -------------------------------------------------------------------------

def is_known_apk(path):
    return (path.is_file() and path.stat().st_size == APK_SIZE
            and hashlib.sha256(path.read_bytes()).hexdigest() == APK_SHA256)


def find_apk():
    folders = [ROOT, ROOT / "game-files", ROOT.parent, *(p for p in sorted(ROOT.parent.iterdir()) if p.is_dir())]
    for folder in folders:
        try:
            candidates = sorted(folder.glob("*.apk"))
        except OSError:
            continue
        for path in candidates:
            if is_known_apk(path):
                return path
    raise PatchError("no 3.0.27463.4821 APK found; give its path with --apk")


def build(apk, url=None, debuggable=False, label=None):
    """Return (new APK bytes, names of the changed entries)."""
    need(hashlib.sha256(apk).hexdigest() == APK_SHA256,
         "this is not the known 3.0.27463.4821 APK (SHA-256 differs); nothing was written")
    entries = read_entries(apk)
    need(OLD_SIGNATURE <= {info.filename for info, _ in entries}, "the old signature files are missing")
    with zipfile.ZipFile(io.BytesIO(apk)) as archive:
        edits = {MANIFEST: rename_manifest(archive.read(MANIFEST)),
                 RESOURCES: rename_resources(archive.read(RESOURCES))}
        if debuggable:
            edits[MANIFEST] = make_debuggable(edits[MANIFEST])
        if label:
            edits[RESOURCES] = set_label(edits[RESOURCES], check_label(label))
        if url:
            data = replace_literal(archive.read(METADATA), EPIC_ENTRY, EPIC_OLD, url + EPIC_PATH)
            edits[METADATA] = replace_literal(data, TIME_ENTRY, TIME_OLD, url + TIME_PATH)
            for name, offset in SDK_HOSTS.items():
                edits[name] = replace_sdk_host(archive.read(name), offset, url)
            edits[CACERT] = append_roots(archive.read(CACERT), node_roots())
    output = write_apk(entries, edits, OLD_SIGNATURE)
    check_output(entries, output, edits, bool(url))
    return output, list(edits)


def save(path, data, source):
    need(not (path.exists() and path.samefile(source)), "the output would overwrite the input")
    path.parent.mkdir(parents=True, exist_ok=True)
    partial = path.with_name(path.name + ".partial")
    try:
        partial.write_bytes(data)
        os.replace(partial, path)
    finally:
        partial.unlink(missing_ok=True)


def next_steps(path):
    signed = path.with_name(path.name.replace("-unsigned.apk", "").removesuffix(".apk") + "-signed.apk")
    final = signed.with_name(signed.name.replace("-signed.apk", "-install.apk"))
    obb = f"main.4821.{NEW_PACKAGE}.obb"
    return f"""
Next steps, for you to run (PowerShell or Git Bash). keytool and jarsigner ask for a
password that you choose; do not put it on the command line.

1. Create your signing key, once. Keep a backup: updates need the same key.
   mkdir "$HOME/epicrevive-key"
   keytool -genkeypair -storetype PKCS12 -keystore "$HOME/epicrevive-key/epicrevive.p12" -alias epicrevive -keyalg RSA -keysize 2048 -sigalg SHA256withRSA -validity 10000 -dname "CN=EpicRevive"

2. Sign.
   jarsigner -keystore "$HOME/epicrevive-key/epicrevive.p12" -storetype PKCS12 -sigfile CERT -sigalg SHA256withRSA -digestalg SHA-256 -signedjar "{signed}" "{path}" epicrevive

3. Restore the 4-byte alignment, which jarsigner loses, and check the signature.
   python "{Path(__file__).resolve()}" --align "{signed}" --out "{final}"
   jarsigner -verify "{final}"

4. Copy your OBB without changing it and name the copy {obb}
   On the device it belongs in Android/obb/{NEW_PACKAGE}/

Never uninstall {OLD_PACKAGE}, whatever error you see: that deletes the original save."""


def align(source, target):
    data = source.read_bytes()
    entries = read_entries(data)
    names = {info.filename for info, _ in entries}
    need(any(re.fullmatch(r"META-INF/[^/]+\.(RSA|EC|DSA)", name) for name in names),
         "this APK is not signed yet; sign it before aligning")
    need(b"APK Sig Block 42" not in data, "this APK has a v2 or newer signature, which aligning would break")
    output = write_apk(entries)
    check_alignment(output)
    need([(i.filename, i.CRC, i.file_size) for i, _ in read_entries(output)]
         == [(i.filename, i.CRC, i.file_size) for i, _ in entries], "aligning changed a file")
    save(target, output, source)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--rename-only", action="store_true", help="change only the package name")
    mode.add_argument("--server", metavar="URL", help=f"your server, at most {MAX_URL} characters")
    mode.add_argument("--align", metavar="APK", type=Path, help="align an APK that jarsigner has signed")
    parser.add_argument("--apk", type=Path, help="your original APK (default: search near the project)")
    parser.add_argument("--debuggable", action="store_true", help="allow run-as; for testing only, never share it")
    parser.add_argument("--label", metavar="TITLE", help="app title, so the two icons can be told apart")
    parser.add_argument("--out", type=Path, default=ROOT / "game-files" / "client", help="folder or .apk file")
    args = parser.parse_args(argv)
    try:
        if args.align:
            need(not (args.debuggable or args.label or args.apk), "--align only takes --out")
            name = args.align.name.removesuffix(".apk").removesuffix("-signed") + "-install.apk"
            path = (args.out if args.out.suffix.lower() == ".apk" else args.out / name).resolve()
            align(args.align, path)
            print(f"Wrote {path}")
            return 0
        url = server_url(args.server) if args.server else None
        if args.label is not None:
            check_label(args.label)
        source = args.apk or find_apk()
        output, changed = build(source.read_bytes(), url, args.debuggable, args.label)
        name = NEW_PACKAGE + ("-server" if url else "-rename-only") + ("-debug" if args.debuggable else "")
        path = (args.out if args.out.suffix.lower() == ".apk" else args.out / f"{name}-unsigned.apk").resolve()
        save(path, output, source)
    except (PatchError, OSError, zipfile.BadZipFile, zlib.error, struct.error) as error:
        print(f"Stopped: {error}", file=sys.stderr)
        return 1
    print(f"Input    {source}\nServer   {url or 'not changed (rename only)'}\nChanged  " + "\n         ".join(changed))
    print(f"Wrote    {path}\nSHA-256  {hashlib.sha256(output).hexdigest()}")
    if args.debuggable:
        print("This is a debug build. Do not give it to other players.")
    print(next_steps(path))
    return 0


if __name__ == "__main__":
    sys.exit(main())
