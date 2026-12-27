#!/usr/bin/env python3
"""Build the server's game data from your own copy of the game files.
Python standard library only. No network access. server/README.md, part 1, says which files
you need and where they come from.

  make_data.py                                   classic rules, into game-files/server
  make_data.py --preset friends                  classic, friends or solo
  make_data.py --settings my.json                {"key": value}; wins over --preset
  make_data.py --list-settings                   every rule with its range, as JSON

Output:
  files/          the files the game downloads
  assets.json     [{"name", "md5", "size"}]
  bots.json       [{"id", "name", "level", "league", "encoding", "value"}], value = Base64 PublicPlayerData
  testsave.json   {"key", "encoding", "value"}, for DEV_SEED on a local server only
  rules.json      the rules used and the arena seasons they give
  seed.sql        loads the bots into the server database; safe to run again

The output belongs to the owner of the game. It must stay out of git, so this
program refuses to write anywhere in a git repository that is not ignored.
"""
import argparse, base64, calendar, copy, datetime, gzip, hashlib, importlib.util, json, os, re, subprocess, sys, uuid

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)


def tool(name):
    spec = importlib.util.spec_from_file_location("abe_" + name, os.path.join(HERE, name + ".py"))
    m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
    return m


B, PROFILE = tool("balancing"), tool("profile")
P = PROFILE.P

MAIN = "live_SerializedBalancingDataContainer_3.0.1.bytes"
EVENT = "live_SerializedEventBalancingDataContainer.bytes"
VERSION = "live_StoreVersionsFile.txt"
ENGLISH = "live_English.bytes"
COPIED = [ENGLISH, "live_shopiconatlasassetprovider.assetbundle",
          "live_alleventsassetprovider.assetbundle", "live_videoclipintro.mp4"]
# The game asks for live_<Language>.bytes. The packed copies are the only ones we have for these.
LANGUAGES = ["French", "German", "Italian", "Spanish", "Korean", "Russian", "Japanese",
             "Portuguese__Brazil_", "Chinese__Simplified_", "Chinese__Traditional_"]
SAMPLES = [("good", n) for n in ("15", "25", "35", "45", "55", "65", "70", "75")] + \
          [("normal", n) for n in ("15", "25", "35", "45", "55_fixed", "65", "75", "80")]
NAMES = ["Pebble", "Marlo", "Twiggs", "Saffron", "Bramble", "Quill", "Juniper", "Tango",
         "Mossy", "Clover", "Biscuit", "Ziggy", "Hazel", "Rocket", "Nimbus", "Captain Fig"]
TEST_SAVE = "profile_good_lvl75.bytes"
PACKED = [n + ".bytes" for n in LANGUAGES] + ["profile_%s_lvl%s.bytes" % s for s in SAMPLES]

# Gifts that the admin page can send. The game accepts only rows from its own data, so there is one per amount.
# Unclaimed gifts in a save look their row up by name: add rows, but never rename, change or remove one.
GIFT_AMOUNTS = (10, 50, 100, 500, 1000, 5000, 10000)
GIFTS = [("gift_%s_%d" % (item, n), {item: n}) for item in ("gold", "lucky_coin", "friendship_essence", "shard") for n in GIFT_AMOUNTS] + [
    ("gift_bundle_small", {"gold": 1000, "lucky_coin": 50, "friendship_essence": 50, "shard": 10}),
    ("gift_bundle_large", {"gold": 10000, "lucky_coin": 500, "friendship_essence": 500, "shard": 100})]
