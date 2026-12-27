#!/usr/bin/env python3
"""Tests for make_data.py, unpack_game.py and profile.py:  python -I tools/test_make_data.py

The tests in WithGameFiles read your own game files and are skipped without them.
Everything else uses invented data. Output goes to temporary folders only.
"""
import base64, contextlib, gzip, hashlib, importlib.util, io, json, os, re, sqlite3, struct, subprocess, sys, tempfile, unittest, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
_s = importlib.util.spec_from_file_location("make_data", os.path.join(HERE, "make_data.py"))
M = importlib.util.module_from_spec(_s); _s.loader.exec_module(M)
_s = importlib.util.spec_from_file_location("unpack_game", os.path.join(HERE, "unpack_game.py"))
U = importlib.util.module_from_spec(_s); _s.loader.exec_module(U)
P, PROFILE = M.P, M.PROFILE
LIVE = os.path.join(M.ROOT, "server-archive", "live-from-rovio")
PACKED = os.path.join(M.ROOT, "server-archive", "packed-in-game")
HAVE_FILES = os.path.isfile(os.path.join(LIVE, M.MAIN)) and os.path.isfile(os.path.join(PACKED, M.TEST_SAVE))
PERSONAL = PROFILE.SECRET | {"DeviceName", "PublicPlayerInstances", "AcceptedFriendIds", "SkynestAnalyticsSessionId",
                             "FreeGachaRollFriendIds", "SocialAvatarUrl", "SocialPictureUrl", "Messages"}


def keys(o):
    if isinstance(o, dict):
        for k, v in o.items():
            yield k
            yield from keys(v)
    elif isinstance(o, list):
        for v in o:
            yield from keys(v)


def leaves(a, b, path=""):
    """Paths where a and b differ."""
    if isinstance(a, dict) and isinstance(b, dict):
        return [x for k in {**a, **b} for x in leaves(a.get(k), b.get(k), path + "." + k)]
    if isinstance(a, list) and isinstance(b, list) and len(a) == len(b):
        return [x for x, y in zip(a, b) for x in leaves(x, y, path + "[]")]
    return [] if a == b and type(a) is type(b) else [path]


def diff(a, b):
    """{(table, row, field)}; a whole added or removed row has the field '+' or '-'."""
    assert a["Version"] == b["Version"] and list(a["AllBalancingData"]) == list(b["AllBalancingData"])
    out = set()
    for t, old in a["AllBalancingData"].items():
        new = b["AllBalancingData"][t]
        if old is new or old == new:
            continue
        short = t.split(".")[-1][:-len("BalancingData")]
        ids = [r["NameId"] for r in old]
        if len(set(ids)) == len(ids) and ids == [r["NameId"] for r in new[:len(ids)]]:
            pairs, extra, gone = zip(old, new), new[len(old):], []
        else:
            pairs, extra, gone = [], new, old
        out |= {(short, r["NameId"], "+") for r in extra} | {(short, r["NameId"], "-") for r in gone}
        out |= {(short, x["NameId"], f) for x, y in pairs for f in leaves(x, y)}
    return out


def fake_profile():
    item = lambda n, lv: {"NameId": n, "Level": lv, "Value": 1}
    bird = lambda n: {"NameId": n, "Level": 20, "Inventory": {
        "NameId": n, "ClassItems": [item("class_x", 5)], "MainHandItems": [item("weapon_x", 22)], "OffHandItems": [item("off_x", 22)]}}
    return {"NameId": "player", "Level": 20, "Birds": [bird("a"), bird("b"), bird("c"), bird("d")],
            "Inventory": {"NameId": "player_inventory", "PlayerStats": [item("gold", 1)]},
            "UserToken": "invented", "RovioId": "invented", "SocialEnvironment": {"IdPassword": "invented", "LocationProgress": {"World": 5}},
            "PvPBanner": {"NameId": "banner", "Level": 20, "Inventory": {"NameId": "banner", "BannerItems": [item("tip_x", 9)]}}}


def run(*args):
    out, err = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        code = M.main(list(args))
    return code, out.getvalue() + err.getvalue()


