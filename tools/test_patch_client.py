"""Tests for patch_client.py. Run: python tools/test_patch_client.py

The fixtures are invented. The last class needs your own APK and is skipped without it.
"""
import io
import re
import struct
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import patch_client as p

try:
    REAL_APK = p.find_apk().read_bytes()
except p.PatchError:
    REAL_APK = None

LONGEST = "https://" + "a" * 20 + "." + "b" * 10  # 39 characters


def strings(data, at):
    """Decode a string pool; returns (strings, end of pool)."""
    _, header, size, count, _, flags, start, _ = struct.unpack_from("<HHIIIIII", data, at)
    result = []
    for i in range(count):
        q = at + start + struct.unpack_from("<I", data, at + header + 4 * i)[0]
        lengths = []
        for _ in range(2 if flags & 0x100 else 1):
            if flags & 0x100:
                n, q = data[q], q + 1
                if n & 0x80:
                    n, q = (n & 0x7F) << 8 | data[q], q + 1
            else:
                n, q = struct.unpack_from("<H", data, q)[0], q + 2
            lengths.append(n)
        size_bytes = lengths[-1] if flags & 0x100 else lengths[-1] * 2
        result.append(data[q:q + size_bytes].decode("utf-8" if flags & 0x100 else "utf-16-le"))
    return result, at + size


def manifest_elements(data):
    """Independent AXML reader: [(tag, [(name, resource id, value)])]."""
    pool, at = strings(data, 8)
    _, header, size = struct.unpack_from("<HHI", data, at)
    ids = struct.unpack_from(f"<{(size - header) // 4}I", data, at + header)
    at, result = at + size, []
    while at < len(data):
        kind, _, size = struct.unpack_from("<HHI", data, at)
        if kind == 0x0102:
            tag, start, step, count = struct.unpack_from("<IHHH", data, at + 20)
            attributes = []
            for i in range(count):
                _, name, _, _, _, form, value = struct.unpack_from("<IIIHBBI", data, at + 16 + start + i * step)
                attributes.append((pool[name], ids[name] if name < len(ids) else 0,
                                   pool[value] if form == 3 else value))
            result.append((pool[tag], attributes))
        at += size
    assert at == len(data)
    return result


def literals(data):
    _, _, table, size, start, _ = struct.unpack_from("<6I", data, 0)
    pairs = [struct.unpack_from("<II", data, table + i) for i in range(0, size, 8)]
    return [data[start + offset:start + offset + length].decode("utf-8") for length, offset in pairs]


class ServerAddress(unittest.TestCase):
    def test_accepts(self):
        for text, expected in {
            "http://127.0.0.1:8787": "http://127.0.0.1:8787",
            "http://localhost:8787/": "http://localhost:8787",
            "http://192.168.1.20:8787": "http://192.168.1.20:8787",
            "HTTPS://Epic.Example.org": "https://epic.example.org",
            LONGEST: LONGEST,
        }.items():
            self.assertEqual(p.server_url(text), expected)

    def test_rejects(self):
        for text in ("epic.example.org", "ftp://a.org", "http://epic.example.org", "http://8.8.8.8", "http://0.0.0.0:1",
                     "https://a.org/path", "https://a.org/i/short", "https://a.org/i/CODE1234/x", "https://a.org/I/CODE1234", "https://a.org/i/CODE 1234", "https://a.org/i/" + "x" * 24,
                     "https://a.org?x", "https://u@a.org", "https://a..org", "https://-a.org",
                     "https://a.org:0", "https://a.org:70000", "https://999.1.1.1", "https://a.org\nb", "",
                     "https://{environment}.org", LONGEST + "b"):
            with self.subTest(text), self.assertRaises(p.PatchError):
                p.server_url(text)

    def test_invite_code_keeps_its_letters(self):
        self.assertEqual(p.server_url("HTTPS://Epic.Example.org/i/CoDe_12-"), "https://epic.example.org/i/CoDe_12-")
        self.assertEqual(p.server_url("https://a.org/i/" + "x" * 23), "https://a.org/i/" + "x" * 23)
        with self.assertRaisesRegex(p.PatchError, "invite code together"):
            p.server_url("https://a.org/i/" + "x" * 24)

    def test_limits(self):
        self.assertEqual(p.MAX_URL, 39)