GIFT_TEXT_ID = "epicrest_gift"
GIFT_TEXT = {
    "English": "A gift from the host of this server!", "French": "Un cadeau de l'h\u00f4te de ce serveur !",
    "German": "Ein Geschenk vom Betreiber dieses Servers!", "Italian": "Un regalo dal gestore di questo server!",
    "Spanish": "\u00a1Un regalo del anfitri\u00f3n de este servidor!", "Korean": "\uc11c\ubc84 \uc6b4\uc601\uc790\uac00 \ubcf4\ub0b8 \uc120\ubb3c\uc785\ub2c8\ub2e4!",
    "Russian": "\u041f\u043e\u0434\u0430\u0440\u043e\u043a \u043e\u0442 \u0432\u043b\u0430\u0434\u0435\u043b\u044c\u0446\u0430 \u044d\u0442\u043e\u0433\u043e \u0441\u0435\u0440\u0432\u0435\u0440\u0430!", "Japanese": "\u3053\u306e\u30b5\u30fc\u30d0\u30fc\u306e\u7ba1\u7406\u8005\u304b\u3089\u306e\u8d08\u308a\u7269\u3067\u3059\uff01",
    "Portuguese__Brazil_": "Um presente do anfitri\u00e3o deste servidor!",
    "Chinese__Simplified_": "\u6765\u81ea\u670d\u52a1\u5668\u4e3b\u4eba\u7684\u793c\u7269\uff01", "Chinese__Traditional_": "\u4f86\u81ea\u4f3a\u670d\u5668\u4e3b\u4eba\u7684\u79ae\u7269\uff01"}
BOT_SPACE = uuid.UUID("5b7a3c52-0d1e-4c55-9a3b-2f6f6e1d8a90")

DAY, HOUR = 86400, 3600
SHARED, EVENTS = "ABH.Shared.BalancingData.", "ABH.Shared.Events.BalancingData."
BONUSES = {"arena_points": "ArenaPointBonus", "arena_shards": "ShardsForObjective",
           "dungeon": "DungeonBonus", "golden_pig_machine": "RainbowbarBonus"}
UNLOCKS = {"original": "hotspot_053_battleground", "desert_island": "hotspot_043_battleground",
           "cobalt_plateaus": "hotspot_018_battleground", "pig_castle": "hotspot_014_castle"}


class DataError(Exception):
    pass


# ---------------------------------------------------------------- settings

def _s(key, type_, default, lo_or_choices, hi, group, label, help_, table):
    d = {"key": key, "type": type_, "default": default}
    if type_ == "choice":
        d["choices"] = lo_or_choices
    elif type_ == "string":
        d["maxLength"] = hi
    else:
        d["min"], d["max"] = lo_or_choices, hi
    return {**d, "group": group, "label": label, "help": help_, "appliesTo": "data", "changes": table}


