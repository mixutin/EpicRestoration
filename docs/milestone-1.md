---
title: Milestone 1 design
description: The smallest server and client patch that log in, load our data, open the arena, match a bot and record a score.
---

# Milestone 1: the arena opens

**Status:** design. The server and the patched client are not built, and nothing has run in the game.

**Goal:** a separate, patched copy of the game logs in to our own server, loads our balancing
data, opens the arena, fights a bot and records a score. Everything runs on one PC first.

Labels: **[P]** proved by static analysis and confirmed in review. **[N]** new, read from the x86
code or the data while writing this design, not reviewed yet. **[I]** inferred. **[?]** unknown;
section 9 has the test. Addresses are x86.

## 1. The approach

1. **One Worker** answers both old backends, because they share player IDs and scores.
2. **D1 for everything that changes, R2 for game files.** No Durable Objects and no KV yet.
3. **The client is changed by data edits only:** package name, two text literals, one host string
   per ABI, root certificates and a new signature. No code is patched.
4. **The arena opens through data:** one running season row, one constant switched off and a
   correct clock.
5. **Two kinds of opponent.** First the server answers matchmaking with an error, which makes the
   game build its own opponent. Then it serves bots.

### Findings that shape the design

| Finding | Consequence |
|---|---|
| The time check is the first request. If it fails, the game shows "Failed to connect" and a reconnect button (0xdc2a37) [N] | `/t` is built first |
| `EnableGDPR` is **true** in the live balancing table [N] | Set it to false in our copy, or the game calls the consent and erasure services at start [P for the condition] |
| Startup needs the main balancing, store version, language, shop icon and intro video files. For the last three, an error starts a retry, up to 10 times (0xdc2dc9, 0xdc6050) [N] | Serve all of them. Do not use `failedAssets` to skip one |
| The event file is requested later, when the arena or event system starts (0x1089f5e) [N] | A missing event file does not stop the start, but the 2019 copy is used and the arena stays closed |
| Storage status 404 becomes "NoSuchKey -> This must be a new account" (0x10cec26) [N] | Answer 404 for a missing save, never 200 with an empty body |
| Storage encoding `SDKv1` is LZMA plus Base64 (0xbc0f30). Any other label is returned unchanged (0x8bb300) [N] | Bots can be stored as `SDKv2` plain text. The Worker needs no LZMA |
| On a conflict, `SyncProfile` replaces the cloud copy with the local one (0x10cf6bf) [N] | Last write wins is safe enough for this milestone |
| The client secret is only needed to sign app configuration. A failed fetch still marks that service as ready [P] | Answer 404 there. **No Rovio secret is needed anywhere** |
| PvP scores go to the Epic server but are read back from the Rovio leaderboard [P] | One `scores` table feeds both |

## 2. What is not in this milestone

Events, bosses, friends, purchases, push messages, real cross-player matching, shared boards,
turn-end rewards, account login by email, save migration and the ARM build test. Their requests get a
harmless answer and a log line.

## 3. Folder layout

```
server/                 our code only
  wrangler.jsonc
  src/index.ts          router and logging
  src/rovio.ts          login, storage, assets, leaderboard, matchmaking, mailbox
  src/epic.ts           the seven Epic calls
  src/proto.ts          small protobuf reader and writer
  src/auth.ts           tokens
  migrations/0001_init.sql
  test/                 node --test, runs against wrangler dev
tools/
  make_data.py          builds our data from the operator's own files
  patch_client.py       patches the player's own APK
game-files/             ignored by git: originals, output, signing key
```

`game-files/`, `*.apk`, `*.obb`, `*.bytes`, `*.assetbundle`, `*.keystore` and `.dev.vars*` are already in
`.gitignore`. `make_data.py` must refuse to write inside `server/`. Better still, keep the signing key
outside the project folder, with a backup: every later update needs the same key.

## 4. Storage

| Data | Store | Why |
|---|---|---|
| Accounts, sessions, saves, bots, boards, scores | **D1** | Needs consistent reads after writes, conditions and sorting. All of it can live in one database |
| Balancing, event, language, icon and video files | **R2** | Large files, with built-in byte ranges. They never enter the Worker bundle or its source |
| Shared live state | **Durable Objects: later** | Useful for shared bosses and live battles. One player per board needs no coordination |
| Settings cache | **KV: not used** | Reads can be out of date and the free plan allows only 1,000 writes a day |