class SmallFiles(unittest.TestCase):
    def metadata(self):
        texts = [b"before", b"https://old.example/x", b"after"]
        table, text, offset = b"", b"".join(texts), 0
        for item in texts:
            table += struct.pack("<II", len(item), offset)
            offset += len(item)
        return struct.pack("<6I", 0xFAB11BAF, 23, 24, len(table), 24 + len(table), len(text)) + table + text

    def test_literal(self):
        data = self.metadata()
        out = p.replace_literal(data, 32, "https://old.example/x", "http://new/")
        self.assertEqual(literals(out), ["before", "http://new/", "after"])
        self.assertEqual(len(out), len(data))
        self.assertNotIn(b"example", out)
        for old, new in (("https://old.example/y", "x"), ("https://old.example/x", "x" * 22), ("short", "x")):
            with self.assertRaises(p.PatchError):
                p.replace_literal(data, 32, old, new)

    def test_sdk_host(self):
        out = p.replace_sdk_host(b"AB" + p.SDK_OLD + b"CD", 2, LONGEST)
        self.assertEqual(out, b"AB" + LONGEST.encode() + bytes(len(p.SDK_OLD) - 39) + b"CD")
        with self.assertRaises(p.PatchError):
            p.replace_sdk_host(b"AB" + p.SDK_OLD, 1, LONGEST)

    def resources(self, uses=1):
        text = b"\1\1x\0\4\4Epic\0\0"
        pool = struct.pack("<HHIIIIII", 1, 28, 36 + len(text), 2, 0, 0x100, 36, 0) + struct.pack("<II", 0, 4) + text
        body = struct.pack("<HBBI", 8, 0, 3, 1) * uses
        return struct.pack("<HHII", 2, 12, 12 + len(pool) + len(body), 1) + pool + body

    def test_label(self):
        data = self.resources()
        out = p.set_label(data, "Epic Re\u00e4", 1, len(data) - 4)
        texts, end = strings(out, 12)
        self.assertEqual(texts, ["x", "Epic Re\u00e4"])
        self.assertEqual(out[end:], data[-8:])
        self.assertEqual(struct.unpack_from("<I", out, 4)[0], len(out))
        with self.assertRaises(p.PatchError):
            p.set_label(self.resources(2), "New", 1, len(data) + 4)
        for bad in ("", " a", "a\n", "x" * 31, "\ud800"):
            with self.subTest(repr(bad)), self.assertRaises(p.PatchError):
                p.check_label(bad)

    def test_roots(self):
        def pem(text):
            return f"-----BEGIN CERTIFICATE-----\n{text}\n-----END CERTIFICATE-----\n"
        roots = {name: pem(f"cert{i}") for i, name in enumerate(p.EXTRA_ROOTS)}
        out = p.append_roots(pem("old").encode(), roots)
        self.assertTrue(out.startswith(pem("old").encode()))
        self.assertEqual(len(p.pem_bodies(out)), 1 + len(p.EXTRA_ROOTS))
        self.assertEqual(p.append_roots(out, roots), out)
        del roots[p.EXTRA_ROOTS[0]]
        with self.assertRaises(p.PatchError):
            p.append_roots(out, roots)


class Zip(unittest.TestCase):
    def sample(self, names=("a.txt", "bb.bin", "META-INF/CERT.RSA")):
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w") as z:
            for i, name in enumerate(names):
                z.writestr(name, name.encode() * 9, zipfile.ZIP_DEFLATED if i % 2 else zipfile.ZIP_STORED)
        return buffer.getvalue()

    def test_write(self):
        entries = p.read_entries(self.sample())
        out = p.write_apk(entries, {"bb.bin": b"new"}, {"META-INF/CERT.RSA"})
        p.check_alignment(out)
        with zipfile.ZipFile(io.BytesIO(out)) as z:
            self.assertIsNone(z.testzip())
            self.assertEqual(z.namelist(), ["a.txt", "bb.bin"])
            self.assertEqual((z.read("a.txt"), z.read("bb.bin")), (b"a.txt" * 9, b"new"))
            self.assertEqual([i.compress_type for i in z.infolist()], [0, 8])
        with self.assertRaises(p.PatchError):
            p.write_apk(entries, {"missing": b""})

    def test_old_hosts(self):
        self.assertTrue(p.old_hosts_in("x.chimeraws.com".encode("utf-16-le")))
        self.assertFalse(p.old_hosts_in(b"http://127.0.0.1:8787"))

    def test_align(self):
        with tempfile.TemporaryDirectory() as folder:
            source, target = Path(folder, "s.apk"), Path(folder, "t.apk")
            source.write_bytes(self.sample())
            p.align(source, target)
            p.check_alignment(target.read_bytes())
            with self.assertRaises(p.PatchError):
                p.align(source, source)
            source.write_bytes(self.sample(("a", "b")))
            with self.assertRaises(p.PatchError):
                p.align(source, target)

    def test_unknown_apk(self):
        with self.assertRaises(p.PatchError):
            p.build(self.sample())


