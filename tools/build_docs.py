#!/usr/bin/env python3
"""Rebuild docs/reference.html from tools/abe_schema.json. Standard library only."""
import html, json, os, re

HERE = os.path.dirname(os.path.abspath(__file__))
SCHEMA = json.load(open(os.path.join(HERE, "abe_schema.json"), encoding="utf-8"))
TYPES, ENUMS = SCHEMA["types"], SCHEMA["enums"]
GROUPS = [
    ("Server messages", lambda n: ".DTOs." in n),
    ("Event tables", lambda n: ".Events.BalancingData." in n),
    ("Game tables", lambda n: ".BalancingData." in n),
    ("Save and player data", lambda n: ".Models." in n and ".Generic." not in n),
    ("Shared parts", lambda n: True),
]
short = lambda n: n.split(".")[-1]
anchor = lambda n: ("enum-" if n in ENUMS else "") + short(n)


def link(t):
    out = []
    for p in re.split(r"([\w.]+\.\w+)", t.replace("enum:", "")):
        known = p in TYPES or p in ENUMS
        out.append('<a href="#%s">%s</a>' % (anchor(p), short(p)) if known else html.escape(p).replace(",", ", "))
    return "<code>" + "".join(out) + "</code>"


def type_block(n):
    t = TYPES[n]
    o = ['<details class="type" id="%s"><summary><code>%s</code><span>%d field%s</span></summary>' % (
        anchor(n), short(n), len(t["f"]), "" if len(t["f"]) == 1 else "s")]
    if "base" in t:
        o.append("<p>Extends %s, stored in its field %s.</p>" % (link(t["base"]), t["baseTag"]))
    if "sub" in t:
        o.append("<p>Extended by %s.</p>" % ", ".join("%s (field %s)" % (link(v), k) for k, v in t["sub"].items()))
    if t["f"]:
        o.append("<table><thead><tr><th>Field</th><th>Name</th><th>Type</th></tr></thead><tbody>")
        o += ["<tr data-f><td>%s</td><td><code>%s</code></td><td>%s</td></tr>" % (k, html.escape(f[0]), link(f[1])) for k, f in t["f"].items()]
        o.append("</tbody></table>")
    elif "base" not in t:
        o.append("<p>No fields.</p>")
    return "".join(o) + "</details>"


def main():
    left, body = sorted(TYPES, key=short), []
    names = [anchor(n) for n in TYPES] + [anchor(n) for n in ENUMS]
    assert len(names) == len(set(names)), "two types share a name"
    for title, test in GROUPS:
        mine = [n for n in left if test(n)]
        left = [n for n in left if n not in mine]
        body.append('<h2 id="%s">%s</h2>' % (title.lower().replace(" ", "-"), title))
        body += [type_block(n) for n in mine]
    body.append('<h2 id="enums">Enums</h2>')
    for n in sorted(ENUMS, key=short):
        items = "".join('<li><span class="mono">%s</span> %s</li>' % (k, html.escape(v)) for k, v in ENUMS[n].items())
        body.append('<details class="type" id="%s"><summary><code>%s</code><span>%d values</span></summary><ul class="enum">%s</ul></details>' % (anchor(n), short(n), len(ENUMS[n]), items))
    fields = sum(len(t["f"]) for t in TYPES.values())
    page = """---
title: Type reference
description: Every serialized type, field number and enum value in version 3.0.1.
---
<h1>Type reference</h1>
<p>All %d serialized types, %s fields and %d enums in version 3.0.1, with the field numbers the game uses on disk and on the network.</p>
<div class="finder"><label for="find">Find a type, field or value</label><input id="find" type="search" autocomplete="off" spellcheck="false" placeholder="league, SeasonStart, BossDefeat"><output id="found" for="find"></output></div>
<p>The names and numbers come from the serializer attributes in the game's own metadata. The <a href="{{ '/file-format.html' | relative_url }}">file format</a> page explains how each type is written. Contributors can regenerate this page with <code>tools/build_docs.py</code>.</p>
%s
""" % (len(TYPES), format(fields, ","), len(ENUMS), "\n".join(body))
    with open(os.path.join(HERE, "..", "docs", "reference.html"), "w", encoding="utf-8", newline="\n") as f:
        f.write(page)
    print("%d types, %d fields, %d enums" % (len(TYPES), fields, len(ENUMS)))


if __name__ == "__main__":
    main()