class Settings(unittest.TestCase):
    def test_every_setting_is_complete(self):
        self.assertEqual(len(M.BY_KEY), len(M.SETTINGS))
        for s in M.SETTINGS:
            self.assertTrue(s["label"] and s["help"] and s["group"] and s["changes"], s["key"])
            self.assertEqual(s["appliesTo"], "data")
        json.dumps(M.SETTINGS)

    def test_presets_and_limits_are_valid(self):
        self.assertEqual(M.PRESETS["classic"], {})
        for p in M.PRESETS:
            M.resolve(p)
        for s in M.SETTINGS:
            for v in s.get("choices") or ([s["min"], s["max"]] if "min" in s else [s["default"]]):
                self.assertEqual(M.resolve("classic", {s["key"]: v})[s["key"]], v)

    def test_bad_values_are_refused(self):
        for s in M.SETTINGS:
            bad = {"choice": ["other", 1, None, ["original"]], "string": ["", "20-12-2026", "2026-02-30", "1999-01-01", 5, None]}.get(
                s["type"], [None, True, "5", float("nan"), float("inf"), s.get("min", 0) - 1, s.get("max", 0) + 1])
            for v in bad + ([1.5 + s["min"]] if s["type"] == "int" else []):
                with self.assertRaises(M.DataError, msg="%s=%r" % (s["key"], v)):
                    M.resolve("classic", {s["key"]: v})
        for args in (("nope", {}), ("classic", {"nope": 1}), ("classic", [1]),
                     ("classic", {"arena_season_start": "2035-01-01", "arena_season_count": 40})):
            with self.assertRaises(M.DataError):
                M.resolve(*args)

    def test_seasons_follow_each_other(self):
        s = M.seasons(M.resolve())
        self.assertEqual(s, [{"id": "pvp_season_30", "start": 1797796800, "end": 1803844800, "turns": 10}])
        s = M.seasons(M.resolve("classic", {"arena_season_count": 3, "arena_turns": 4, "arena_turn_hours": 1}))
        self.assertEqual([x["id"] for x in s], ["pvp_season_30", "pvp_season_31", "pvp_season_32"])
        self.assertTrue(all(a["end"] == b["start"] for a, b in zip(s, s[1:])))
        self.assertEqual(s[0]["end"] - s[0]["start"], 4 * 3600)

    def test_scaling(self):
        self.assertEqual([M.scaled(0, 5), M.scaled(None, 5), M.scaled(1, .5), M.scaled(15, 1.5), M.scaled(7, 2)], [0, None, 1, 23, 14])


class Output(unittest.TestCase):
    def test_refuses_tracked_and_unignored_folders(self):
        for sub in ("", "server", "tools", "docs", "server/files", "new-folder", "server-archive/live-from-rovio/x", "server-archive"):
            code, text = run("--out", os.path.join(M.ROOT, *sub.split("/")))
            self.assertEqual(code, 1, sub); self.assertRegex(text, "refusing|overlaps", sub)
        self.assertFalse(os.path.exists(os.path.join(M.ROOT, "new-folder")))

    def test_refuses_forced_files_in_an_ignored_folder(self):
        with tempfile.TemporaryDirectory() as d:
            git = lambda *a: subprocess.run(["git", "-C", d, *a], check=True, capture_output=True)
            git("init", "-q")
            os.makedirs(os.path.join(d, "out"))
            for name, text in ((".gitignore", "/out/\n"), ("out/bots.json", "[]")):
                with open(os.path.join(d, name), "w") as f:
                    f.write(text)
            M.guard_output(os.path.join(d, "out"), [])
            git("add", "-f", "out/bots.json")
            with self.assertRaisesRegex(M.DataError, "tracked"):
                M.guard_output(os.path.join(d, "out"), [])

    def test_missing_input_and_bad_settings_file(self):
        with tempfile.TemporaryDirectory() as d:
            out = os.path.join(d, "out"); empty = os.path.join(d, "empty"); os.mkdir(empty)
            code, text = run("--live", empty, "--packed", empty, "--out", out)
            self.assertEqual(code, 1); self.assertIn("missing input file", text); self.assertIn("README.md, part 1", text)
            bad = os.path.join(d, "s.json")
            with open(bad, "w") as f:
                f.write("{oops")
            code, text = run("--settings", bad, "--out", out)
            self.assertEqual(code, 1); self.assertIn("settings file", text)
            self.assertFalse(os.path.exists(out))

    def test_write_removes_only_its_own_old_files(self):
        with tempfile.TemporaryDirectory() as d:
            M.write(d, {"files/a.bytes": b"1", "assets.json": b'[{"name": "a.bytes"}, {"name": "../keep"}]'})
            for n in ("keep", "files/mine.txt"):
                open(os.path.join(d, n), "w").close()
            M.write(d, {"files/b.bytes": b"2", "assets.json": b'[{"name": "b.bytes"}]'})
            self.assertEqual(sorted(os.listdir(os.path.join(d, "files"))), ["b.bytes", "mine.txt"])
            self.assertTrue(os.path.exists(os.path.join(d, "keep")))


