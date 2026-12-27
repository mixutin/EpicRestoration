#!/usr/bin/env python3
"""Decode and re-encode player profiles. Python standard library only.

  profile.py decode IN OUT.json [--public] [--keep-secrets]
  profile.py encode IN.json OUT [--public] [--binary]
  profile.py verify IN [...]    [--public]
  profile.py public IN OUT.json                 what the game itself would publish
  profile.py bot    IN OUT.json --name NAME [--level N] [--league N] [--seed N]
                                                arena opponent made from a full profile
  profile.py check  IN [...]                    static opponent checks on a public profile

IN may be raw protobuf or base64 text (the packed sample profiles are base64).
Token and login fields are removed unless --keep-secrets is given.
"""
import argparse, base64, binascii, copy, importlib.util, json, os, random, sys

_s = importlib.util.spec_from_file_location(
    "abe_proto", os.path.join(os.path.dirname(os.path.abspath(__file__)), "abe_proto.py"))
P = importlib.util.module_from_spec(_s); _s.loader.exec_module(P)
PLAYER, PUBLIC = "ABH.Shared.Models.PlayerData", "ABH.Shared.Models.PublicPlayerData"
SECRET = {"IdentityAccessToken", "UserToken", "RovioId", "IdPassword", "IdLoginEmail"}
MAX_LEVEL = 99                  # rows in the live ExperienceLevelBalancingData
MAX_MASTERY = 100               # rows in the live ExperienceMasteryBalancingData
MAX_LEAGUE = 6
TEAM = 3                        # birds in an arena team
GEAR = ("ClassItems", "MainHandItems", "OffHandItems")
GEAR_MARGIN = 2                 # IsCheating: item level may exceed the bird level by 2


def load(path):
    with open(path, "rb") as f:
        b = f.read()
    try:
        return base64.b64decode(b.strip(), validate=True)
    except (binascii.Error, ValueError):
        return b


def redact(o):
    if isinstance(o, dict):
        return {k: redact(v) for k, v in o.items() if k not in SECRET}
    return [redact(v) for v in o] if isinstance(o, list) else o


def to_public(p):
    """Same field mapping as PlayerData.GetPublicPlayerData (x86 0x179c944)."""
    s, m, inv = (p.get(k) or {} for k in ("SocialEnvironment", "PvpSeasonManager", "Inventory"))
    o = {
        "SocialId": "",
        "Inventory": {k: inv[k] for k in ("StoryItems", "PlayerStats") if k in inv},
        "Birds": p.get("Birds"), "ChronicleCave": p.get("ChronicleCave"),
        "LocationProgress": s.get("LocationProgress"), "LastSaveTime": p.get("LastSaveTimestamp"),
        "Level": p.get("Level"), "SocialPlayerName": s.get("SocialPlayerName"),
        "SocialAvatarUrl": s.get("SocialPictureUrl"), "EventPlayerName": s.get("EventPlayerName"),
        "Banner": p.get("PvPBanner"), "PvPIndices": p.get("SelectedPvPBirdIndices"),
        "PvPRank": m.get("CurrentRank"), "League": m.get("CurrentLeague"),
        "Trophy": p.get("PvPTrophy"), "WorldBoss": p.get("WorldBoss"),
        "RandomDecisionSeed": p.get("RandomDecisionSeed")}
    return copy.deepcopy({k: v for k, v in o.items() if v is not None})


def items(owner):
    inv = owner.get("Inventory") or {}
    for k in ("MainHandItems", "OffHandItems", "BannerItems"):
        yield from inv.get(k, [])


def ready(bird):
    return all((bird.get("Inventory") or {}).get(k) for k in GEAR)


def to_bot(p, name, level=None, league=None, seed=None):
    """level can only lower gear; class mastery and enchantment stay as they are."""
    o, rnd = to_public(p), random.Random(seed)
    level = o.get("Level", 1) if level is None else level
    if not 1 <= level <= MAX_LEVEL:
        raise ValueError("level must be from 1 to %d" % MAX_LEVEL)
    if league is not None and not 1 <= league <= MAX_LEAGUE:
        raise ValueError("league must be from 1 to %d" % MAX_LEAGUE)
    o["Level"] = level
    o["SocialPlayerName"] = o["EventPlayerName"] = name
    for k in ("SocialAvatarUrl", "WorldBoss", "PvPRank"):
        o.pop(k, None)
    if league is not None:
        o["League"] = league
    for owner in o.get("Birds", []) + ([o["Banner"]] if "Banner" in o else []):
        owner["Level"] = level
        owner.pop("IsUnavaliable", None)
        for it in items(owner):
            it["Level"] = min(it.get("Level", 1), level + GEAR_MARGIN)
    usable = [i for i, b in enumerate(o.get("Birds", [])) if ready(b)]
    if len(usable) < TEAM:
        raise ValueError("the profile has fewer than %d fully equipped birds" % TEAM)
    o["PvPIndices"] = sorted(rnd.sample(usable, TEAM))
    if not o.get("LocationProgress"):
        o["LocationProgress"] = {"World": 1}
    if not o["Inventory"]:
        o["Inventory"] = {"NameId": "player_inventory"}
    o["RandomDecisionSeed"] = P.f32(P.struct.pack("<f", rnd.random()))
    return o