### Tables

```sql
CREATE TABLE accounts (
  id TEXT PRIMARY KEY,               -- UUID, used as accountId and publicAccountId
  device_hash TEXT UNIQUE,           -- SHA-256 of persistentGuid; NULL for bots
  kind TEXT NOT NULL DEFAULT 'player',
  support_id TEXT NOT NULL UNIQUE,   -- the game shows this one
  level INTEGER NOT NULL DEFAULT 1,
  created INTEGER NOT NULL
);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,       -- SHA-256; the token itself is never stored
  account_id TEXT NOT NULL,
  kind TEXT NOT NULL,                -- access | refresh | epic
  expires INTEGER NOT NULL
);
CREATE TABLE storage (
  account_id TEXT NOT NULL, key TEXT NOT NULL,
  value TEXT NOT NULL, encoding TEXT NOT NULL, hash TEXT NOT NULL,
  previous_value TEXT, updated INTEGER NOT NULL,
  PRIMARY KEY (account_id, key)
);
CREATE TABLE boards (
  id TEXT PRIMARY KEY, event_id TEXT NOT NULL, owner_id TEXT NOT NULL,
  league INTEGER NOT NULL, created INTEGER NOT NULL,
  UNIQUE (event_id, owner_id)
);
CREATE TABLE board_members (
  board_id TEXT NOT NULL, account_id TEXT NOT NULL, cheater INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (board_id, account_id)
);
CREATE TABLE scores (
  level TEXT NOT NULL,               -- turn ID, for example pvp_season_30_turn_02
  account_id TEXT NOT NULL, points INTEGER NOT NULL, updated INTEGER NOT NULL,
  PRIMARY KEY (level, account_id)
);
CREATE TABLE assets (name TEXT PRIMARY KEY, r2_key TEXT NOT NULL, md5 TEXT NOT NULL, size INTEGER NOT NULL);
```

- `accountId` and `publicAccountId` hold the **same** value. The game's shared ID comes from
  `publicAccountId`, and storage, leaderboards and the Epic server must all agree on it.
- Bot scores belong to a turn, so every player on that turn sees the same bot with the same points.
- `previous_value` keeps one older save, because the conflict behaviour is not tested yet.
- Never log `value`: private profiles can hold login fields and tokens.

### Free plan limits

Checked in Cloudflare's documentation on 2026-12-27.

| Limit | Free plan | Effect here |
|---|---|---|
| Worker requests | 100,000 a day | The mailbox timer alone is about 60 requests per player-hour [I]. At a guessed 200 in total, that is about 500 player-hours a day |
| CPU | 10 ms per request | Expected to be enough: hashing and small protobuf messages. **Measure it in task 14** |
| D1 | 100,000 rows written, 5 million read a day; 5 GB total; 2 MB per row | A sample save is at most about 62 KB as Base64. How often the game saves is not known [?] |
| R2 | 10 GB, 1 million writes and 10 million reads a month | The files are about 9 MB |
| KV | 1,000 writes a day | Too low for saves or scores |
| Durable Objects | Available, SQLite storage only | Not needed yet |

**Unsure:**

- R2 is sold as a pay-as-you-go subscription. It probably needs a payment method even inside the free
  amount. Local R2 needs no account.
- The size limit of a single D1 database on the free plan. It is believed to be 500 MB, but the page read
  did not confirm it.

If R2 is not wanted, Workers static assets are free and allow 25 MiB per file. They ignore `Range`
unless the Worker handles it, and the upload folder must then point outside `server/`.

## 5. Endpoints

`{app}` is the client ID in the path. Accept any value and do not log it. All JSON answers use
`Content-Type: application/json`. IDs and tokens below are made up.

### 5.1 Time

`GET /t` and `GET /identity/2.0/time`, no login:

```json
{"time":1798401600}
```

Unix seconds as an integer, from the server clock. [P for the format]

### 5.2 Login

`POST /session/1/apps/{app}/sessions`

The request has `access{...}` and sometimes `refresh{token}`. Use `refresh.token` if it is valid,
otherwise hash `access.persistentGuid` and find or create the account. Ignore `clientSignature`.
If `persistentGuid` is missing, answer 400.