@unittest.skipUnless(REAL_APK, "your own APK was not found")
class RealApk(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.before = zipfile.ZipFile(io.BytesIO(REAL_APK))

    def compare(self, output, expected):
        after = zipfile.ZipFile(io.BytesIO(output))
        self.assertIsNone(after.testzip())
        old = {i.filename: i for i in self.before.infolist()}
        new = {i.filename: i for i in after.infolist()}
        self.assertEqual(set(old) - set(new), p.OLD_SIGNATURE)
        self.assertEqual({n for n in new if new[n].CRC != old[n].CRC}, expected)
        self.assertTrue(all(new[n].compress_type == old[n].compress_type for n in new))
        self.assertEqual([n for n in old if n in new], list(new))
        p.check_alignment(output)
        return after

    def check_manifest(self, after, debuggable):
        old, new = (manifest_elements(z.read(p.MANIFEST)) for z in (self.before, after))
        self.assertEqual(len(old), len(new))
        for (tag, a), (tag2, b) in zip(old, new):
            self.assertEqual(tag, tag2)
            want = [(n, i, v.replace(p.OLD_PACKAGE, p.NEW_PACKAGE) if isinstance(v, str) else v) for n, i, v in a]
            if debuggable and any(i == p.ATTR_IS_GAME for _, i, _ in a):
                self.assertEqual(tag, "application")
                self.assertEqual([i for _, i, _ in b],
                                 [0x01010000, 0x01010001, 0x01010002, p.ATTR_DEBUGGABLE, p.ATTR_HARDWARE, 0x010103AF])
                want = sorted((n, p.ATTR_DEBUGGABLE if i == p.ATTR_IS_GAME else i, v) for n, i, v in want)
                b = sorted(b)
            self.assertEqual(want, b)
        self.assertEqual(dict((n, v) for n, _, v in new[0][1])["package"], p.NEW_PACKAGE)

    def test_rename_only(self):
        output, _ = p.build(REAL_APK)
        after = self.compare(output, {p.MANIFEST, p.RESOURCES})
        self.check_manifest(after, False)
        old, new = self.before.read(p.RESOURCES), after.read(p.RESOURCES)
        self.assertEqual(new[:0x41444] + p.OLD_PACKAGE.encode("utf-16-le") + new[0x41460:], old)

    def test_server_debug_label(self):
        for url in ("http://127.0.0.1:8787", LONGEST):
            with self.subTest(url):
                self.server_build(url)

    def server_build(self, url):
        output, _ = p.build(REAL_APK, url, True, "Epic Revive")
        after = self.compare(output, {p.MANIFEST, p.RESOURCES, p.METADATA, p.CACERT, *p.SDK_HOSTS})
        self.check_manifest(after, True)

        old, new = self.before.read(p.RESOURCES), after.read(p.RESOURCES)
        (old_texts, old_end), (new_texts, new_end) = strings(old, 12), strings(new, 12)
        self.assertEqual([(a, b) for a, b in zip(old_texts, new_texts) if a != b], [("Epic", "Epic Revive")])
        self.assertEqual(len(old_texts), len(new_texts))
        self.assertEqual(new[new_end:], old[old_end:].replace(p.OLD_PACKAGE.encode("utf-16-le"),
                                                              p.NEW_PACKAGE.encode("utf-16-le")))
        self.assertEqual(struct.unpack_from("<I", new, 4)[0], len(new))

        old, new = self.before.read(p.METADATA), after.read(p.METADATA)
        self.assertEqual(len(old), len(new))
        changed = [(a, b) for a, b in zip(literals(old), literals(new)) if a != b]
        self.assertCountEqual(changed, [(p.EPIC_OLD, url + "/api/{api_version}/"), (p.TIME_OLD, url + "/t")])
        # Everything outside the two table entries and the two texts is identical.
        allowed = [(p.EPIC_ENTRY, 4), (p.TIME_ENTRY, 4), (0x572CC, 58), (0x4BB4F, 41)]
        a, b = bytearray(old), bytearray(new)
        for at, size in allowed:
            a[at:at + size] = b[at:at + size] = bytes(size)
        self.assertEqual(a, b)

        for name, at in p.SDK_HOSTS.items():
            old, new = self.before.read(name), after.read(name)
            self.assertEqual(new[at:new.index(b"\0", at)].decode(), url)
            self.assertEqual(old[:at] + old[at + 71:], new[:at] + new[at + 71:])
            self.assertFalse(any(new[at + len(url):at + 71]))

        old, new = self.before.read(p.CACERT), after.read(p.CACERT)
        self.assertTrue(new.startswith(old))
        self.assertEqual(len(re.findall(b"BEGIN CERTIFICATE", new)) - old.count(b"BEGIN CERTIFICATE"), 6)
        for name in after.namelist():
            self.assertEqual(p.old_hosts_in(after.read(name)), [], name)


if __name__ == "__main__":
    unittest.main()
