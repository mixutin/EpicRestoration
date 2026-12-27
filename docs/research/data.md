---
title: Data formats
description: Balancing files, asset checks, player profiles and arena opponents in client 3.0.27463.4821.
---

# Data formats

Static analysis only; nothing here was run in the game. Addresses are x86
`libil2cpp.so` unless marked **RCS** (x86 `libRCSSDK.so`). "Inferred" marks
anything not read directly from code or data.

## Tools

All in `tools/`, Python standard library only.

| File | Purpose |
| --- | --- |
| `abe_schema.json` | 136 message types, 1201 fields and their enums, from the `[ProtoMember]` attributes. Can be reused by the TypeScript server |
| `abe_proto.py` | Codec driven by the schema |
| `balancing.py` | `decode`, `encode`, `verify`, `tables` |
| `profile.py` | `decode`, `encode`, `verify`, `public`, `bot`, `check` |

`profile.py` replaces `IdentityAccessToken`, `UserToken`, `RovioId`,
`IdLoginEmail` and `IdPassword` with a placeholder unless `--keep-secrets` is given.

### Round-trip results

decode -> JSON text -> encode, compared with the uncompressed protobuf:

| Input | Bytes | Tables | Rows | Result |
| --- | --- | --- | --- | --- |
| live balancing 3.0.1 | 3,282,987 | 51 | 14,655 | byte-exact |
| live event balancing | 91,700 | 5 | 600 | byte-exact |
| packed balancing | 3,228,854 | 51 | 14,551 | byte-exact |
| packed event balancing | 77,160 | 5 | 505 | byte-exact |
| 16 packed sample profiles | 18,383 to 46,503 | - | - | byte-exact, all 16 |

No unknown fields and no raw fallbacks occurred. The **gzip** layer is not
byte-identical after re-encoding (278,270 vs 285,668 bytes for the main file);
its content is. The hash must therefore be computed over the new file.

## Balancing container

`Chimera.Library.Components.Models.SerializedBalancingDataContainer`

| Tag | Field | Type |
| --- | --- | --- |
| 1 | AllBalancingData | map: 1 = full type name, 2 = table bytes |
| 2 | Version | string, `0001` in both live files |

Table bytes are a message with repeated field 1, one entry per row. The row type
is the map key, for example `ABH.Shared.BalancingData.PigBalancingData`.

Encoding rules (confirmed by the exact round trips):

- Fields are written in tag order. Zero values are usually left out.
- Lists are repeated and **not packed**, including `List<int>`.
- `int`, `long` and enums are plain varints, negatives take 10 bytes. `float` is fixed32.
- Dictionaries are repeated messages with 1 = key, 2 = value. A list value repeats tag 2.
- `DateTime` is protobuf-net `bcl.DateTime`: 1 = zigzag value, 2 = scale.
- Derived types (`[ProtoInclude]`) are written from the root type: the subtype
  message comes first under its include tag, then the base fields.
  `BasicShopOfferBalancingData` uses 50 Buyable, 70 Premium, 90 Gacha.

The event file holds `BonusEventBalancingData`, `EventBalancingData`,
`EventManagerBalancingData`, `EventPlacementBalancingData` and
`PvPSeasonManagerBalancingData`. Schedules are Unix seconds in
`EventTeaserStartTimeStamp`, `EventStartTimeStamp`, `EventEndTimeStamp`,
`SeasonStartTimeStamp` and `SeasonEndTimeStamp`; `BonusEventBalancingData` uses
`StartDate` and `EndDate`. Editing season dates and re-encoding was tested.

## How a file reaches the game

### Names

`<group>` comes from `GetTargetBuildGroup` 0x1087f38 (`live` in the captured files).

| File | Built at |
| --- | --- |
| `<group>_SerializedBalancingDataContainer_<StoreVersion>.bytes` | 0x1087c99 |
| `<group>_SerializedEventBalancingDataContainer.bytes` (no version) | 0x1088265 |
| `<group>_StoreVersionsFile.txt` | 0xda0e75 |
| `<group>_<Language>.bytes`, `_shopiconatlasassetprovider.assetbundle`, `_videoclipintro.mp4`, font bundle if needed | 0xdc2dc9 |

Order in `Hatch2_ContinueWithAssetLoading` (0xdcc691 onward): balancing, store
version check, then the remaining assets.

### Listing entry and checks (RCS)

`JsonAssetsParser::toAssetInfo` 0x8ab660 reads the array `assets`;
`toFailedAssets` 0x8aad00 reads the string array `failedAssets`.