class Unpack(unittest.TestCase):
    @staticmethod
    def obb(path, files):
        with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
            for i, (name, content) in enumerate(files):
                text = name.encode()
                z.writestr("assets/bin/Data/%032x" % i, b"head" + struct.pack("<I", len(text)) + text + bytes(-len(text) % 4)
                           + struct.pack("<I", len(content)) + content + b"tail")

    def run_tool(self, *args):
        text = io.StringIO()
        with contextlib.redirect_stdout(text), contextlib.redirect_stderr(text):
            code = U.main(list(args))
        return code, text.getvalue()

    def test_takes_only_what_is_needed(self):
        files = [(n[:-len(".bytes")], n.encode() * 3) for n in U.M.PACKED]
        with tempfile.TemporaryDirectory() as d:
            obb, out = os.path.join(d, "a.obb"), os.path.join(d, "out")
            self.obb(obb, files + [("some_secret", b"secret")])
            self.assertEqual(self.run_tool(obb, "--out", out)[0], 0)
            self.assertEqual({n: M.read(os.path.join(out, n)) for n in os.listdir(out)}, {n + ".bytes": b for n, b in files})
            self.assertEqual(self.run_tool(obb, "--out", out)[0], 0)
            with open(os.path.join(out, U.M.PACKED[0]), "wb") as f:
                f.write(b"mine")
            code, text = self.run_tool(obb, "--out", out)
            self.assertEqual((code, M.read(os.path.join(out, U.M.PACKED[0]))), (1, b"mine")); self.assertIn("other contents", text)
            self.obb(obb, files[1:])
            self.assertIn("not in this OBB: French", self.run_tool(obb, "--out", os.path.join(d, "new"))[1])
            self.obb(obb, files + [("French", b"another")])
            self.assertIn("two different", self.run_tool(obb, "--out", os.path.join(d, "new"))[1])
            self.assertFalse(os.path.exists(os.path.join(d, "new")))
            self.assertEqual(self.run_tool(os.path.join(out, U.M.PACKED[1]))[0], 1)


class Profiles(unittest.TestCase):
    def test_bot_from_invented_profile(self):
        bot = PROFILE.to_bot(fake_profile(), "Test", league=2, seed=1)
        self.assertEqual(PROFILE.check(bot), [])
        self.assertEqual(P.decode(PROFILE.PUBLIC, P.encode(PROFILE.PUBLIC, bot)), bot)
        self.assertFalse(PERSONAL & set(keys(bot)))
        low = PROFILE.to_bot(fake_profile(), "Low", level=5, seed=1)
        self.assertEqual({i["Level"] for b in low["Birds"] for i in PROFILE.items(b)}, {7})

    def test_only_equipped_birds_are_chosen(self):
        p = fake_profile(); p["Birds"][1]["Inventory"].pop("OffHandItems")
        for seed in range(20):
            self.assertEqual(PROFILE.to_bot(p, "T", seed=seed)["PvPIndices"], [0, 2, 3])
        p["Birds"][2]["Inventory"] = None
        with self.assertRaises(ValueError):
            PROFILE.to_bot(p, "T")
        for bad in ({"level": 0}, {"level": 100}, {"league": 0}, {"league": 7}):
            with self.assertRaises(ValueError):
                PROFILE.to_bot(fake_profile(), "T", **bad)

    def test_check_finds_each_fault(self):
        def broken(change):
            o = PROFILE.to_bot(fake_profile(), "T", seed=1); o["PvPIndices"] = [0, 1, 2]; change(o); return PROFILE.check(o)
        for k in ("Birds", "Inventory", "LocationProgress", "PvPIndices", "Banner"):
            self.assertTrue(broken(lambda o: o.pop(k)), k)
        for k in PROFILE.GEAR:
            self.assertTrue(broken(lambda o: o["Birds"][0]["Inventory"].pop(k)), k)
        for change in (lambda o: o.update(PvPIndices=[0, 1, 9]), lambda o: o.update(PvPIndices=[0, 1, 1]),
                       lambda o: o.update(PvPIndices=[0, 1]), lambda o: o["Birds"][0].update(Level=100),
                       lambda o: o["Birds"][0]["Inventory"]["MainHandItems"][0].update(Level=23),
                       lambda o: o["Birds"][0]["Inventory"]["ClassItems"][0].update(Level=101),
                       lambda o: o["Banner"]["Inventory"].pop("BannerItems")):
            self.assertTrue(broken(change))
        self.assertTrue(PROFILE.check({"$raw": ""}))

    def test_command_line_removes_secrets(self):
        with tempfile.TemporaryDirectory() as d:
            raw, js, again = (os.path.join(d, n) for n in ("p.bytes", "p.json", "p2.bytes"))
            with open(raw, "wb") as f:
                f.write(base64.b64encode(P.encode(PROFILE.PLAYER, fake_profile())))
            tool = lambda *a: subprocess.run([sys.executable, "-I", os.path.join(HERE, "profile.py"), *a], check=True, capture_output=True)
            tool("decode", raw, js)
            with open(js, encoding="utf-8") as f:
                self.assertFalse(PROFILE.SECRET & set(keys(json.load(f))))
            tool("decode", raw, js, "--keep-secrets"); tool("encode", js, again)
            self.assertFalse(PROFILE.SECRET & set(keys(P.decode(PROFILE.PLAYER, PROFILE.load(again)))))
            tool("encode", js, again, "--keep-secrets")
            self.assertEqual(PROFILE.load(again), PROFILE.load(raw))