def check(o):
    """Static part of ABHStorageHandler.isValid and PvPSeasonService.IsCheating.

    Enchantment limits and team power are not checked. If they are too high, the
    client rejects the opponent and makes its own; the faults below can crash it."""
    if "$raw" in o:
        return ["not a public profile"]
    e, birds, team = [], o.get("Birds") or [], o.get("PvPIndices") or []
    for k in ("Birds", "Inventory", "LocationProgress", "PvPIndices", "Banner"):
        if not o.get(k):
            e.append("missing " + k)
    if team and (len(team) != TEAM or len(set(team)) != TEAM):
        e.append("PvPIndices needs %d different birds" % TEAM)
    if o.get("Banner") and not (o["Banner"].get("Inventory") or {}).get("BannerItems"):
        e.append("banner has no BannerItems")
    for i in team:
        if not 0 <= i < len(birds):
            e.append("PvPIndices %d has no bird" % i); continue
        b = birds[i]; lv = b.get("Level", 0); name = b.get("NameId")
        if not 1 <= lv <= MAX_LEVEL:
            e.append("%s level is not from 1 to %d" % (name, MAX_LEVEL))
        for k in GEAR:
            if not (b.get("Inventory") or {}).get(k):
                e.append("%s has no %s" % (name, k))
        for it in (b.get("Inventory") or {}).get("ClassItems", []):
            if it.get("Level", 0) > MAX_MASTERY:
                e.append("%s: %s mastery above %d" % (name, it.get("NameId"), MAX_MASTERY))
        for it in items(b):
            if it.get("Level", 0) > lv + GEAR_MARGIN:
                e.append("%s: %s level %d too high for bird level %d" % (name, it.get("NameId"), it["Level"], lv))
    return e


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("cmd", choices=["decode", "encode", "verify", "public", "bot", "check"]); a.add_argument("files", nargs="+")
    a.add_argument("--public", action="store_true", help="the file is a PublicPlayerData")
    a.add_argument("--binary", action="store_true", help="write raw protobuf instead of base64")
    a.add_argument("--keep-secrets", action="store_true"); a.add_argument("--name", default="Bot")
    for k in ("--level", "--league", "--seed"):
        a.add_argument(k, type=int)
    a = a.parse_args(); T = PUBLIC if a.public else PLAYER
    if a.cmd not in ("verify", "check") and len(a.files) != 2:
        sys.exit("need IN and OUT")
    if a.cmd == "verify":
        bad = 0
        for f in a.files:
            b = load(f); o = json.loads(json.dumps(P.decode(T, b))); ok = P.encode(T, o) == b; bad += not ok
            print("%s %s: %d bytes, %d fields, raw fallbacks %d, unknown fields %d" % (
                "EXACT" if ok else "DIFFERENT", os.path.basename(f), len(b), len(o), P.count(o, "$raw"), P.count(o, "$unknown")))
        sys.exit(bool(bad))
    if a.cmd == "check":
        bad = 0
        for f in a.files:
            e = check(json.load(open(f, encoding="utf-8")) if f.endswith(".json") else P.decode(PUBLIC, load(f)))
            bad += bool(e); print(os.path.basename(f), "OK" if not e else "; ".join(e))
        sys.exit(bool(bad))
    if a.cmd == "encode":
        o = json.load(open(a.files[0], encoding="utf-8"))
        b = P.encode(T, o if a.keep_secrets else redact(o))
        open(a.files[1], "wb").write(b if a.binary else base64.b64encode(b)); return
    o = P.decode(T, load(a.files[0]))
    if "$raw" in o:
        sys.exit("cannot decode this file as %s" % T.split(".")[-1])
    if a.cmd == "public":
        o = to_public(o)
    elif a.cmd == "bot":
        try:
            o = to_bot(o, a.name, a.level, a.league, a.seed)
        except ValueError as err:
            sys.exit(str(err))
    if not a.keep_secrets:
        o = redact(o)
    json.dump(o, open(a.files[1], "w", encoding="utf-8", newline="\n"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
