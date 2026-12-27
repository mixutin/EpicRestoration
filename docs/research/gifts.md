# Gifts: giving a player currencies and items

Offline static analysis of 3.0.27463.4821. Nothing here has been run in the game.

Marks: **[P]** proved from disassembly or decoded data, **[I]** inferred, **[?]** unknown.
Addresses are x86. M: is `libil2cpp.so`, N: is `libRCSSDK.so`. All names, IDs and tokens in the examples are invented.

## 1. Answer

The unmodified game has four ways to receive a gift. None lets the server send a free-form amount: except for a
save edit, the message only **names a row** in the balancing data, and that row holds the items and amounts. [P]
The admin tool therefore needs a fixed set of gift rows, generated once by `make_data.py`.

| | Route | Arrives | Repeat safety | Main risk |
|---|---|---|---|---|
| A2 | Per-player file `live_CustomMessages.txt` | next app start | once per key, remembered in the save [P] | file name prefix and per-player file are [I] |
| A1 | Mailbox message, type 10 | about 60 to 90 s while playing | none in the game: the same message again pays again [P] | a lost reply loses the gift |
| B | Cloud save edit with `OverrideProfileMerger` | next save sync, about 90 s | the server applies it once | discards play since the last upload |
| C | Wallet voucher | about 90 s, no claim button | consumed on the server | needs working Google Play payment setup [?] |

**Recommendation: A2 as the main route, A1 as the fallback** ("send now", or if A2 fails its first device test).
Both use the same gift rows, so one admin form serves both. Keep B for corrections (taking currency away, setting an
exact balance). Do not build C until a device log shows the wallet request.

`server/src/gifts.ts` currently has only `pendingMessages`, which is the A1 shape. A2 needs one more function, used by
the assets endpoint.

## 2. Item names

From `BasicItemBalancingData` in the live balancing file and the names in `live_English`. [P]

| Players say | Item name | In-game name | Note |
|---|---|---|---|
| Coins, snoutlings | `gold` | Snoutling | the basic currency; snoutlings are **not** lucky coins |
| Lucky coins | `lucky_coin` | Lucky Coin | the premium currency |
| Friendship essence | `friendship_essence` | Friendship Essence | `resource_friendship_essence` is a separate crafting item |
| Enchantment shards | `shard` | Enchantment Shard | |
| Event stamina | `event_energy` | Stamina | capped on add at 15 (`EventItemMaxCap`) plus the extension item |
| Stamina drink | `potion_energy` | not checked | consumable; Rovio gave 20 and 75 as gifts |
| Class mastery | `mastery_all` | not checked | Rovio gave 5000 as a gift |
| Experience | `experience` | Experience | multiplied by the player's XP boosts; avoid |

Not useful: `pvp_energy` (add path not tested), `delayed_*` (goes to a delayed reward list), `event_points*` and
`pvp_points*` (change event and arena scores).