```json
{
  "userAuth": {"accessToken": "a1-example", "refreshToken": "r1-example", "expiresIn": 604800},
  "segments": [],
  "config": {},
  "profile": {
    "accountId": "3f0c8a52-6a1e-4d0b-9a57-0c5f6f1f2a10",
    "publicAccountId": "3f0c8a52-6a1e-4d0b-9a57-0c5f6f1f2a10",
    "personal": {}
  }
}
```

- Only status 200 counts as success. [P] Which fields are required is not known. [?]
- Unknown refresh token: answer 401. The client drops it and logs in again. [P]
- Never answer 401 to a token that was just issued.
- `persistentGuid` acts as a password here. That is fine on localhost. A public server needs account linking.

Every call below, except asset downloads, needs `X-Access-Token`. A missing or expired token gets 401.

### 5.3 App configuration

`POST /configmaster/1/apps/{app}/config` gets status 404 and `{"message":"not available"}`.

Signed configuration can come later with **our own** secret. The game reads its client ID and secret from a
packed text resource, `Config/skynest_id_secret_rovio` [N], so a later patch can replace both values.

### 5.4 Assets

`POST /apdrive/2/apps/{app}/assets` is what the game uses. [P] Also accept version 1 and GET with repeated `name`.
The nesting of the request is not known, so search the JSON for an array called `names`. [?]

```json
{
  "assets": [
    {
      "name": "live_SerializedEventBalancingDataContainer.bytes",
      "url": "http://127.0.0.1:8787/files/live_SerializedEventBalancingDataContainer.bytes",
      "hash": "0f2ad99ea9dba93eb7e3b6b64b5c2d4e",
      "size": 9519
    }
  ],
  "failedAssets": []
}
```

Those are the real MD5 and size of a trial event file built for this design. Return only requested names;
list unknown ones in `failedAssets`. Build `url` from a `PUBLIC_ORIGIN` setting, not from the request.

`GET` and `HEAD /files/{name}` serve the file from R2:

```
HTTP/1.1 200 OK
Content-Type: application/octet-stream
Content-Length: 9519
Accept-Ranges: bytes
Cache-Control: no-transform
```

- Support one byte range (206) and 416.
- **Never send `Content-Encoding`.** The files are already gzip, and the MD5 covers those bytes.
- The client probably sends no login with this download [I], so a public server must use expiring links.

### 5.5 Storage

`GET /storage/1.0/state?key=...`

```json
[{"hash":"9b1c0e","value":"...","encoding":"SDKv1"}]
```

Exactly one element. [P] No value: status 404 and `{}`.

`POST /storage/1.0/state`, form fields `key`, `value`, `encoding`, `hash`, `force`:

```json
[{"hash":"77d2aa"}]
```

- Keep `key`, `value` and `encoding` exactly as sent. Make `hash` a new random string.
- Read the form with `request.formData()`. Check that `+` in Base64 is not changed into a space.
- Do not answer 409 in this milestone. Log when the sent hash differs from the stored one.
- Limit a value to 1 MB.

`POST /storage/1.0/states/query` with `{"keys":["..."],"accountIds":["bot-id-1"]}`:

```json
{"result":[{"accountId":"bot-id-1","states":[{"encoding":"SDKv2","value":"<Base64 profile>"}]}]}
```

- Each `states` array must have exactly one entry. **Leave out accounts without data**, or the parser throws. [P]
- Allow this call only for keys that end in `publicprofile`. A private save may be read only by its owner.
- Store bots under the short name `publicprofile` and match on the last part of the decoded key.
  The real key has a scope prefix and may be escaped. [P for the prefix]

### 5.6 Matchmaking

| Request | Answer |
|---|---|
| `POST /matchmaking/1.0/attributes` | 200 `{}`; save `attributes.level` if it is a number |
| `GET /matchmaking/1.0/attributes` | 200 `{"attributes":{}}` |
| `POST /matchmaking/1.0/match/{matcher}`, stage A | 500 `{"message":"no opponent"}`, at once |
| the same, stage B | 200 `{"accounts":[{"id":"bot-id-1"}]}` |

Stage A makes the client build a local opponent. [P for the fallback, ? for this status] Stage B returns one bot:

1. Take bots whose level is at most the player's level, and pick from the three closest.
2. If there is none, use the stage A answer.