SETTINGS = [
    _s("arena_season_start", "string", "2026-12-20", None, 10, "Arena season", "First season starts",
       "Date as YYYY-MM-DD. The season starts at 20:00 UTC. It must be in the past, or the arena stays closed until then.",
       "PvPSeasonManager.SeasonStartTimeStamp"),
    _s("arena_season_count", "int", 1, 1, 40, "Arena season", "Number of seasons",
       "Seasons that follow each other. The arena closes after the last one, until you build new data.",
       "PvPSeasonManager rows"),
    _s("arena_turns", "int", 10, 1, 52, "Arena season", "Rounds per season",
       "Each round has its own leaderboard and reward. The original seasons had 10 to 14.",
       "PvPSeasonManager.SeasonTurnAmount"),
    _s("arena_turn_hours", "int", 168, 1, 336, "Arena season", "Length of a round (hours)",
       "168 hours is one week, as in the original.", "PvPSeasonManager.SeasonEndTimeStamp"),
    _s("arena_refresh_hour", "int", 20, 0, 23, "Arena season", "Daily refresh hour",
       "Hour of the day when arena energy and objectives are renewed.",
       "PvPSeasonManager.HourOfDayToRefreshEnergyAndObjectives"),
    _s("arena_new_opponent_minutes", "int", 20, 1, 1440, "Arena rules", "New opponent after (minutes)",
       "The game looks for another opponent after this time.", "PvPSeasonManager.TimeTillMatchmakingBattleRefreshes"),
    _s("arena_power_limit", "int", 150, 100, 1000, "Arena rules", "Opponent power limit",
       "Allows opponents up to (100 + this) / 200 times your own team power: 150 is 1.25 times, 300 is 2 times. "
       "Raise it so that friends of different levels can meet.", "GameConstants PvpMaxPowerlevelDiff.FloatValue"),
    _s("arena_promoted_players", "int", 5, 1, 24, "Arena rules", "Promoted players",
       "Everyone up to this rank moves up one league after a round.", "GameConstants NumberOfPromotedPlayers.FloatValue"),
    _s("arena_unlock", "choice", "original", list(UNLOCKS), None, "Arena rules", "Arena opens at",
       "Story place a player must reach. From latest to earliest: original, desert_island, cobalt_plateaus, pig_castle. "
       "An earlier place takes effect the next time the game starts.", "ConditionalInventory unlock_pvp.DropRequirements"),
    _s("arena_points_multiplier", "number", 1, 0.5, 10, "Arena rules", "Points per victory",
       "Multiplies the arena points on the reward wheel after a win.", "LootTable battle_pvp_01 to 07, pvp_points_standard"),
    _s("arena_objective_multiplier", "number", 1, 0.5, 10, "Arena rules", "Points per daily objective",
       "Multiplies the arena points for daily objectives.", "PvPObjectives.Reward, all rows"),
    _s("arena_revive_cost", "int", 15, 1, 1000, "Prices", "Revive in the arena (lucky coins)",
       "Price to bring your birds back during an arena battle.", "GameConstants ReviveBirdsPvpRequirement.Value"),
    _s("battle_revive_cost", "int", 10, 1, 1000, "Prices", "Revive in other battles (lucky coins)",
       "Price to bring all birds back.", "GameConstants ReviveBirdsRequirement.Value"),
    _s("xp_multiplier", "number", 1, 0.5, 10, "Rewards", "Experience",
       "Multiplies experience from defeated pigs and the fixed bonus of story battles.",
       "LootTable loot_pig*_defeated_exp and Battle.BonusLoot"),
    _s("coin_multiplier", "number", 1, 0.5, 10, "Rewards", "Coins from pigs",
       "Multiplies the coins that defeated pigs drop. Other coin rewards do not change.",
       "LootTable loot_pig*_defeated_gold"),
    _s("resource_respawn_hours", "int", 20, 1, 168, "Rewards", "Resources return after (hours)",
       "Waiting time before resource places on the map can be collected again.", "GameConstants TimeForResourceRespawn.FloatValue"),
    _s("resource_amount", "int", 10, 1, 100, "Rewards", "Resources per place",
       "How much one resource place gives.", "GameConstants ResourceSpawnAmountPerNode.FloatValue"),
    _s("free_gacha_hours", "int", 24, 1, 168, "Rewards", "Free pig machine use every (hours)",
       "Waiting time between free uses of the golden pig machine.", "GameConstants FreeGachaTimespan.FloatValue"),
    _s("daily_login_calendar", "choice", "standard", ["standard", "monthly"], None, "Rewards", "Daily gifts",
       "standard: only coins, as the game does for months without a calendar. "
       "monthly: repeats the varied 2020 calendars for two years from the season start.", "DailyLoginGifts rows YYYYMM"),
    _s("daily_login_multiplier", "int", 1, 1, 10, "Rewards", "Daily gift amount",
       "Multiplies coins, lucky coins and friendship essence in the daily gifts.",
       "DailyLoginGifts standard and the added months"),
    _s("bonus_event", "choice", "none", ["none", *BONUSES, "weekly_rotation"], None, "Events", "Bonus event",
       "A bonus that runs during all arena seasons. arena_points: double arena points from battles. arena_shards: 5 shards "
       "for completing all arena objectives. dungeon: double coins from dungeon reward wheels. golden_pig_machine: the rainbow bar "
       "fills twice as fast. weekly_rotation: one after the other.",
       "BonusEvent, added rows"),
    _s("lucky_coin_limit", "int", 50000, 50000, 10000000, "Limits", "Lucky coin safety limit",
       "When the game starts with this many lucky coins, it can treat the player as a cheater and take away currencies. "
       "Raise it before you give out large amounts.", "GameConstants LimeGreenValue.FloatValue"),
]
BY_KEY = {s["key"]: s for s in SETTINGS}
PRESETS = {
    "classic": {},
    "friends": {"arena_season_count": 5, "arena_power_limit": 300, "daily_login_calendar": "monthly",
                "bonus_event": "weekly_rotation", "lucky_coin_limit": 1000000},
    "solo": {"arena_season_count": 5, "arena_unlock": "cobalt_plateaus", "xp_multiplier": 2, "coin_multiplier": 2,
             "resource_respawn_hours": 10, "daily_login_calendar": "monthly", "bonus_event": "weekly_rotation",
             "lucky_coin_limit": 1000000},
}