Other items that work as names: classes such as `class_nerd`, skins such as `skin_eliteknight`, potions
(`potion_healing_01`, `potion_xp_01`), ingredients (`ingredient_banana`) and materials (`resource_wood`). [P for the
names, I for each item's own add rule]

Limits:
- No upper limit was found for `gold`, `lucky_coin`, `friendship_essence` or `shard` (M:0x572990). The sum is a plain
  32-bit addition, so it can overflow. [P] Suggested admin limit: 1,000,000 per gift. [our choice]
- Rows without a positive value are not added, so gifts cannot take currency away. [P]
- Equipment arrives at level 1, quality 1. [P] Leave equipment out of the form.
- An unknown item name logs `AddItem: Item Balancing is missing` and gives nothing. [P] Check names against the data.

## 3. Gift rows (shared by A1 and A2)

Type `ABH.Shared.BalancingData.CustomMessageBalancingData`, 15 live rows. [P]

| Tag | Field | Value to use |
|---|---|---|
| 1 | NameId | `gift_gold_1000` |
| 2 | NPCNameId | `npc_friend_eagle` (all live rows) |
| 3 | LocaId | text ID of the message |
| 4 | LootTableReward | dictionary of item name to amount; may hold several items |
| 5, 6 | ButtonAtlasId, ButtonSpriteNameId | `ShopAndSocialElements`, `SocialReward` |
| 7 | URLToOpen | `""` |
| 8 | AddMessageRequirements | list; see below |

```json
{"NameId": "gift_gold_1000", "NPCNameId": "npc_friend_eagle", "LocaId": "epicrest_gift",
 "LootTableReward": {"gold": 1000}, "ButtonAtlasId": "ShopAndSocialElements",
 "ButtonSpriteNameId": "SocialReward", "URLToOpen": "",
 "AddMessageRequirements": [{"RequirementType": "HaveBird", "NameId": "bird_red", "Value": 1.0}]}
```

- A key that is also a loot table name is rolled as a loot table; other names are added directly (M:0x57c9e7). None of
  the currency names in section 2 is a loot table. [P]
- `Parameter2` of the message is not used for the amount in any function read. [P for those functions]
- Unmet requirements hold a mailbox message back in memory and it is retried later. [P] Most live rows require hotspot 29
  or later, which would hide a gift from new players. The easy requirement above avoids that. [I]
- Missing text: `Tr` compares its result with `{LocaId}` (M:0x901e4b); what the player then sees is [?]. Add
  `epicrest_gift` to every language file. Reusing Rovio's texts would announce the wrong amount.
- Suggested rows per currency: 10, 50, 100, 500, 1000, 5000, 10000, plus a few bundles. The admin form offers exactly
  these; it can queue several, but each needs one tap by the player.
- **Never change or remove a row that was sent.** Unclaimed messages in the save look the row up by name. For A2 an
  unknown row is skipped. [P]
- New rows are server data, so they need a data rebuild and a game restart. Sending a gift does not.

### Rows that already work with unmodified data [P]

`message_christmas_gift` 60 lucky coins, `message_pvp_season07_gift` 10, `social_mailbox_pvp_season07_gift` and
`social_mailbox_pvp_season16_gift` 50, `message_pvp_reset_gift` and `message_210_compensation_gift` 30,
`message_enchantment_gift` 5 shards, `message_143android_reset_gift` 75 `potion_energy`, `message_151android_crash_gift`
20 `potion_energy`, `message_144_compensation_gift` 1000 gold and 5000 `mastery_all`, `message_summersale_gift`
`class_nerd`, `message_fullmoon_gift` `class_moonpriest`, `message_22_classupgrade` one skin. No row gives friendship
essence. Good for a first device test.

## 4. Route A2: `CustomMessages.txt` (recommended)

At each start the game loads one text asset, turns new lines into mailbox gifts and remembers claimed ones in the save.

```
gift-7f3a01;gift_gold_1000
gift-7f3a02;gift_lucky_coin_50
```

UTF-8 without BOM, one `Key;RowName` per line. Lines without exactly two parts are dropped. [P]

| Step | Address | Mark |
|---|---|---|
| Name is the target build group plus `_CustomMessages.txt` | M:0xe5b9a3 | [P] |
| The group is `live`, so `live_CustomMessages.txt` | archived files use this prefix | [I] |
| Loaded from `CoreStateMgr.Start` and after an event balancing reload; startup does not wait for it | M:0x1066a25, 0xdcd1f6 | [P] |
| Split and check lines | M:0xe5ad61, 0xe5b49f | [P] |
| Skip entries in `PlayerData.AcknowledgedCustomMessages` (tag 48) | M:0xe5b199 | [P] |
| An entry is equal only if **both** key and row name match | M:0x179a77b | [P] |
| Build message type 10 and add it to the mailbox | M:0xe5a8ae, 0x7170d0 | [P] |
| Claim: give loot, then store key and save the player | M:0x6e82b1, 0xe59cfc | [P] |

What the server does:
1. `POST /apdrive/2/apps/{clientId}/assets` asks for the name. If the logged-in player has gifts, return an entry with
   that player's own `url`, `hash` and `size`. Otherwise list the name in `failedAssets`.
2. Serve the bytes at that URL. The download is a plain GET and may not carry the access token, so use a long random
   path, not the account ID. [I]
3. The hash is the MD5 of the file, checked after download (M:0xf6fb65). [P]

```json
{"assets": [{"name": "live_CustomMessages.txt", "hash": "<md5 hex of the file>", "size": 58,
             "url": "https://epic.example/files/gifts/<random>/<md5>.txt"}],
 "failedAssets": []}
```

`size` must be the exact byte count: 58 is for the two lines above with a line feed after each.

Rules for the gift list:
- Keys are unique per gift and never reused. A duplicate key in one file throws and drops the rest of the file until
  the next start. [P]
- Keep a line in the file permanently, or remove it permanently. Never remove and list it again: a gift claimed after
  its line was gone is not stored as claimed, so relisting it could pay twice. [I]
- The same key must not also be sent by A1.
- Withdrawing a gift works only until the player's game has loaded it, because unclaimed messages are in the save. [P]

Loot and claim record are in the same save, so a rollback undoes both. A gift is neither lost nor doubled. [P for the
shared save, I for the conclusion]

## 5. Route A1: mailbox message (fallback)

Path: native unread sync every 60 s and the 90 s `CronJob` → `onMessagesReceived` (M:0x73cc62) → `ParseMessage`
(M:0x73dfa1) → `AddIncomingMessage` (M:0x7170d0) → player taps → `CustomMessageGameData.ViewMessageContent`
(M:0x6e82b1) → `GenerateLoot` (M:0x5003b2) → `RewardLoot` (M:0x515c3c) → `AddItem` (M:0x565b02). [P]

`content` is Base64 of protobuf `MessageDataIncoming`: 1 Id, 2 MessageType, 3 Sender, 4 ReceivedAt, 5 UsedAt, 6 ViewedAt,
7 SentAt, 8 Parameter1, 9 Parameter2. `Sender` is `FriendData`: 1 FirstName, 2 Id, 7 IsNPC and others. [P]

- `MessageType` 10 is the gift type and `Parameter1` is the row name. [P]
- `Sender` must be present: the parser writes the sender ID into it without a check (M:0x73e341). [P]
- `Id` is replaced by the ID of the outer message. [P]
- Any sender is accepted; no check was found for type 10. [P for the functions read]
- `SentAt` must not be older than the player's first mailbox fetch by the device clock, or the message is skipped
  (M:0x73d043). [P] Use the current server time. A device clock that is ahead can still cause a skip. [I]

### Complete example (invented)

Protobuf bytes, encoded and decoded back with `tools/abe_proto.py`:

```
0a09676966742d30303031100a1a160a0c4d6967687479204561676c65120467696674380138c0fbc3d906420e676966745f676f6c645f31303030
```

Reply to the fetch with cursor `unread`:

```json
{"messages": [{"cursor": "1", "message": {
  "class": "MessageDataIncoming", "id": "gift-0001", "from": "gift", "sender": "gift",
  "content": "CglnaWZ0LTAwMDEQChoWCgxNaWdodHkgRWFnbGUSBGdpZnQ4ATjA+8PZBkIOZ2lmdF9nb2xkXzEwMDA=",
  "timestamp": 1798372800}}]}
```

It is `Id=gift-0001`, `MessageType=10`, `Sender={FirstName: "Mighty Eagle", Id: "gift", IsNPC: true}`,
`SentAt=1798372800`, `Parameter1=gift_gold_1000`. Set `SentAt` when sending. The needed value of `class` was not
determined; no check on it was seen. [?]

Delivery rules:
- Answer gifts **only** to cursor `unread`. Answer every other cursor with `{"messages": []}`; the older-history fetch
  never reaches the game (N:0xa19b40). [P]
- The game never confirms and never deletes a message on the server. After a claim it does not remember the ID, so
  serving it again pays again. While unclaimed, a repeat is ignored. [P]
- So mark a message delivered when it is served, and give the admin an explicit "send again" with a warning. This risks
  a lost gift, not a doubled one.
- With D1 or SQLite, claim rows atomically: `UPDATE ... SET delivered = ? WHERE delivered IS NULL ... RETURNING ...`.

Other message types with loot use fixed loot tables: 4 and 8 give `loot_social_request_friendship_essence`, 14 gives
`loot_social_request_pvp_points`. [P] They cannot carry a chosen amount, and essence messages have a cap of 5
(`FriendShipEssenceMessageCap`).

## 6. Route B: editing the cloud save

### Format

The stored value is the Base64 text of protobuf `PlayerData`. [P] `encoding` says how it was packed:

| Label | Value |
|---|---|
| `SDKv1` | LZMA, then Base64 (N:0xbc0f30, 0xbc1990) [P] |
| anything else, such as `SDKv2` | used unchanged (N:0x8bb300) [P] |

`SDKv1` bytes before the outer Base64: [P]

| Offset | Content |
|---|---|
| 0 | 5 bytes LZMA properties. Level 5, dictionary 0x4000, so `5d 00 40 00 00` [I for the exact bytes] |
| 5 | uint32 little endian: unpacked size |
| 9 | 4 zero bytes [I]. The reader ignores them |
| 13 | LZMA data. The game also writes an end marker |

This is the normal `.lzma` header. Size `ffffffff` is rejected as `invalid format`, so the "unknown size" that many
tools write must be replaced by the real size. Python's `FORMAT_ALONE` reader may refuse size plus end marker; use a raw
LZMA1 decoder on the bytes from offset 13.

The server need not compress: return the edited save as `SDKv2`. It must still **un**compress the uploaded `SDKv1`,
which neither Workers nor Node has built in.

### When the game takes the cloud copy

| Case | Result |
|---|---|
| `FetchAndResetProfileOnNextLogin` in the local asset data | cloud copy replaces the local one at login (M:0xdc4514, 0xdc5493) [P] |
| Status 409 to a save upload | the game GETs the key, calls the game's resolver, and uploads the result with `force=true` (N:0x8c6e40, 0x8cadf0) [P] |
| Normal start or status 200 | the local save stays in use [I] |

The resolver of the 90 s sync (M:0x107929d) uses `ProfileMerger.TryMergeProfile` (M:0x121d95f): [P]
1. The cloud copy has more progress: it wins. Progress is map location, then level, then experience.
2. Otherwise the local copy wins. If the cloud copy has at least 10 more lucky coins (owned plus spent), coins and
   equipment are carried over, but the game is then reset with the cloud copy. Avoid this mixed case.
3. Otherwise, if the **cloud copy** has `OverrideProfileMerger` (tag 95) set to true, the cloud copy wins and the flag
   is cleared.

When the cloud copy wins, the game reloads and shows "Your device has been synchronized". [P] After a long pause a
different resolver runs (M:0xe31105), which compares hashes; its full result was not traced. [?]

### Server steps

1. Decode the latest private save, change the values in `Inventory.PlayerStats`, set `OverrideProfileMerger` to `true`.
2. Do not add 10 or more lucky coins this way. Since the merger tests the difference
   first, such a grant takes case 2 and ignores the flag. Use A2 for lucky coins. Taking coins away works.
3. Store it with a new hash as `SDKv2`, and answer 409 to uploads with the old hash and `force=false`.
4. Accept the following `force=true` upload and return its new hash.

Milestone 1 says "do not answer 409". That stays right for normal play; answer 409 only while an admin edit waits, and
only for the private save key.

Risks: everything played since the last upload is lost, a battle may be interrupted, a wrong edit damages the only
save. Keep the old save. The save also holds login tokens (tags 22, 26 and 140), so never show or log its content.

## 7. Route C: other official paths

### Wallet vouchers

The `CronJob` calls `FetchWallet` every 90 s. Each voucher is turned into loot without a tap, the player is saved, and
the voucher is consumed on the server. [P: M:0x1078a75, 0x115d201, 0x115c022]

```
GET /wallet/3.0/state?provider=...
{"vouchers": [{"id": "gift-0001", "productId": "com.rovio.gold.luckycoins.0.cs",
               "consumable": true, "sourceType": "reward"}]}

POST /wallet/3.0/consume
{"id": "gift-0001", "provider": "..."}
```

- `productId` is looked up in `ThirdPartyIdBalancingData`, then in `PremiumShopOfferBalancingData`; `OfferContents` is
  the loot. [P] Existing examples: `...luckycoins.0.cs` 5 lucky coins, `...luckycoins.1` 100, `...starter2` with 100
  lucky coins, 1500 gold, 10 friendship essence and a weapon. `make_data.py` could add products.
- `sourceType` is `purchase`, `reward`, `donation` or `codes`. [P] The success reply to consume seems to hold the new
  voucher list; its exact form was not read. [?]
- Loot is given and saved **before** consume. The SDK stores the ID locally until consume succeeds and compares it when
  reading vouchers, which should prevent doubles except after a crash in between. [I]
- **Blocker:** `FetchWallet` returns an error without any request until the payment service has a selected provider, which
  is `GooglePlay` (N:0x90aff0, M:0x1078f41). [P] Whether that succeeds with a re-signed game, no store listing and our
  catalog reply is [?].

### Others

| Path | Finding |
|---|---|
| Bonus code screen (options menu) | `POST /codes/1.0/redeem` with field `code`; the reply needs `result` equal to `OK` and voucher data. Same payment blocker, and the loot comes through the wallet. [P for the fields, I for the rest] |
| Daily login gifts | `DailyLoginGiftsBalancingData`, 71 rows, `Day1` to `Day31`. Same for all players, so good as a server setting, not as a gift. [P] |
| Free shop offer | A row without a `PayItem` requirement costs nothing [I]. Global, with no one-time rule by itself. Only `offer_bonuscode_objectives01` has no requirement today. [P] |
| `ConditionalInventoryBalancingData` | 19 repair rows give items when requirements such as `NotHaveItem` hold. Global; can repeat for currencies. Do not use. [P for the rows] |
| `reward/1.0` | No use by the game code was found; not studied further. [?] |
| Login `config` object | The SDK reads only `sdkDebugLoggingEnabled`. No gift path. [P] |

## 8. For the implementers

- **Table `gifts`:** id, account, key, row name, route, created, delivered, note. Validate the row name against the list
  that `make_data.py` writes, so the form cannot send a row the data lacks.
- **Admin form:** player, gift row, route ("at next start" or "now"), short private note. Show delivered state; the
  server cannot see whether A1 or A2 gifts were claimed without decoding the save.
- **Settings:** the gift rows are part of the generated data (`appliesTo: "data"`). Sending is a server action.
- **Both hosts:** A2 and A1 need only the database, and MD5 for the A2 file. Workers offer MD5 through
  `crypto.subtle.digest('MD5', ...)`; standard Node Web Crypto does not, but `node:crypto` works in Node.

## 9. Not proved, and the test for each

| Open point | Test on a device |
|---|---|
| Real asset name and prefix | Log the names in the assets request at start |
| Per-player file: changed hash causes a new download | Send one gift, restart, send another, restart |
| Asset request carries the player's access token | Check the header in the log |
| A2 pays once | Claim, restart twice, compare coins |
| Mailbox gift is shown and pays | Serve section 5 with `message_144_compensation_gift` after map hotspot 29 |
| Text shown when `LocaId` is missing | Send a row with an unknown text ID |
| Override flag replaces the save | Test account, small `gold` change, one 409 |
| Wallet works without Google Play payment | Look for `GET wallet/3.0/state` in the log |