| JSON key | Rule |
| --- | --- |
| `name` | must not be empty |
| `cdnURL` or `url` | `cdnURL` is used if present, otherwise `url`; must not be empty |
| `hash` | must not be empty; MD5 of the file as served |
| `size` | integer, exact byte count as served |

- `LoadAssetFromBeginning::saveHashWhenAssetIsComplete` 0xcc3bc0 compares the
  size first, then the MD5 (`Checksum::calculate` 0x8ad480). Either mismatch throws.
- `AssetsImpl::hasValidLocalCopy` 0x87d0c0 skips the download when the stored
  hash equals the server hash and the local size equals `size`.
- Stored hashes are kept in the SDK's `SecureStorage` (`Checksum::get` 0x8acb80).
- The comparison is a string compare. Use lowercase hex (inferred from the
  recorded listing in `asset-service.md`; the case produced by the client was not checked).

MD5 is over the **gzipped** file, because the SDK stores the download unchanged
(the backup's cached files still have gzip headers). Do not let Cloudflare add
or strip `Content-Encoding` on these files.

No signature check on balancing files was found in the paths read here.

### Decompression

`DIContainerBalancing.Init` 0x10883e5 and `FinishWithEventBalancingInit` 0x108a4f7:

1. Look up `AssetInfo.FilePath` and read the file if it exists.
2. Otherwise load `SerializedBalancingData/<name>` from the packed resources.
3. `DecompressIfNecessary` 0x1354dd5 tries gzip. If that throws and the lowercased
   message contains a specific text, it returns the input unchanged (jump at
   0x1354eb1); any other exception is rethrown. The text was not matched to the
   "bad gzip header" case.
4. Deserialize with the precompiled protobuf serializer.

So gzip is the safe choice. Plain protobuf probably works too (needs a runtime test).

### `.gz.enc` files

`TryDecrypt` 0x108942f uses 3DES (`DESEDE/CBC/PKCS7PADDING`), with the key from
`DIContainerConfig.get_Key` 0x1089a71 and the IV set in `GetEncryptionService`
0x1089922. **It has no direct callers**, and `Init` contains no decrypt call. The
packed `.gz.enc` files look like unused leftovers. They were not decrypted. A
server does not need to produce them.

### Asset bundle CRC map

`assetbundlecrcmap` (tab-separated name and CRC) has 44 entries, all with the
prefix `dev_`, and none for balancing. Whether it affects `live_` bundles was
not determined (`AssetBundleCrcChecker` 0xe4df52, 0xe4e370).

### Store version

`ParseFileAndCheckVersion` 0xda17cd (arm 0xe3441c) reads the file as UTF-8 and
parses `major.minor.revision[.build]`. It compares with the local `StoreVersion`,
or `FullVersion` if that is empty. If the local version is older, the client opens
the store dialog (0xdc5be8). Serve exactly `3.0.1`, without a trailing newline.

### Reload while running

`ReloadBalancingIfneeded` 0xf6eadd is called from `CheckforRestartApp`. It
requests the two balancing files, shop icons and language file again, and runs
its callback only when a known balancing checksum has changed (0xf703b4). New
event data therefore reaches a client through a new `hash`.

## Player profile

Stored through the Rovio storage service as **base64 of protobuf**
(`StringSerializerProtoBufPrecompiledImpl`, chosen in 0x108c35c). The packed
samples use the same form.

| Storage key | Type | Written by | Read by |
| --- | --- | --- | --- |
| `privateprofile` | `PlayerData` | `PushProfile` 0x10cc6b3 | `GetPrivateProfile` 0x10cd084 |
| `publicprofile` | `PublicPlayerData` | `PushPublicProfile` 0x10cc45f | `GetPublicPlayerDatas` 0x10cba38 |

- The public read takes a list of account IDs and expects a map of account ID to value.
- `ClientVersion` is set to `StoreVersion` before a push. A profile from a newer
  client is detected at 0x10cdc07, so the server should not alter that field.
- `PlayerData` has tags 1 to 144 without 89. The full list is in `abe_schema.json`.
  Main ones: 2 Level, 3 World, 4 Inventory, 5 Birds, 23 SocialEnvironment,
  58 PvPBanner, 59 PvpSeasonManager, 60 PvpObjectives, 61 SelectedPvPBirdIndices, 70 PvPTrophy.
- **Sensitive fields:** 22 IdentityAccessToken, 26 UserToken, 140 RovioId, and in
  SocialEnvironment `IdLoginEmail` and `IdPassword`. The server should treat the
  private profile as opaque and never log it.

## Arena opponents: PublicPlayerData

The generated writer at 0x3f8d6c has 17 field headers. The 15 whose arguments
were read match tags 1 to 15 and the expected wire types.

| Tag | Field | Type | Source in `GetPublicPlayerData` 0x179c944 |
| --- | --- | --- | --- |
| 1 | SocialId | string | empty string |
| 2 | Inventory | InventoryData | new object with only StoryItems and PlayerStats |
| 3 | Birds | List BirdData | Birds |
| 4 | ChronicleCave | ChronicleCaveData | ChronicleCave |
| 5 | LocationProgress | map LocationType -> int | SocialEnvironment |
| 6 | LastSaveTime | uint | LastSaveTimestamp |
| 7 | Level | int | Level |
| 8 | SocialPlayerName | string | SocialEnvironment |
| 9 | SocialAvatarUrl | string | SocialEnvironment.SocialPictureUrl |
| 10 | EventPlayerName | string | SocialEnvironment |
| 11 | Banner | BannerData | PvPBanner |
| 12 | PvPIndices | List int | SelectedPvPBirdIndices |
| 13 | PvPRank | int | PvpSeasonManager.CurrentRank |
| 14 | League | int, 1 Wood to 6 Diamond | PvpSeasonManager.CurrentLeague |
| 15 | Trophy | TrophyData | PvPTrophy |
| 16 | WorldBoss | WorldEventBossData | WorldBoss |
| 17 | RandomDecisionSeed | float | RandomDecisionSeed |

`BirdData`: 1 NameId, 2 Level, 3 Inventory, 4 IsUnavaliable.
`BannerData`: 1 NameId, 2 Level, 3 Inventory.
A bird's inventory holds its equipped ClassItems, MainHandItems, OffHandItems and
SkinItems; the banner's holds BannerItems (three in the sample checked).

### What the client accepts

`ABHStorageHandler.isValid` 0xaf94fb drops a profile unless Birds, Inventory and
LocationProgress are all present. An empty map is not written in protobuf, so
**LocationProgress needs at least one entry**.

`OnSuccessfullGotPublicOpponent` 0x58bfe5 takes the first profile and calls
`IsCheating` 0x58c31f (arm 0x57699c). If that returns true, the client uses a
built-in fallback opponent (`GetFallbackPvPOpponent` 0x58b264).

| Check, per bird in PvPIndices | Reason string |
| --- | --- |
| bird level > number of `ExperienceLevelBalancingData` rows (99) | CHEAT_LEVEL |
| class level > MasteryMaxRank (skipped if the bird has no class item) | CHEAT_MASTERY |
| main or off hand level > bird level **+ 2** | CHEAT_EQUIPMENT |
| main or off hand enchantment > GetMaxEnchantmentLevel | CHEAT_ENCHANTMENT |
| team power, see below | POWERLEVEL_DIFFERENCE |

Power check, with own and opponent team power (birds plus banner):

    abs(2 * opponent - own) / own > PvpMaxPowerlevelDiff / 100

The live value is 150, so an opponent is rejected above **1.25 x** the player's
own power. With positive power there is no lower limit. Because the limit
depends on the viewer, matchmaking has to pick opponents by power.

Missing PvPIndices makes `IsCheating` return false early, but the list is then
copied into the current turn as null. Always send it. The packed sample profiles
at levels 15 and 75 that were tried do not contain it.

If no opponent is available, the client falls back by itself with
`NO_OPPONENT_ID`, `MATCHMAKING_ERROR` or `NO_PLAYER_PROFILE`. The arena should
therefore be playable with zero other players (inferred).

### Making bots

    python -I tools/profile.py bot  IN.bytes bot.json --name "Name" --level 40 --league 2 --seed 7
    python -I tools/profile.py encode bot.json bot.b64 --public
    python -I tools/profile.py check  bot.b64

`bot` applies the mapping above, limits levels, picks three birds and guarantees
LocationProgress. `check` covers presence, level and equipment rules only. It
does **not** compute mastery, enchantment or power limits. `--level` lowers gear
but does not raise it, and does not adjust class mastery or enchantment.

## Runtime tests still needed

1. **Plain protobuf:** serve the event file without gzip, with correct `hash` and
   `size`. Hook 0x1354dd5 and check that the returned array equals the input.
2. **Bots:** return one generated bot for `publicprofile`, start a ranked match,
   and hook the return value of 0x58c31f and calls to
   `set_FallbackOpponentReason` 0x70e88a. Expected: 0 and `NONE`.
3. **`.gz.enc`:** hook 0x108942f during a cold start. Expected: never called.
4. **CRC map:** hook 0xe4e370 while a `live_` bundle loads; log name and result.
5. **Hash case:** serve one asset with an uppercase MD5 and see if it is refused.