def season_start(text):
    if not isinstance(text, str) or not re.fullmatch(r"\d{4}-\d\d-\d\d", text):
        raise DataError("arena_season_start must look like 2026-12-20")
    try:
        d = datetime.datetime.strptime(text, "%Y-%m-%d").replace(hour=20, tzinfo=datetime.timezone.utc)
    except ValueError:
        raise DataError("arena_season_start is not a real date") from None
    if not 2021 <= d.year <= 2035:
        raise DataError("arena_season_start must be from 2021 to 2035")
    return int(d.timestamp())


def resolve(preset="classic", changes=None):
    if preset not in PRESETS:
        raise DataError("unknown preset: %s" % preset)
    if not isinstance(changes or {}, dict):
        raise DataError("the settings file must hold one JSON object")
    out = {s["key"]: s["default"] for s in SETTINGS}
    for key, v in [*PRESETS[preset].items(), *(changes or {}).items()]:
        s = BY_KEY.get(key)
        if not s:
            raise DataError("unknown game data setting: %s" % key)
        if s["type"] == "choice":
            if v not in s["choices"]:
                raise DataError("%s must be one of %s" % (key, ", ".join(s["choices"])))
        elif s["type"] != "string":
            whole = isinstance(v, int) or isinstance(v, float) and v.is_integer()
            if isinstance(v, bool) or not isinstance(v, (int, float)) or s["type"] == "int" and not whole:
                raise DataError("%s must be a %s" % (key, "whole number" if s["type"] == "int" else "number"))
            if not s["min"] <= v <= s["max"]:
                raise DataError("%s must be from %s to %s" % (key, s["min"], s["max"]))
            v = int(v) if whole else v
        out[key] = v
    if seasons(out)[-1]["end"] > 0x7FFFFFFF:
        raise DataError("the last season must end before 2038")
    return out


def seasons(r):
    t, length = season_start(r["arena_season_start"]), r["arena_turns"] * r["arena_turn_hours"] * HOUR
    return [{"id": "pvp_season_%d" % (30 + i), "start": t + i * length, "end": t + (i + 1) * length,
             "turns": r["arena_turns"]} for i in range(r["arena_season_count"])]


# ---------------------------------------------------------------- balancing edits

def rows(data, name):
    try:
        return data["AllBalancingData"][name]
    except KeyError:
        raise DataError("table is missing: " + name) from None


def row(data, name, name_id):
    found = [x for x in rows(data, name) if x.get("NameId") == name_id]
    if len(found) != 1:
        raise DataError("expected one row %s in %s, found %d" % (name_id, name, len(found)))
    return found[0]


def scaled(n, factor):
    """Zero stays zero, and a reward never disappears by rounding."""
    return max(1, int(n * factor + 0.5)) if n else n


def scale_loot(data, pattern, item, factor):
    tables = [t for t in rows(data, SHARED + "LootTableBalancingData") if re.fullmatch(pattern, t["NameId"])]
    if not tables:
        raise DataError("no loot table matches " + pattern)
    for e in (e for t in tables for e in t["LootTableEntries"]):
        if e["NameId"] == item and e.get("BaseValue"):
            e["BaseValue"] = scaled(e["BaseValue"], factor)


def login_months(start):
    d = datetime.datetime.fromtimestamp(start, datetime.timezone.utc)
    for i in range(24):
        y, m = divmod(d.year * 12 + d.month - 1 + i, 12)
        yield y, m + 1


def private_copy(data, *names):
    """Only the named tables may be edited; the others are shared with the input."""
    tables = dict(data["AllBalancingData"])
    tables.update({n: copy.deepcopy(rows(data, n)) for n in names})
    return {**data, "AllBalancingData": tables}