@unittest.skipUnless(HAVE_FILES, "no game files in server-archive")
class WithGameFiles(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.main = M.read_table_file(os.path.join(LIVE, M.MAIN))
        cls.event = M.read_table_file(os.path.join(LIVE, M.EVENT))
        before = hashlib.md5(json.dumps(cls.main).encode()).digest()
        cls.out = M.build(LIVE, PACKED, M.resolve())
        M.edit_main(cls.main, M.resolve("solo"))
        assert hashlib.md5(json.dumps(cls.main).encode()).digest() == before, "editing must not touch the input"

    def decoded(self, name, out=None):
        return M.B.decode(gzip.decompress((out or self.out)["files/" + name]))

    def test_classic_changes_only_the_season_and_gdpr(self):
        self.assertEqual(diff(self.main, self.decoded(M.MAIN)), {("GameConstants", "EnableGDPR", ".BoolValue")} |
                         {("CustomMessage", name, "+") for name, _ in M.GIFTS})
        event = self.decoded(M.EVENT)
        season = event["AllBalancingData"][M.EVENTS + "PvPSeasonManagerBalancingData"]
        self.assertEqual(diff(self.event, event), {("PvPSeasonManager", "pvp_season_30", "+")} |
                         {("PvPSeasonManager", "pvp_season_%02d" % i, "-") for i in range(1, 30)})
        old = self.event["AllBalancingData"][M.EVENTS + "PvPSeasonManagerBalancingData"][-1]
        self.assertEqual(len(season), 1)
        self.assertEqual(set(leaves(old, season[0])), {".NameId", ".SeasonStartTimeStamp", ".SeasonEndTimeStamp"})
        self.assertEqual((season[0]["SeasonStartTimeStamp"], season[0]["SeasonEndTimeStamp"]), (1797796800, 1803844800))

    def test_each_setting_changes_only_what_it_says(self):
        c = lambda name, f=".FloatValue": {("GameConstants", name, f)}
        price = ".RequirementValue.Value"
        cases = {
            "arena_power_limit": (300, c("PvpMaxPowerlevelDiff")), "arena_promoted_players": (3, c("NumberOfPromotedPlayers")),
            "resource_respawn_hours": (10, c("TimeForResourceRespawn")), "resource_amount": (20, c("ResourceSpawnAmountPerNode")),
            "free_gacha_hours": (12, c("FreeGachaTimespan")), "lucky_coin_limit": (10000000, c("LimeGreenValue")),
            "arena_revive_cost": (1, c("ReviveBirdsPvpRequirement", price)), "battle_revive_cost": (1, c("ReviveBirdsRequirement", price)),
            "arena_unlock": ("pig_castle", {("ConditionalInventory", "unlock_pvp", ".DropRequirements[].NameId")}),
            "daily_login_calendar": ("monthly", {("DailyLoginGifts", "%d%02d" % ym, "+") for ym in M.login_months(1797796800)}),
        }
        loot = lambda item, pattern: {("LootTable", t["NameId"], ".LootTableEntries[].BaseValue")
                                      for t in self.main["AllBalancingData"][M.SHARED + "LootTableBalancingData"]
                                      if re.fullmatch(pattern, t["NameId"])
                                      and any(e["NameId"] == item and e.get("BaseValue") for e in t["LootTableEntries"])}
        table = lambda n: self.main["AllBalancingData"][M.SHARED + n + "BalancingData"]
        cases["arena_points_multiplier"] = (2, loot("pvp_points_standard", r"battle_pvp_0[1-7]"))
        cases["coin_multiplier"] = (2, loot("gold", r"loot_pig.*_defeated_gold"))
        cases["xp_multiplier"] = (2, loot("experience", r"loot_pig.*_defeated_exp") |
                                  {("Battle", b["NameId"], ".BonusLoot.experience") for b in table("Battle") if b.get("BonusLoot")})
        cases["arena_objective_multiplier"] = (2, {("PvPObjectives", o["NameId"], ".Reward") for o in table("PvPObjectives")})
        standard = next(x for x in table("DailyLoginGifts") if x["NameId"] == "standard")
        cases["daily_login_multiplier"] = (3, {("DailyLoginGifts", "standard", ".%s.gold" % d) for d in standard if re.fullmatch(r"Day\d+", d)})
        event_only = {"arena_season_start", "arena_season_count", "arena_turns", "arena_turn_hours", "arena_refresh_hour",
                      "arena_new_opponent_minutes", "bonus_event"}
        self.assertEqual(set(cases) | event_only, set(M.BY_KEY))
        classic = M.edit_main(self.main, M.resolve())
        for key, (value, want) in cases.items():
            with self.subTest(key):
                self.assertTrue(want)
                got = M.edit_main(self.main, M.resolve("classic", {key: value}))
                self.assertEqual(diff(classic, got), want)
        everything = M.edit_main(self.main, M.resolve("classic", {k: v for k, (v, _) in cases.items()}))
        self.assertEqual(M.B.decode(M.B.encode(everything)), everything)

        classic = M.edit_event(self.event, M.resolve())
        for key, value, field in (("arena_refresh_hour", 6, ".HourOfDayToRefreshEnergyAndObjectives"),
                                  ("arena_new_opponent_minutes", 5, ".TimeTillMatchmakingBattleRefreshes"),
                                  ("arena_turn_hours", 24, ".SeasonEndTimeStamp")):
            with self.subTest(key):
                got = M.edit_event(self.event, M.resolve("classic", {key: value}))
                self.assertEqual(diff(classic, got), {("PvPSeasonManager", "pvp_season_30", field)})

    def test_multipliers_are_exact(self):
        got = M.edit_main(self.main, M.resolve("classic", {"xp_multiplier": 2, "coin_multiplier": 2, "arena_points_multiplier": 2}))
        total = lambda d, pat, item: sum(e.get("BaseValue", 0) for t in d["AllBalancingData"][M.SHARED + "LootTableBalancingData"]
                                         if re.fullmatch(pat, t["NameId"]) for e in t["LootTableEntries"] if e["NameId"] == item)
        for pat, item in ((r"loot_pig.*_defeated_exp", "experience"), (r"loot_pig.*_defeated_gold", "gold"), (r"battle_pvp_\d\d", "pvp_points_standard")):
            self.assertGreater(total(self.main, pat, item), 0)
            self.assertEqual(total(got, pat, item), 2 * total(self.main, pat, item))

    def test_bonus_events(self):
        name = M.EVENTS + "BonusEventBalancingData"
        old = self.event["AllBalancingData"][name]
        for kind in [*M.BONUSES, "weekly_rotation"]:
            r = M.resolve("classic", {"bonus_event": kind, "arena_season_count": 2})
            plan = M.seasons(r)
            new = M.edit_event(self.event, r)["AllBalancingData"][name]
            self.assertEqual(new[:len(old)], old)
            added = new[len(old):]
            self.assertEqual((added[0]["StartDate"], added[-1]["EndDate"]), (plan[0]["start"], plan[-1]["end"]))
            self.assertTrue(all(a["EndDate"] == b["StartDate"] for a, b in zip(added, added[1:])))
            self.assertLess(max(x["EndDate"] for x in old), added[0]["StartDate"])
            self.assertEqual(len(added), 20 if kind == "weekly_rotation" else 1)
            for x in added:
                like = [o for o in old if o["BonusType"] == x["BonusType"]][-1]
                self.assertEqual(set(leaves(like, x)), {".NameId", ".StartDate", ".EndDate"})

    def test_login_calendars_are_complete(self):
        r = M.resolve("friends", {"daily_login_multiplier": 2})
        data = M.edit_main(self.main, r)["AllBalancingData"][M.SHARED + "DailyLoginGiftsBalancingData"]
        by = {x["NameId"]: x for x in data}
        self.assertEqual(len(by), len(data))
        months = list(M.login_months(M.seasons(r)[0]["start"]))
        self.assertEqual((months[0], months[-1], len(months)), ((2026, 12), (2028, 11), 24))
        for y, m in months:
            for d in range(1, M.calendar.monthrange(y, m)[1] + 1):
                self.assertTrue(by["%d%02d" % (y, m)]["Day%d" % d])
        self.assertEqual(by["202701"]["Day28"]["lucky_coin"], 2 * by["202001"]["Day28"]["lucky_coin"])

    def test_assets_match_and_copies_are_unchanged(self):
        assets = json.loads(self.out["assets.json"])
        self.assertEqual({"files/" + a["name"] for a in assets}, {n for n in self.out if n.startswith("files/")})
        for a in assets:
            b = self.out["files/" + a["name"]]
            self.assertEqual((a["md5"], a["size"]), (hashlib.md5(b).hexdigest(), len(b)))
            self.assertRegex(a["name"], r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,150}\.(bytes|txt|assetbundle|mp4)$")
        self.assertEqual(self.out["files/" + M.VERSION], b"3.0.1")
        for name in [n for n in M.COPIED if n != M.ENGLISH] + [M.VERSION]:
            self.assertEqual(self.out["files/" + name], M.read(os.path.join(LIVE, name)), name)
        for lang in M.LANGUAGES:
            self.assertIn("files/live_%s.bytes" % lang, self.out)
        for name in (M.MAIN, M.EVENT):
            self.assertEqual(self.out["files/" + name][4:8], b"\0\0\0\0")

    def test_gifts_fit_the_data(self):
        tables = self.decoded(M.MAIN)["AllBalancingData"]
        table = lambda n: tables[M.SHARED + n + "BalancingData"]
        loot = {x["NameId"] for x in table("LootTable")}
        known = {x["NameId"] for n, t in tables.items() if n.split(".")[-1].endswith("ItemBalancingData") for x in t}
        limit = next(x for x in table("GameConstants") if x["NameId"] == "LimeGreenValue")["FloatValue"]
        old, rows = table("CustomMessage")[0], [x for x in table("CustomMessage") if x["NameId"].startswith("gift_")]
        self.assertEqual({x["NameId"]: x["LootTableReward"] for x in rows}, dict(M.GIFTS))
        self.assertEqual({k for _, reward in M.GIFTS for k in reward}, {"gold", "lucky_coin", "friendship_essence", "shard"})
        for x in rows:
            self.assertLessEqual({k: x[k] for k in ("NPCNameId", "ButtonAtlasId", "ButtonSpriteNameId")}.items(), old.items())
            self.assertFalse(set(x["LootTableReward"]) & loot)       # else the game would roll that table
            self.assertLessEqual(set(x["LootTableReward"]), known)
            self.assertLess(x["LootTableReward"].get("lucky_coin", 0), limit)
        self.assertIn("bird_red", {x["NameId"] for x in table("Bird")})
        kind = "ABH.Shared.Models.SerializedLocalizedTexts"
        for lang in ["English"] + M.LANGUAGES:
            source = os.path.join(LIVE, M.ENGLISH) if lang == "English" else os.path.join(PACKED, lang + ".bytes")
            old, new = M.B.load(source), gzip.decompress(self.out["files/live_%s.bytes" % lang])
            self.assertTrue(new.startswith(old), lang)
            before, after = P.decode(kind, old)["Texts"], P.decode(kind, new)["Texts"]
            self.assertEqual(after, {**before, M.GIFT_TEXT_ID: M.GIFT_TEXT[lang]})

    def test_same_input_gives_same_output(self):
        self.assertEqual(M.build(LIVE, PACKED, M.resolve()), self.out)

    def test_bots(self):
        bots = json.loads(self.out["bots.json"])
        self.assertGreaterEqual(len(bots), 9)
        self.assertEqual((min(b["level"] for b in bots), max(b["level"] for b in bots)), (15, 80))
        self.assertEqual(len({b["id"] for b in bots}), len(bots)); self.assertEqual(len({b["name"] for b in bots}), len(bots))
        self.assertTrue({b["name"] for b in bots} <= set(M.NAMES))
        for b in bots:
            with self.subTest(b["name"]):
                self.assertEqual(set(b), {"id", "name", "level", "league", "encoding", "value"}); self.assertEqual(b["encoding"], "SDKv2")
                raw = base64.b64decode(b["value"], validate=True); o = P.decode(PROFILE.PUBLIC, raw)
                self.assertEqual(P.encode(PROFILE.PUBLIC, o), raw)
                self.assertEqual(PROFILE.check(o), [])
                self.assertEqual((o["Level"], o["League"], o["SocialPlayerName"], o["EventPlayerName"], o["SocialId"]),
                                 (b["level"], b["league"], b["name"], b["name"], ""))
                self.assertFalse(PERSONAL & set(keys(o)))

    def test_test_save(self):
        save = json.loads(self.out["testsave.json"])
        self.assertEqual((save["key"], save["encoding"]), ("privateprofile", "SDKv2"))
        o = P.decode(PROFILE.PLAYER, base64.b64decode(save["value"], validate=True))
        self.assertFalse((PERSONAL | M.SAVE_DROP) & set(keys(o)))
        self.assertEqual(set(o["SocialEnvironment"]), {"NameId", "LocationProgress"})
        self.assertIn("unlock_pvp", [i["NameId"] for i in o["Inventory"]["StoryItems"]])
        self.assertEqual(len(o["PvPBanner"]["Inventory"]["BannerItems"]), 3)
        self.assertLess(max(i["Value"] for i in o["Inventory"]["PlayerStats"] if i["NameId"] != "experience"), 50000)

    def test_seed_loads_twice_and_keeps_scores(self):
        with open(os.path.join(M.ROOT, "server", "migrations", "0001_init.sql"), encoding="utf-8") as f:
            schema = f.read()
        bots, sql = json.loads(self.out["bots.json"]), self.out["seed.sql"].decode()
        self.assertLess(max(map(len, sql.splitlines())), 100_000)      # D1 limit for one statement
        db = sqlite3.connect(":memory:"); db.execute("PRAGMA foreign_keys = ON"); db.executescript(schema); db.executescript(sql)
        db.execute("INSERT INTO accounts (id, kind, support_id, created) VALUES ('p', 'player', 'P', 0), ('old', 'bot', 'O', 0)")
        db.execute("INSERT INTO scores VALUES ('turn', ?, 5, 0)", (bots[0]["id"],))
        db.executescript(sql)
        self.assertEqual(db.execute("SELECT count(*) FROM scores").fetchone(), (1,))
        self.assertEqual(db.execute("SELECT id FROM accounts WHERE id IN ('p', 'old')").fetchall(), [("p",)])
        got = db.execute("SELECT a.id, a.name, a.level, s.encoding, s.value FROM accounts a JOIN storage s ON s.account_id = a.id "
                         "WHERE a.kind = 'bot' AND s.name = 'publicprofile' AND s.opponent_ok = 1").fetchall()
        self.assertEqual(sorted(got), sorted((b["id"], b["name"], b["level"], b["encoding"], b["value"]) for b in bots))
        db.close()

    def test_command_line_with_settings(self):
        with tempfile.TemporaryDirectory() as d:
            s, out = os.path.join(d, "s.json"), os.path.join(d, "out")
            with open(s, "w") as f:
                json.dump({"xp_multiplier": 3}, f)
            code, text = run("--preset", "solo", "--settings", s, "--out", out)
            self.assertEqual(code, 0, text)
            with open(os.path.join(out, "rules.json")) as f:
                rules = json.load(f)
            self.assertEqual(rules["settings"], M.resolve("solo", {"xp_multiplier": 3}))
            self.assertEqual(len(rules["seasons"]), 5)
            with open(os.path.join(out, "assets.json")) as f:
                for a in json.load(f):
                    self.assertEqual(hashlib.md5(M.read(os.path.join(out, "files", a["name"]))).hexdigest(), a["md5"])


if __name__ == "__main__":
    unittest.main()