The client rejects opponents above 1.25 times the player's own team power [P], then falls back to a local
opponent. A bot that is too strong is therefore safe. A bot **without `PvPIndices` is not**: it passes the
check and probably crashes the match. `make_data.py` must reject such a bot.

### 5.7 Leaderboard

`{turn}` is, for example, `pvp_season_30_turn_02`.

| Request | Answer |
|---|---|
| `POST /leaderboard/1.0/level-{turn}/query` with `ids` | scores for those IDs, on that turn |
| `GET /leaderboard/1.0/level-{turn}` | the player's own score, or 404 |
| `GET .../query/top?amount=`, `GET .../match?amount=&offset=` | the top scores |
| `POST /leaderboard/1.0/score` | 200 `{}`; event scores only, encrypted, ignored for now |

```json
{"scores":[
  {"accountId":"3f0c8a52-6a1e-4d0b-9a57-0c5f6f1f2a10","score":{"points":350},"ranking":{"rank":1}},
  {"accountId":"bot-id-1","score":{"points":120},"ranking":{"rank":2}}
]}
```

If there are no scores, answer 200 with `{"scores":[]}`. That should let a finished turn close. [I]

### 5.8 Mailbox and the rest

| Request | Answer |
|---|---|
| `GET /messaging/1.0/actor/...` | 200 `{"messages":[]}` |
| `POST` and `DELETE` on `/messaging/...` | 200 `{}` |
| `/hoarder/...`, `/logs/...`, `/push2/...`, `/attribution/...` | 200 `{}`, body thrown away |
| anything else | 404 `{}`, with method and path in the log |

Never use status 410 on the mailbox: it means "move to another node". [P]

### 5.9 Epic server

Base path `/api/1.3.5/`. Headers: `PlayerId`, `RovioAccessToken`, `AuthToken`. Answers are raw protobuf with
`Content-Type: application/x-protobuf`.

**Always answer status 200 and put the error in `result` (tag 200). Success is 7.** Always include the
right wrapper field, otherwise the client calls neither callback. [P for wrapper and code]

| Request | Checks | Answer |
|---|---|---|
| `GET auth` | `RovioAccessToken` belongs to `PlayerId`; else result 9 | wrapper 108: tag 90 player token, tag 91 support ID, both non-empty |
| `POST pvp/score` | see below | wrapper 103: members and `LeaderboardId` |
| `GET pvp/leaderboard?LeaderboardId=...` | the board belongs to the player; else result 4 | wrapper 106: members |
| `POST event/score`, `GET event/leaderboard`, `GET event/boss` | none | wrapper 101, 106 or 100, empty, with result 4 |
| `POST event/boss` | none | wrapper 102, empty, with result 7 |

Example answers in hex. `tools/abe_proto.py` decodes both correctly; the game has not seen them yet:

```
auth       e2061fd205106465762d706c617965722d746f6b656eda0509455049432d30303031e805c0dcc5d906c00c07
pvp/score  ba06240a0f0a0b706c617965722d3030303110000a0c0a08626f742d30303031100012036c6231e805c0dcc5d906c00c07
```

The first holds `dev-player-token` and `EPIC-0001`. The second holds `player-0001`, `bot-0001` and board `lb1`.

**`pvp/score` steps:**

1. Decode wrapper 103. A missing number means 0.
2. Check the player token, that `EventId` is a turn of the running season, league 1 to 6, and score from 1 to a
   configured maximum. Failure: wrapper 103 with result 4 (9 for a bad token).
3. In one D1 batch: create the board if needed, add the player and 9 bots, give the bots a fixed starting score for
   this turn, and add the points with `ON CONFLICT DO UPDATE SET points = points + excluded.points`.
4. Return all members, each ID once, with the cheater flag false.

`Score` is what was just gained, not the total. [P] The client needs at least two members. [P] Accept the previous
turn for one hour after it ends, so a fight that crosses the change still counts. The player token should live 30
days, because the client does not renew a rejected one. [P]

### 5.10 Logging

One line per request: time, method, path without query, status, duration, body sizes. No headers, no bodies, no tokens,
no IDs. A local switch, `LOG_SHAPES=1`, may add **field names and types** of JSON bodies. That settles the unknown request
shapes without recording values. It must not work when `PUBLIC_ORIGIN` is not a localhost address.

## 6. Our balancing data

`make_data.py` reads the operator's own files and reuses `tools/balancing.py` and `tools/profile.py`.