def edit_main(data, r):
    data = private_copy(data, *(SHARED + n + "BalancingData" for n in (
        "GameConstants", "LootTable", "Battle", "PvPObjectives", "ConditionalInventory", "DailyLoginGifts", "CustomMessage")))
    const = lambda name: row(data, SHARED + "GameConstantsBalancingData", name)
    const("EnableGDPR")["BoolValue"] = False
    for name in ("ActivateArenaSunset", "ActivateShopSunset"):      # the game reads both without a null check
        if const(name).get("BoolValue"):
            raise DataError(name + " is switched on in the input")

    messages = rows(data, SHARED + "CustomMessageBalancingData")
    if {x["NameId"] for x in messages} & {name for name, _ in GIFTS}:
        raise DataError("the input holds the added gifts already. Use the original file")
    messages += [{"NameId": name, "NPCNameId": "npc_friend_eagle", "LocaId": GIFT_TEXT_ID, "LootTableReward": dict(reward),
                  "ButtonAtlasId": "ShopAndSocialElements", "ButtonSpriteNameId": "SocialReward", "URLToOpen": "",
                  "AddMessageRequirements": [{"RequirementType": "HaveBird", "NameId": "bird_red", "Value": 1.0}]}
                 for name, reward in GIFTS]

    changed = {k for k, v in r.items() if v != BY_KEY[k]["default"]}
    for key, name, unit in (("arena_power_limit", "PvpMaxPowerlevelDiff", 1),
                            ("arena_promoted_players", "NumberOfPromotedPlayers", 1),
                            ("resource_respawn_hours", "TimeForResourceRespawn", HOUR),
                            ("resource_amount", "ResourceSpawnAmountPerNode", 1),
                            ("free_gacha_hours", "FreeGachaTimespan", HOUR),
                            ("lucky_coin_limit", "LimeGreenValue", 1)):
        if key in changed:
            const(name)["FloatValue"] = float(r[key] * unit)
    for key, name in (("arena_revive_cost", "ReviveBirdsPvpRequirement"), ("battle_revive_cost", "ReviveBirdsRequirement")):
        if key in changed:
            const(name)["RequirementValue"]["Value"] = float(r[key])
    if "arena_unlock" in changed:
        row(data, SHARED + "HotspotBalancingData", UNLOCKS[r["arena_unlock"]])
        need = [q for q in row(data, SHARED + "ConditionalInventoryBalancingData", "unlock_pvp")["DropRequirements"]
                if q["RequirementType"] == "HaveUnlockedHotpsot"]
        if len(need) != 1:
            raise DataError("unlock_pvp has an unexpected requirement list")
        need[0]["NameId"] = UNLOCKS[r["arena_unlock"]]
    if "arena_points_multiplier" in changed:
        scale_loot(data, r"battle_pvp_\d\d", "pvp_points_standard", r["arena_points_multiplier"])
    if "arena_objective_multiplier" in changed:
        for x in rows(data, SHARED + "PvPObjectivesBalancingData"):
            x["Reward"] = scaled(x["Reward"], r["arena_objective_multiplier"])
    if "xp_multiplier" in changed:
        scale_loot(data, r"loot_pig.*_defeated_exp", "experience", r["xp_multiplier"])
        for x in rows(data, SHARED + "BattleBalancingData"):
            if (x.get("BonusLoot") or {}).get("experience"):
                x["BonusLoot"]["experience"] = scaled(x["BonusLoot"]["experience"], r["xp_multiplier"])
    if "coin_multiplier" in changed:
        scale_loot(data, r"loot_pig.*_defeated_gold", "gold", r["coin_multiplier"])

    gifts = SHARED + "DailyLoginGiftsBalancingData"
    used = [row(data, gifts, "standard")]
    if r["daily_login_calendar"] == "monthly":
        have = {x["NameId"] for x in rows(data, gifts)}
        for y, m in login_months(season_start(r["arena_season_start"])):
            name = "%d%02d" % (y, m)
            if name in have:
                continue
            days = calendar.monthrange(y, m)[1]
            source = row(data, gifts, "2020%02d" % m)
            if "Day%d" % days not in source:                          # February 2020 has only 28 gifts
                source = row(data, gifts, "202001")
            new = {**copy.deepcopy(source), "NameId": name}
            rows(data, gifts).append(new); used.append(new)
    if "daily_login_multiplier" in changed:
        for gift in (v for x in used for k, v in x.items() if re.fullmatch(r"Day\d+", k)):
            for item in ("gold", "lucky_coin", "friendship_essence"):
                if item in gift:
                    gift[item] *= r["daily_login_multiplier"]
    return data


