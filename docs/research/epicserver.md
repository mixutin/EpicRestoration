# Epic server (Chimera backend) client protocol

Static analysis of the x86 `libil2cpp.so`, client 3.0.27463.4821. Addresses are x86 file offsets, which equal virtual addresses. No request was sent and nothing was run on a device.
**[P]** = proved from code or data. **[I]** = inferred. No secret, token or account value appears here.

## 1. Summary

- Seven HTTPS calls under one base URL: 4 GET and 3 POST. [P]
- GET parameters go in the query string. POST bodies are raw protobuf. Every response is raw protobuf. [P]
- There is no app-level compression, encryption or signing on this channel. [P]
- Every message is wrapped in its base type. The concrete message sits inside a length-delimited field (100 to 108). **A response without the right wrapper triggers neither the success nor the error callback.** [P]
- This server only assigns players to leaderboards and flags cheaters. It never sends scores, names or teams. Those come from the Rovio SDK side (`IScoringService.FetchScores`, `IRemoteStorageService.GetPublicPlayerDatas`). Arena needs both. [P]

## 2. Base URL

| Item | Value | Evidence |
|---|---|---|
| Template | `https://{environment}.abh.chimeraws.com/api/{api_version}/` | literal #9906, set in `.ctor` 0xe58062 |
| Environment | always `live`, hard-coded | `Init` 0xe58644, write at 0xe5880c |
| API version | Unity resource `server_api_version` (`Resources.Load<TextAsset>`), trimmed | `Init`; the packed file contains `1.3.5` |
| Final base URL | `https://live-1-3-5.abh.chimeraws.com/api/1.3.5/` | `get_m_serverBaseUrl` 0xe580bf |

If the environment contains `live`, the host label becomes `live-` plus the version with dots replaced by dashes. The path keeps the dots. The result is cached in field 0x28. [P]

If `server_api_version` is missing, `Init` logs an error and returns false, leaving the serializer unset. [P]

**Redirecting the client.** `String.Replace` does nothing when a placeholder is absent, so the template can be replaced by a fixed URL. Keep the trailing `/`, because endpoint names are appended directly. The options are the metadata literal #9906 or a patch of these functions:

| Function | x86 | armeabi-v7a |
|---|---|---|
| `.ctor` | 0xe58062 | 0xf0674c |
| `get_m_serverBaseUrl` | 0xe580bf | 0xf067d8 |
| `GetServiceRequestEndpoint` | 0xe5826b | 0xf069e8 |
| `Init` | 0xe58644 | 0xf06e88 |
| `GetHeaders` | 0xe58d17 | 0xf0770c |

## 3. Endpoints

Mapping from `GetServiceRequestEndpoint` 0xe5826b. Method from the `StartAsynchGetCall` / `StartAsynchPostCall` instantiation used by each caller. [P]

| Method | Path | Request | Response | Client method |
|---|---|---|---|---|
| GET | `auth` | AuthRequestDto | AuthResponseDto | `Authenticate` 0xe58f5c |
| GET | `event/leaderboard` | GetEventLeaderboardRequestDto | GetLeaderboardResponseDto | `GetEventLeaderboard` 0xe59754 |
| GET | `pvp/leaderboard` | GetPvpLeaderboardRequestDto | GetLeaderboardResponseDto | `GetPvpLeaderboard` 0xe5981d |
| GET | `event/boss` | GetBossDefeatLogRequestDto | GetBossDefeatLogResponseDto | `GetBossDefeatLog` 0xe5968b |
| POST | `event/boss` | TrackBossDefeatRequestDto | TrackBossDefeatResponseDto | `TrackBossDefeat` 0xe59aea |
| POST | `event/score` | AddEventScoreRequestDto | AddEventScoreResponseDto | `AddEventScore` 0xe5954b |
| POST | `pvp/score` | AddPvpScoreRequestDto | AddPvpScoreResponseDto | `AddPvpScore` 0xe598e6 |

`status/` is the fallback for an unknown DTO type. None of the seven callers reaches it. `HelloResponse` (wrapper 81) is known to the serializer, but nothing outside the serializer allocates it. [P]

### GET query string

`AppendGetParameters` 0xe5897f reflects over all public properties and appends `Name=Value&` for each, so a trailing `&` is normal. [P]