**Event file.** Replace all rows of `PvPSeasonManagerBalancingData` with a copy of season 29, changed as follows:

| Field | Value |
|---|---|
| `NameId` | `pvp_season_30` |
| `SeasonStartTimeStamp` | 1797796800 (Sunday 2026-12-20, 20:00 UTC) |
| `SeasonEndTimeStamp` | 1803844800 (10 turns of 7 days later) |
| `SeasonTurnAmount`, `LocaBaseId` | unchanged: 10 and `pvp_season_29` |

Old seasons are removed because the arena clock starts in 1970. With only this row, a check that runs too early still
picks the right season. [I] A trial build of this file decoded and re-encoded without a difference.

**Main file.** Set `BoolValue` of the `EnableGDPR` row to false. Keep both `Activate...Sunset` rows, because the game
reads them without checking that they exist. [P]

Both steps must set gzip time to 0, so the same input gives the same MD5. The store version file must be exactly the 5
bytes `3.0.1`. The other files are copied unchanged.

> The consent prompt was for Rovio's services. If we ever run a public server, we need our own privacy notice and data
> deletion. The ad and analytics parts of the client must also be switched off first.
{:.warning}

**Bots.** Run `profile.py bot` on the packed sample profiles at levels 15 to 80, with new names, at least 9 of them. `check`
must report OK for each. A trial with five samples did; they are 3.5 to 5.6 KB each as Base64.

**Test save.** A new player cannot enter the arena: the item `unlock_pvp` needs chapter progress to
`hotspot_053_battleground`. [P] The packed sample `profile_good_lvl75` already has the item and a banner [N]. Remove its token and
login fields and load it as the default save, only when `DEV_SEED=1` on localhost. Section 7.3 makes the client fetch it.

## 7. The separate client

Package name: `org.epicrevive`. It has 14 characters, like the original, so all edits keep the file sizes.

### 7.1 Edits

| File | Edit |
|---|---|
| `AndroidManifest.xml` | Package name in two strings, including the push permission |
| `resources.arsc` | Package name at 0x41444. Later also the title, so the icons can be told apart |
| `global-metadata.dat` | Epic address at 0x572cc (entry 0x13698, at most 58 characters) |
| `global-metadata.dat` | Time address at 0x4bb4f (entry 0xfc40, at most 41 characters) |
| `libRCSSDK.so`, both ABIs | Host at 0x10e9d26 (x86) and 0xd23c76 (ARM); fill the rest with zero bytes |
| `assets/data/certificates/cacert.pem` | Append GTS R1, R3, R4, ISRG X2 and the SSL.com 2022 roots from Node's own list. Needed for HTTPS only |

| Address | Local value | Longest host with HTTPS |
|---|---|---|
| Rovio SDK | `http://127.0.0.1:8787` | 62 characters |
| Epic | `http://127.0.0.1:8787/api/{api_version}/` | 31 characters |
| Time | `http://127.0.0.1:8787/t` | 31 characters |

Keep `targetSdkVersion` 27: Android then allows plain HTTP by default. Do not end the SDK address with a slash.

An in-memory trial for this design made the manifest and metadata edits. The sizes stayed the same, the manifest still
parsed, and neither old server host was left in the metadata. No APK was written.

### 7.2 Build steps

1. Check the SHA-256 of the supplied APK and stop if it is not the known version:
   `314c9f10bf8afc18ff1a384aa5598be3986103f3e0c5a7f5f5fcd21580b74586`.
2. Read the old value at every location first. Stop if one differs.
3. Write a new zip. Leave out the three signature files in `META-INF`, and keep each entry stored or compressed as before.
4. Search the result. `cloud.rovio.com` and `chimeraws.com` must not appear in the metadata or in either `libRCSSDK.so`.
5. Create a signing key once with `keytool` (RSA, 2048 bits or more). The user chooses the password.
6. Sign with `jarsigner`, SHA-256.
7. Copy the OBB **unchanged** to `main.4821.org.epicrevive.obb`.

Install:

```
adb -s 127.0.0.1:5555 install epicrevive.apk
adb -s 127.0.0.1:5555 push main.4821.org.epicrevive.obb /sdcard/Android/obb/org.epicrevive/
adb -s 127.0.0.1:5555 reverse tcp:8787 tcp:8787
```

Use one adb program for everything. Two versions, such as the Android SDK's and BlueStacks' own, can keep restarting each other.