def edit_event(data, r):
    name, plan = EVENTS + "PvPSeasonManagerBalancingData", seasons(r)
    data = private_copy(data, name, EVENTS + "BonusEventBalancingData")
    base = row(data, name, "pvp_season_29")
    # Old seasons go away: until the server time arrives the arena clock says 1970,
    # and the game then picks the first season that starts in the future.
    data["AllBalancingData"][name] = [{
        **copy.deepcopy(base), "NameId": s["id"], "SeasonStartTimeStamp": s["start"], "SeasonEndTimeStamp": s["end"],
        "SeasonTurnAmount": s["turns"], "HourOfDayToRefreshEnergyAndObjectives": r["arena_refresh_hour"],
        "TimeTillMatchmakingBattleRefreshes": r["arena_new_opponent_minutes"] * 60} for s in plan]
    if r["bonus_event"] != "none":
        table = rows(data, EVENTS + "BonusEventBalancingData")
        kinds = list(BONUSES) if r["bonus_event"] == "weekly_rotation" else [r["bonus_event"]]
        source = {k: [x for x in table if x["BonusType"] == BONUSES[k]][-1] for k in kinds}
        start, end = plan[0]["start"], plan[-1]["end"]
        step = 7 * DAY if len(kinds) > 1 else end - start
        for i, t in enumerate(range(start, end, step)):
            table.append({**copy.deepcopy(source[kinds[i % len(kinds)]]), "NameId": "epicrestoration_bonus_%03d" % (i + 1),
                          "StartDate": t, "EndDate": min(t + step, end)})
    return data


# ---------------------------------------------------------------- profiles

def cap_items(o, limit=50000, value=1000):
    """The samples hold about 195 million of each currency, far above the game's own cheat limit."""
    for items in (o.get("Inventory") or {}).values():
        for it in items if isinstance(items, list) else []:
            if it.get("Value", 0) >= limit and it.get("NameId") != "experience":
                it["Value"] = value


def load_profile(folder, name):
    o = P.decode(PROFILE.PLAYER, PROFILE.load(os.path.join(folder, name)))
    if "$raw" in o:
        raise DataError("cannot decode " + name)
    return o


def pack(type_, o):
    return base64.b64encode(P.encode(type_, o)).decode()