- Names are the C# property names and are case-sensitive: `LeaderboardId` or `EventLeaderboardId`, plus `v`, `Signature`, `ClientVersion`, `PlatformName`.
- A null value gives an empty string (`Signature=&`). Values that are not strings would also be sent empty, but every GET DTO has only string properties.
- Do not depend on parameter order.

Example: `GET /api/1.3.5/pvp/leaderboard?LeaderboardId=lb1&v=1.3.5&Signature=&ClientVersion=3.0.1&PlatformName=&`

## 4. Headers

`GetHeaders` 0xe58d17 sends the same four headers on every call, GET included. [P]

| Header | Value |
|---|---|
| `Content-Type` | `application/x-protobuf` |
| `PlayerId` | `IIdentityService.SharedId` (Rovio SDK shared account ID) |
| `RovioAccessToken` | `Rcs.Identity.GetAccessToken()` (Rovio SDK session token) |
| `AuthToken` | the `PlayerToken` from the last auth response, or an empty string |

Read header names case-insensitively. The first two identity values come from the identity service, so our replacement for that service decides what they contain. Treat both tokens as secrets and keep them out of logs.

## 5. Auth flow

1. `ContentLoader.WaitAndGotoRootScene` (MoveNext 0xdce570) checks `ClientConfigBalancingData.UseChimeraLeaderboards` (tag 20). If true it calls `Authenticate` at 0xdce96b. [P]
2. `GET auth` is sent with `PlayerId` and `RovioAccessToken`. The server should check that they belong together.
3. On success, `OnAuthSuccess` 0xe590bd stores `PlayerToken` in field 0x18 and `UnencryptedRovioId` in 0x1c, then subscribes `InvalidateAndRefreshAuth` to the identity service's `OnLoggedIn` event. [P]
4. On a later login event, `InvalidateAndRefreshAuth` 0xe594c6 clears the token and authenticates again with no callbacks. [P]

Consequences:

- **No token means no request.** Any call other than auth is dropped with a warning when the token is empty (0x1607f50 to 0x1608004). No callback fires. [P]
- **An auth failure is only logged** (0xdceb8e). There is no retry until the next login event. [P]
- **A rejected token is not refreshed.** `TokenExpired` and `InvalidToken` have no special handling: `ServerFailHandler` 0xe58c2f only logs. Issue tokens that outlive a play session. [P for the code, I for the advice]
- **The request queue is unused.** `m_serverCallQueue` is created and enumerated for logging, and no code was found that adds to it. [P within the index's xrefs]
- `UnencryptedRovioId` is polled by `WorldMapStateMgr.SetupRovioId`, saved in the player profile and in prefs key `rovioid`, and used by `SocialWindowUI`. Return a stable, non-empty support ID. [P]

`UseChimeraLeaderboards` is **true** for the `rovio` and `chimera` rows of the archived live balancing table and absent (false) for `kunlun`. [P] The PvP submit and pull code does not test this flag itself, so turning it off leaves arena calls without a token and they are dropped. Keep it on. [P]

## 6. Serialization

With environment `live`, the serializer is `BinarySerializerProtoBufPrecompiledImpl` wrapping `ABHModelSerializer` (protobuf-net, precompiled). The `dev` and `test` environments would use Newtonsoft JSON, but `Init` always sets `live`. [P]

`ABHModelSerializer.knownTypes` maps every request DTO to key 58 (`BaseRequestDto`) and every response DTO to key 59 (`BaseResponseDto`). [P] So a body always starts at the base type, and the concrete type is a nested message. The generated writers and readers use the same tags as the `[ProtoMember]` attributes for all DTOs below. [P]

Writers omit null strings and zero numbers or enums, so **a missing field means 0**. [P]

### Schema (proto2 notation)

```proto
message BaseRequest {
  // exactly one of these
  optional GetBossDefeatLogRequest getBossDefeatLog = 100; // GET only, never in a body
  optional AddEventScoreRequest    addEventScore    = 101;
  optional TrackBossDefeatRequest  trackBossDefeat  = 102;
  optional AddPvpScoreRequest      addPvpScore      = 103;
  optional GetLeaderboardRequest   getLeaderboard   = 106; // GET only
  optional AuthRequest             auth             = 108; // GET only, empty

  optional string v             = 90; // API version, "1.3.5"
  optional string signature     = 92; // never set
  optional string clientVersion = 93;
  optional string platformName  = 94; // never set
}

message AddPvpScoreRequest {
  optional string eventId          = 1; // "{seasonNameId}_turn_{NN}"
  optional int32  score            = 2; // points just gained, not the total
  optional int32  matchMakingScore = 3; // player level
  optional int32  league           = 4; // PvpLeague
  optional int32  scoreType        = 5; // ScoreSourceType
  optional int32  luckyCoins       = 6; // current lucky_coin balance
}

message AddEventScoreRequest {
  optional string eventId           = 1; // EventManagerBalancingData.NameId
  optional int32  score             = 2;
  optional int32  matchMakingScore  = 3;
  optional int32  gameplayEventType = 4; // GameplayEventType
  optional int32  scoreType         = 5; // ScoreSourceType
  optional int32  luckyCoins        = 6;
}

message TrackBossDefeatRequest  { optional string eventLeaderboardId = 1; }
message GetBossDefeatLogRequest { optional string eventLeaderboardId = 1; }
message GetLeaderboardRequest {
  optional string leaderboardId = 1;
  // subtype wrappers: 1000 = event, 1001 = pvp (both empty)
}
message AuthRequest {}

message BaseResponse {
  // exactly one of these, matching the endpoint
  optional HelloResponse            hello            = 81; // unused
  optional GetBossDefeatLogResponse getBossDefeatLog = 100;
  optional AddEventScoreResponse    addEventScore    = 101;
  optional TrackBossDefeatResponse  trackBossDefeat  = 102;
  optional AddPvpScoreResponse      addPvpScore      = 103;
  optional GetLeaderboardResponse   getLeaderboard   = 106;
  optional AuthResponse             auth             = 108;

  optional uint32 serverTimeUtc = 93;
  optional string clientIp      = 94;
  optional int32  result        = 200; // RESTResultEnum, 7 = Success
}

message AuthResponse {
  optional string playerToken        = 90;
  optional string unencryptedRovioId = 91;
}
message PlayerFlag { optional string playerId = 1; optional bool cheater = 2; }
message AddEventScoreResponse    { repeated PlayerFlag leaderboard = 1; optional string leaderboardId = 2; }
message AddPvpScoreResponse      { repeated PlayerFlag leaderboard = 1; optional string leaderboardId = 2; }
message GetLeaderboardResponse   { repeated PlayerFlag leaderboard = 1; }
message BossDefeat { optional string playerId = 1; optional uint32 value = 2; }
message GetBossDefeatLogResponse { repeated BossDefeat bossDefeatLog = 1; }
message TrackBossDefeatResponse  {}
message HelloResponse            { optional string userToken = 1; }
```

Message names such as `PlayerFlag` are ours. In the client they are `KeyValuePair` entries of a `Dictionary<string,bool>` or a `List<KeyValuePair<string,uint>>`.

### Enums [P]

| Enum | Values |
|---|---|
| RESTResultEnum | 0 Fail, 1 Timeout, 2 TokenExpired, 3 ApiVersionExpired, 4 DataNotFound, 5 DatabaseError, 6 SignatureError, **7 Success**, 8 BalancingError, 9 InvalidToken, 10 BalancingVersionExpired, 11 TimestampExpired, 12 PvpDisabled |
| PvpLeague | 1 Wood, 2 Stone, 3 Silver, 4 Gold, 5 Platin, 6 Diamond |
| ScoreSourceType | 0 EventBattle, 1 EventBattleBoosted, 2 EventCampaignFallback, 3 EventCollectible, 4 PvpObjectiveEasy, 5 PvpObjectiveMedium, 6 PvpObjectiveHard, 7 PvpBattle, 8 PvpBattleBoosted, 9 LeaderboardUpdate |
| GameplayEventType | 0 Boss, 1 Campaign, 2 Invasion |

### Serializer addresses (`ABHModelSerializer`)

| DTO | Write | Read |
|---|---|---|
| BaseRequestDto | 0x3b65fb | 0x3b86d4 |
| AddPvpScoreRequestDto | 0x3b79cd | 0x3b9df0 |
| AddEventScoreRequestDto | 0x3b70cd | 0x3b95dc |
| TrackBossDefeatRequestDto | 0x3b7806 | 0x3b9c02 |
| BaseResponseDto | 0x3bb00f | 0x3bcf3b |
| AuthResponseDto | 0x3bccf8 | 0x3bf263 |
| GetLeaderboardResponseDto | 0x3bc9e2 | 0x3bee2a |
| AddPvpScoreResponseDto | 0x3bc636 | 0x3be93d |
| AddEventScoreResponseDto | 0x3bc142 | 0x3be308 |
| GetBossDefeatLogResponseDto | 0x3bbe2c | 0x3bdf48 |
| TrackBossDefeatResponseDto | 0x3bc4ee | 0x3be7f5 |

### Test vectors

Made-up values, hand-encoded from the schema above. They have not been decoded by the game. `serverTimeUtc` = 1700000000.

| Message | Hex |
|---|---|
| Auth OK (`tok`, `player-a`) | `e20611d20503746f6bda0508706c617965722d61e80580e2cfaa06c00c07` |
| AddPvpScore OK (a, b, `lb1`) | `ba06130a050a016110000a050a0162100012036c6231e80580e2cfaa06c00c07` |
| GetLeaderboard OK (a, b flagged) | `d2060e0a050a016110000a050a01621001e80580e2cfaa06c00c07` |
| TrackBossDefeat OK | `b20600e80580e2cfaa06c00c07` |
| GetLeaderboard, result 2 | `d20600c00c02` |
| Request: AddPvpScore | `ba061a0a0e736561736f6e5f7475726e5f30311032180a200128073003d20505312e332e35ea0505332e302e31` |

## 7. What each response must contain

Common rules, from `DeserializeResponse` 0xde4397 [P]:

| Rule | If broken |
|---|---|
| Correct subtype wrapper present, even if empty | cast gives null, "Empty Response" is logged, **no callback** |
| `result` = 7 | omitted means 0 (Fail), so the error callback gets 0 |
| `result` between 0 and 12 | enum exception, **no callback** |
| Player IDs unique inside a `leaderboard` | `ICollection.Add` on a Dictionary rejects duplicates, so parsing fails: **no callback** [I for the exception, P for the Add call] |

Write the wrapper field first, then 93, 94 and 200. This is the order the client's own writer uses. [P]

| Endpoint | Needed fields | Why |
|---|---|---|
| `auth` | `playerToken` non-empty, `unencryptedRovioId` non-empty | without a token every later call is dropped |
| `pvp/score` | `leaderboardId` non-empty, `leaderboard` with **at least 2 entries** | `UpdatePvpLeaderboard` 0x587742 rejects anything else (count check at 0x58786e) |
| `pvp/leaderboard` | `leaderboard` with at least 2 entries | same function, using the locally stored ID. A missing list raises a null reference (0x58feb0) |
| `event/score` | `leaderboardId` non-empty, `leaderboard` with at least 2 entries | `UpdateEventLeaderboard` 0x555b15, check at 0x555c49 |
| `event/leaderboard` | `leaderboard` with at least 2 entries | its success lambda (0x561f6a) passes the locally stored ID and this list to the same `UpdateEventLeaderboard` |
| `event/boss` GET | `bossDefeatLog` entries | an empty list is null on the client: it logs a warning and carries on |
| `event/boss` POST | wrapper and `result` only | the callback logs `serverTimeUtc` |

`serverTimeUtc` is read only for that log line, and `clientIp` is read by nothing outside the serializer. Neither is required. [P]

### Leaderboard semantics (arena)

`UpdatePvpLeaderboard` replaces the stored leaderboard ID, clears the opponent, cheater and score lists, then handles each entry [P]:

1. If the bool is true, the ID is added to `CheatingOpponents`. **The bool is a cheater flag.** The entry is still added as an opponent.
2. If the ID equals the player's own `SharedId`, it is skipped as an opponent. The list may therefore include the player.
3. Otherwise it is added to `CurrentOpponents` with an empty score.

It then calls `GetLeaderboardScores` 0x58326b, which asks the Rovio-side services for public player data and for scores keyed by the turn's `NameId`. IDs in `leaderboard` must be the same `SharedId` values those services know.

The 2-entry minimum counts raw entries, so the player plus one other ID passes. For an empty arena, fill the board with bot IDs that the scoring and public-profile services also answer for. [I]

### When arena calls happen

- **Submit:** `PvPTurnManagerGameData.HandleScoreChanged` 0x70e53d adds the gained points locally, then calls `SubmitPvPTurnScore` 0x5866d3 with the same delta. It is sent only if a PvP turn is available, the turn state is 1, and the current score is not 0 (`IsSubmitAllowed` 0x586ac4). [P]
- **Pull:** `PullLeaderboardUpdate` 0x588747 is called from `ArenaCampStateMgr.RequestLeaderboardUpdate` and `PvPTurnResultUI.Start`. With no stored leaderboard ID there is no request. A stored opponent list of 2 or more with no ID is treated as a "legacy" board and skips this server. [P]
- So the first `pvp/score` call of a turn is what must create or join a leaderboard. [I]
- `eventId` is `String.Format("{0}_turn_{1}", seasonNameId, turn.ToString("00"))` (0xe59a36), for example `..._turn_03`. [P]

### Boss log

`OnGetBossDefeatLogSuccess` 0x55e9e7 skips entries whose uint is below the team's `LastProcessedBossDefeat`. It also skips players outside the team unless `OneWorldBoss` is set. [P] The uint is probably a Unix time of the defeat. [I]

## 8. Errors and transport

Transport is `UnityEngine.WWW(url, postData, headers)` in a coroutine (`SendRequest` MoveNext 0x16074be). [P]

| Situation | Client behavior |
|---|---|
| `WWW.error` not empty | logs it, calls the error callback with **1** (Timeout). The body is ignored |
| Body parsed, `result` other than 7 | `ServerFailHandler` logs, then the error callback gets the result number |
| Body cannot be parsed or has the wrong wrapper | logs only, **no callback** |
| No auth token | logs only, **no callback, no request** |

- Return HTTP 200 for application errors and put the code in `result`. `WWW.error` is expected to be set for 4xx and 5xx, which would hide the code. [I: Unity engine behavior, not checked in `libunity.so`]
- There is no timeout or retry in this code. [P]
- `PullLeaderboardUpdate`'s error handler falls back to fetching scores for the opponents already stored. If there are none it passes the code to the UI. [P]
- When `UpdatePvpLeaderboard` rejects a board, it still reports 7 (Success) to the UI callback, so a bad board looks like an empty arena, not an error. [P]
- `PvpDisabled` (12) has no special handling in the code paths read here. [P within those paths]

## 9. Signing

`WebRequestParameterSignatureImpl` exists: salted SHA-256 over the request data, added as a `signature` URL parameter (0x1365a03, 0x1365948). **The Epic server client does not use it.** [P]

- `DIContainerInfrastructure.GetWebRequestParameterSignatureService` 0x108c73c has no direct callers.
- `BaseRequestDto.set_Signature` is called only by the deserializer. The same is true of `set_PlatformName`.
- `CreateDto` 0x15ec4cb sets only `v` and `ClientVersion`, and `SendRequest` builds the URL without the signature service.

The salt is returned by the lambda at 0x1091271. Our server does not need it. Because requests are unsigned, the server must validate scores itself (rate, range, league, active turn).

## 10. Worker checklist

1. Route on method and path: `event/boss` has two meanings.
2. Read `PlayerId`, `RovioAccessToken` and `AuthToken` from headers, on GET too.
3. Return `application/x-protobuf` with HTTP 200 and always include the correct wrapper.
4. On auth, verify the session with our identity service, then issue a long-lived token bound to `PlayerId`.
5. On `pvp/score`, find or create the player's board for `eventId` and league, add the delta, and return at least 2 unique IDs.
6. Store scores where the replacement for the Rovio scoring service can read them, or the two will disagree.
7. Accept missing numeric fields as 0.

## 11. Not determined

| Question | How to settle it |
|---|---|
| Exact `ClientVersion` value | It is `Version.StoreVersion` (0x11d4fe6). The packed `store_version` file says `3.0.1`. Log one request against `wrangler dev` |
| Whether `WWW.error` is set for 4xx/5xx, and whether gzip responses are decoded | Return 401, then a gzip body, from a local server. Watch for "Failed to authenticate with errorcode 1" |
| Whether plain `http://` works in the patched app | Point the template at `http://10.0.2.2:8787/` or the host IP and look for the auth call |
| Whether the test vectors decode in the game | Serve the auth vector. "Authentication succesfull" in the log means it decoded |
| How the original server chose opponents, board size and cheaters | Not in the client. The request offers league, level, lucky coins and score source as inputs |
| Meaning of the boss log uint | Hook `WorldBossWasAttackedLogic` 0x55efb6 with a known value |

Scripts used: `scratchpad/abe/agents/epicserver/` (`tags.py` extracts wire tags, `keys.py` serializer keys, `vec.py` test vectors, `cfg.py` the config flag).