> **Never uninstall `com.rovio.gold`, for any error.** That would delete the original save. If Android reports a signature or
> duplicate permission conflict, the patch is wrong. Fix the patch.
{:.warning}

### 7.3 Debug build

BlueStacks has no root, so a debug build helps. Android's `run-as` then gives access to this app's private files.

- **Edit:** turn the unused `isGame` attribute into `debuggable` by changing its ID from 0x010103f4 to 0x0101000f, and move
  it before `hardwareAccelerated`. The file size does not change. The trial produced a valid manifest; Android has not tested it. [I]
- **Load the test save:** before the first start, use `run-as` to write
  `shared_prefs/org.epicrevive.v2.playerprefs.xml` with one string: `assetData` = `GAE%3D`. This is the Base64 form of
  `FetchAndResetProfileOnNextLogin = true`, which makes the game fetch the save after login (0xdc4514). [N for the flag, I for the escaping]
- Never give this build to players.

## 8. Tasks in order

Stop at the first failure. "Log" means the Worker log.

| # | Task | Pass | Fail |
|---|---|---|---|
| 1 | Worker skeleton, D1 migration, `/t`, logging | `node --test` gets the right time, and `netstat` shows port 8787 on 127.0.0.1 only | Port is open on 0.0.0.0, or the time is more than 5 s off |
| 2 | `make_data.py`: event file, main file, bots, test save | Decoding the output shows one season and `EnableGDPR` false. A diff shows no other change. All bots pass `check` | Any other row changed, or a bot has no `PvPIndices` |
| 3 | Login, storage, assets, leaderboard, matchmaking, mailbox | Scripted client: log in, save and load a value with `+` and `/` in it, download every asset and match size and MD5, resume with `Range`. Reading another player's private save fails | Any mismatch |
| 4 | Epic calls and `proto.ts` | Output equals the hex in 5.9. `abe_proto.py` decodes it. Two scores of 100 give 200 in the leaderboard query. A missing token gives result 9 with status 200 | Score is not summed, or the wrapper is missing |
| 5 | `patch_client.py`, rename only | Signature verifies, and every untouched zip entry has the same CRC | Any unexpected change |
| 6 | Install the rename-only build with networking off | Both icons exist, the new one shows its loading screen, and the original app still has its save | Install error, crash, or OBB error |
| 7 | Full patch with local addresses | Log shows `/t`, then `.../sessions` with 200 | Only one arrives: that address or its cleartext rule is wrong |
| 8 | Startup | Log shows the asset list, all five startup files, then `/api/1.3.5/auth`. The world map opens | Repeated asset requests, or "Max Retries reached" on screen |
| 9 | Test save | The player is level 75 and the arena is on the map | Level 1 player: use the other route in section 9, risk 3 |
| 10 | Arena opens | The event file is downloaded and the arena camp appears | "Under construction" appears: check the clock and the season row |
| 11 | Stage A opponent | The match button becomes active within 60 s and a fight can be finished | Endless spinner |
| 12 | Record a score | Log shows `pvp/score`. The D1 row equals the points on screen. The leaderboard lists the bots after a restart | No request, or an empty board |
| 13 | Stage B opponent | A bot from our list appears by name and the fight can be finished | A fallback name appears (bot rejected), or a crash |
| 14 | Local review | Ten starts in a row work. Log has no unknown path that blocks play. CPU per request is noted | Any random failure |

**Milestone 1 is done when 1 to 14 pass.** Deployment is a separate step.

### Commands for local work

```
wrangler d1 migrations apply epic --local
wrangler dev --ip 127.0.0.1 --port 8787
node --test
```

Wrangler 4.173, Node 26, Python 3.13, JDK 25 and adb are already on the PC. The plan needs no npm packages: Wrangler bundles
TypeScript itself, and the tests use Node's own runner. Set `WRANGLER_SEND_METRICS=false`.

### Later: deployment

Only after the user agrees:

1. Decide about hosting Rovio's files (section 10).
2. Choose a host of at most 31 characters. Keep the minimum TLS version at 1.2 or lower.
3. Create D1 and R2, apply the migration, upload the data.
4. Turn off `DEV_SEED` and `LOG_SHAPES`. Add expiring file links and rate limits.
5. Build the client with HTTPS addresses and the extended certificate file. Repeat tasks 7 to 13.