def make_bots(folder):
    out = []
    for i, ((kind, lvl), name) in enumerate(zip(SAMPLES, NAMES)):
        o = load_profile(folder, "profile_%s_lvl%s.bytes" % (kind, lvl))
        level = o["Level"]
        league = min(PROFILE.MAX_LEAGUE, 1 + (level - 15) // 12)
        o = PROFILE.redact(PROFILE.to_bot(o, name, league=league, seed=i + 1))
        cap_items(o)
        faults = PROFILE.check(o)
        if faults:
            raise DataError("bot %s: %s" % (name, "; ".join(faults)))
        out.append({"id": str(uuid.uuid5(BOT_SPACE, name)), "name": name, "level": level, "league": league,
                    "encoding": "SDKv2", "value": pack(PROFILE.PUBLIC, o)})
    return sorted(out, key=lambda b: (b["level"], b["name"]))


# Everything that names a person, a device or a purchase, and the old season and event.
SAVE_DROP = {"DeviceName", "SkynestAnalyticsSessionId", "RovioIdRegisterOnce", "SalesHistory", "TotalDollarsSpent",
             "TimeStampOfLastPurchase", "TimeStampOfLastStickyPurchase", "ChainPurchaseHistory", "HardCurrencySpent",
             "OffersPurchased", "CachedLootFromPurchase", "IsUserConverted", "CurrentEventManager",
             "LastFinishedEventManager", "PvpSeasonManager", "PvpObjectives", "WorldBoss",
             "WorldBossPlayersAttacksTimestamps", "m_CachedSeasonName"}


def make_test_save(folder):
    o = PROFILE.redact(load_profile(folder, TEST_SAVE))
    o = {k: v for k, v in o.items() if k not in SAVE_DROP}
    social = o.get("SocialEnvironment") or {}
    o["SocialEnvironment"] = {k: social[k] for k in ("NameId", "LocationProgress") if k in social}
    cap_items(o)
    story = {i["NameId"] for i in o["Inventory"].get("StoryItems", [])}
    if "unlock_pvp" not in story or not o.get("PvPBanner"):
        raise DataError(TEST_SAVE + " has no arena item or banner")
    return {"key": "privateprofile", "encoding": "SDKv2", "value": pack(PROFILE.PLAYER, o)}


# ---------------------------------------------------------------- output

def quote(v):
    return str(v) if isinstance(v, int) else "'" + v.replace("'", "''") + "'"


def seed_sql(bots, now):
    """Bot IDs never change, so existing scores and leaderboards keep working."""
    ids = ", ".join(quote(b["id"]) for b in bots)
    out = ["-- Made by tools/make_data.py. Holds game data: do not commit.",
           "DELETE FROM accounts WHERE kind = 'bot' AND id NOT IN (%s);" % ids]
    for b in bots:
        out.append("INSERT INTO accounts (id, kind, support_id, name, level, created) VALUES (%s) "
                   "ON CONFLICT (id) DO UPDATE SET name = excluded.name, level = excluded.level;"
                   % ", ".join(map(quote, (b["id"], "bot", "BOT-" + b["id"][:8].upper(), b["name"], b["level"], now))))
        out.append("INSERT INTO storage (account_id, key, name, value, encoding, hash, opponent_ok, updated) VALUES (%s) "
                   "ON CONFLICT (account_id, key) DO UPDATE SET value = excluded.value, encoding = excluded.encoding, "
                   "hash = excluded.hash, opponent_ok = excluded.opponent_ok, updated = excluded.updated;"
                   % ", ".join(map(quote, (b["id"], "publicprofile", "publicprofile", b["value"], b["encoding"],
                                           hashlib.md5(b["value"].encode()).hexdigest(), 1, now))))
    return "\n".join(out) + "\n"


def git(folder, *args):
    try:
        return subprocess.run(["git", "-C", folder, *args], capture_output=True, text=True)
    except OSError:
        raise DataError("git is needed to check that the output folder is not tracked") from None


def guard_output(out, inputs):
    out = os.path.realpath(out)
    for i in map(os.path.realpath, inputs):
        a, b = os.path.normcase(out) + os.sep, os.path.normcase(i) + os.sep
        if a.startswith(b) or b.startswith(a):
            raise DataError("the output folder overlaps an input folder")
    near = out
    while not os.path.isdir(near):
        near = os.path.dirname(near)
    top = near                                                       # find .git without trusting git's exit code
    while not os.path.exists(os.path.join(top, ".git")):
        if os.path.dirname(top) == top:
            return out
        top = os.path.dirname(top)
    for name in ("", "bots.json", "seed.sql", os.path.join("files", MAIN), os.path.join("files", "live_videoclipintro.mp4")):
        if git(top, "check-ignore", "-q", "--no-index", "--", os.path.join(out, name)).returncode != 0:
            raise DataError("refusing to write to %s: git does not ignore it. Use a folder under game-files/" % out)
    if git(top, "ls-files", "--", out).stdout.strip():
        raise DataError("refusing to write to %s: it holds files tracked by git" % out)
    return out


def need(folder, name):
    path = os.path.join(folder, name)
    if not os.path.isfile(path):
        raise DataError("missing input file: %s\nserver/README.md, part 1, says where to get it" % path)
    return path


def read(path):
    with open(path, "rb") as f:
        return f.read()


def read_table_file(path):
    raw = B.load(path); data = B.decode(raw)
    if B.encode(data) != raw:
        raise DataError("cannot read this file without loss: " + path)
    return data


def add_gift_text(raw, language):
    """Adds one text to a language file. The rest stays as it was, byte for byte."""
    text = "ABH.Shared.Models.SerializedLocalizedTexts"
    if raw[:2] == b"\x1f\x8b":
        raw = gzip.decompress(raw)
    old = P.decode(text, raw)
    if old["LanguageId"] != language or GIFT_TEXT_ID in old["Texts"]:
        raise DataError("this is not the original %s file" % language)
    return gzip.compress(raw + P.encode(text, {"Texts": {GIFT_TEXT_ID: GIFT_TEXT[language]}}), 9, mtime=0)


def build(live, packed, rules):
    """Everything as bytes in memory: {relative path: bytes}."""
    zipped = lambda data: gzip.compress(B.encode(data), 9, mtime=0)
    files = {MAIN: zipped(edit_main(read_table_file(need(live, MAIN)), rules)),
             EVENT: zipped(edit_event(read_table_file(need(live, EVENT)), rules)),
             VERSION: b"3.0.1"}
    for name in COPIED:
        files[name] = read(need(live, name))
    for lang in LANGUAGES:
        files["live_%s.bytes" % lang] = add_gift_text(read(need(packed, lang + ".bytes")), lang)
    files[ENGLISH] = add_gift_text(files[ENGLISH], "English")
    assets = [{"name": n, "md5": hashlib.md5(files[n]).hexdigest(), "size": len(files[n])} for n in sorted(files)]
    plan, bots = seasons(rules), make_bots(packed)
    text = lambda o: (json.dumps(o, ensure_ascii=False, indent=1) + "\n").encode()
    out = {"files/" + n: b for n, b in files.items()}
    out.update({"assets.json": text(assets), "bots.json": text(bots), "testsave.json": text(make_test_save(packed)),
                "rules.json": text({"settings": rules, "seasons": plan}),
                "seed.sql": seed_sql(bots, plan[0]["start"]).encode()})
    return out


def write(out, result):
    old = os.path.join(out, "assets.json")
    if os.path.isfile(old):
        for a in json.loads(read(old)):                              # files from an earlier run that are no longer made
            name = a["name"]
            if name == os.path.basename(name) and "files/" + name not in result and os.path.isfile(os.path.join(out, "files", name)):
                os.remove(os.path.join(out, "files", name))
    for rel in sorted(result, key=lambda r: (not r.startswith("files/"), r)):    # the lists come after the files
        path = os.path.join(out, *rel.split("/"))
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path + ".new", "wb") as f:
            f.write(result[rel])
        os.replace(path + ".new", path)