## 9. Risks and the cheapest test for each

| # | Risk | Test | If it goes wrong |
|---|---|---|---|
| 1 | The re-signed app refuses to start, or Android rejects the v1 signature | Task 6 | Ask to download `apksigner` for v2; then look for native checks |
| 2 | One season row and a correct clock do not open the arena | Task 10. Try once with `/t` delayed by 30 s | Trace the state loop at 0x81206a with a hook |
| 3 | The game does not fetch the test save | Task 9 | Put the sample save in the `player` preference, or remove the story requirement from the `unlock_pvp` row in our data |
| 4 | Login needs a field we do not send | Task 7: look for a repeated login. Then add `email`, `nickName` and `isConfirmed` one at a time | Trace the profile parser at 0x61ade0 |
| 5 | Request shapes differ from what we expect (assets, storage form, mailbox) | `LOG_SHAPES=1` during task 8 | Adjust the parser |
| 6 | Matchmaking never reports the error | Task 11 with status 500, then 404, then 200 with an empty list | Use the empty list, which gives `NO_OPPONENT_ID` |
| 7 | Bots are rejected for power, mastery or enchantment | Task 13 with a level 15 bot, then a level 75 bot | Keep local opponents and add the power formula to `make_data.py` |
| 8 | Local network path: `adb reverse` or plain HTTP does not work in BlueStacks | Open `http://127.0.0.1:8787/t` in the BlueStacks browser | Try `10.0.2.2`. Do not open the server to the whole network |
| 9 | Storage conflict (**review: uncertain**) | Later: answer 409 once for a test account and log the next requests | Keep last write wins |
| 10 | Status 4xx or 5xx hides the Epic result code (**review: uncertain**) | Send a valid `pvp/score` answer with status 200, 400 and 500, and compare the next requests | Not needed while we always answer 200 |
| 11 | Certificates for the public host (**review: uncertain**) | Before deploying: validate the served chain with the old and the extended file | Use a custom domain with a Let's Encrypt certificate |
| 12 | Something needs a feature Workers lack (**review: uncertain**) | The log of tasks 7 to 13 | A small Node or Docker version of the same code |
| 13 | A turn never finishes | A test season with 10-minute turns | Compare an empty score list with real scores |
| 14 | Android keeps the old metadata after an update | Change one address and update | Delete the new app's own `il2cpp` folder after each update |

Other limits:

- **Points per win are unknown**, so the score maximum and bot scores are guesses until task 12 shows real numbers.
- **Cheating is possible.** The game sends a score, not a battle record. The server can only check limits.
- **Outside contact remains.** The patch redirects both game backends, but the Facebook, Flurry, Google and ad parts still start.
  This matters before any public release.
- **Season names.** Later seasons that reuse `pvp_season_29` as their text would look identical, and the season-end popup may be skipped.

### Corrections used here

The review found these statements in earlier research to be wrong. This design uses the corrected version.

| Earlier statement | Corrected |
|---|---|
| The certificate file holds 156 roots | 155 |
| A profile without `PvPIndices` is rejected | It is accepted and probably crashes the match |
| Opponents are rejected at a 150 percent difference | They are rejected above 1.25 times the player's own power |
| One missed turn costs three leagues | Only from league 4 up. Lower leagues lose nothing by this rule |

## 10. What needs the user's permission

| Action | When | Needed? |
|---|---|---|
| Install the patched app in BlueStacks and copy the 107 MB OBB | Task 6 | Yes |
| Create a signing key and choose its password | Task 5 | Yes. The user types the password |
| Turn on `adb reverse` for port 8787 | Task 7 | Yes |
| Write the test preference into the **new** app with `run-as` | Task 9 | Yes |
| Download `apksigner` or `zipalign` | Only if risk 1 happens | Maybe |
| Download frida-gadget (x86) for hooks | Only if risks 2, 4 or 7 need it | Maybe |
| Install `typescript` from npm for type checks | Optional | No |
| Create Cloudflare resources, turn on R2 (perhaps with a payment method) and deploy | After milestone 1 | Yes, separately |
| Host Rovio's balancing, language, icon and video files on a public server | Before deploying | **Yes, a decision for the user.** They belong to Rovio, even when edited |

No part of this plan contacts Rovio's servers, uses a Rovio secret or changes the original app.