def main(argv=None):
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("--live", default=os.path.join(ROOT, "server-archive", "live-from-rovio"), help="files saved from the original server")
    a.add_argument("--packed", default=os.path.join(ROOT, "server-archive", "packed-in-game"), help="files unpacked from the game")
    a.add_argument("--out", default=os.path.join(ROOT, "game-files", "server"))
    a.add_argument("--preset", default="classic", choices=list(PRESETS))
    a.add_argument("--settings", help="JSON file with the rules to change")
    a.add_argument("--list-settings", action="store_true")
    a = a.parse_args(argv)
    if a.list_settings:
        print(json.dumps({"settings": SETTINGS, "presets": PRESETS}, indent=1)); return 0
    try:
        changes = {}
        if a.settings:
            try:
                changes = json.loads(read(a.settings).decode("utf-8-sig"))
            except (OSError, ValueError) as e:
                raise DataError("cannot read the settings file: %s" % e) from None
        rules = resolve(a.preset, changes)
        out = guard_output(a.out, [a.live, a.packed])
        result = build(a.live, a.packed, rules)
        write(out, result)
    except DataError as e:
        print("make_data: %s" % e, file=sys.stderr); return 1
    plan = seasons(rules)
    day = lambda t: datetime.datetime.fromtimestamp(t, datetime.timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    print("Wrote %d files, %.1f MB, to %s" % (len(result), sum(map(len, result.values())) / 1e6, out))
    print("Arena: %d season(s), %s to %s" % (len(plan), day(plan[0]["start"]), day(plan[-1]["end"])))
    if not plan[0]["start"] <= datetime.datetime.now(datetime.timezone.utc).timestamp() < plan[-1]["end"]:
        print("Warning: no season is running today, so the arena is closed. Change arena_season_start.", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
