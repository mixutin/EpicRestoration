# Rovio SDK (RCS) protocol

Target: version 3.0.27463.4821. Method: offline static analysis of x86 `libRCSSDK.so` and `libil2cpp.so`. Nothing was run and no server was contacted.
Labels: **[P]** proved from disassembly or files, **[I]** inferred, **[?]** not determined.
Addresses are x86 virtual addresses. `N:` marks the native library, `M:` the managed one. In `libRCSSDK.so`, file offset = address below 0x12d8a60, otherwise address - 0x1000.
No client secret, token, account ID or key is quoted here.

## 1. Short answer

1. One base URL drives every service. It is `IdentitySessionParameters.ServerUrl`, and the game fills it from one string in `libRCSSDK.so`. [P]
2. The game uses `Rcs.Identity`, not `Rcs.Session`. Login is `POST /session/1/apps/{clientId}/sessions` and only HTTP 200 counts. [P]
3. App configuration responses are signed with HMAC-SHA256 keyed by the client secret. The Worker needs that secret, or the client needs a new one. [P]
4. Transport is HTTP/1.1 over TLS 1.2 at most, with full certificate checks and no pinning. [P]
5. The bundled roots are from June 2017. Let's Encrypt's ISRG Root X1 is there; no Google Trust Services root is. Append roots to the bundle. [P for contents]
6. Nothing found needs a feature Workers lack. [I]

## 2. Base URL

| Item | Where |
|---|---|
| Default `https://cloud.rovio.com` | N: string 0x10e9d26, pointer 0x12e5018 (`rcs::Application::SERVER_PRODUCTION`) |
| Native getter | N: `Rcs_Application_ServerProduction_get` 0x352600 |
| Managed getter | M: `Rcs.Application.get_ServerProduction` x86 0x129ba05, ARM 0x13ad4dc |
| Assignment | M: `BeaconConnectionMgr.Init` 0x1157bca: getter call 0x1157dad, `set_ServerUrl` call 0x1157dc1 |
| `set_ServerUrl` | M: x86 0x12fa450, ARM 0x1416dbc |

`ServerUrl` is an ordinary parameter, so it can be overridden: change the string (once per ABI) or patch the assignment. [P]
Do not end it with a slash, because the URL builder always adds one. [P]

Native parameter struct, 12 bytes per string: ServerUrl 0x00, ClientId 0x0c, ClientVersion 0x18, ClientSecret 0x24, Locale 0x30, DistributionChannel 0x3c, Definition 0x48, BuildId 0x54. The game sets channel `GooglePlay`; ID and secret come from `DIContainerConfig.GetSkynestClientIdAndSecret` (M: 0x108b86e). [P]

### URL construction [P]

`ServiceRequest::getRequest` N: 0x54f150, constructor 0x54e080 (service, version, method, app flag):

    {ServerUrl}/{service}/{version}/{method}                    app flag off
    {ServerUrl}/{service}/{version}/apps/{clientId}/{method}    app flag on

## 3. Common request rules

| Topic | Behaviour | Evidence |
|---|---|---|
| Auth headers | `X-Access-Token: {accessToken}` and `Rovio-Sgs: {segments}` | [P] N: 0x5dc590 |
| Not used by the game | `Rovio-Access-Token`, `Rovio-App-Env` (Session path) | [P] N: 0x72ccf0 |
| No tokens at all | Request is not sent; an exception is raised locally | [P] N: 0xb9b260 |
| 401 on any service | The client handles 401 specially and re-issues the request once rebuilt ("on relogin") for GET, POST, PUT and DELETE | [P] N: 0xbab430, 0xba9690, 0xba7590, 0xbacf40 |
| Retry limit after 401 | Not determined. Never answer 401 to a freshly issued token | [?] |
| Request signing | None on the services below, except `clientSignature` at login | [P] for those read |
| `SecureBody` (`X-Request-Id/Timestamp/Hash`) | Exists at N: 0x532490; its users were not traced | [?] |
| Timeout | 30 s default, applied as connect timeout | [P] N: 0xd8c800, 0xd8cce8 |
| Compression | Accepts every encoding curl was built with | [P] N: 0xd8cf10 |
| Redirects | Followed | [P] N: 0xd8cf10 |
| User-Agent | None set | [P] no such curl option call |

## 4. Endpoint overview

App = `apps/{clientId}/` inserted after the version.

| Path | App | Verb | Native function |
|---|---|---|---|
| `session/1/apps/{clientId}/sessions` | in path | POST JSON | `IdentityImpl::login` 0x5ce060 |
| `session/1/time` | yes | GET | `NetworkTime::sync` 0x51d550 (no game caller) |
| `identity/2.0/profile/own` | no | GET | 0x60d630 |
| `identity/2.0/refresh` | no | POST form | 0x60af60 |
| `identity/2.0/access` | no | POST form | 0xd190f0 (legacy level 1) |
| `configmaster/1/config` | yes | POST JSON | `AppConfiguration::fetch` 0x7b78c0 |
| `apdrive/{1 or 2}/assets` | yes | POST or GET | `AssetsImpl::loadMetadata` 0x87f520 |
| `storage/1.0/state` | no | GET | 0x8b4f40 |
| `storage/1.0/state` | no | POST form | `sendKeyValue` 0x8aed80 |
| `storage/1.0/states/query` | no | POST JSON | `getFromAccounts` 0x8b73d0 |
| `leaderboard/1.0/score` | no | POST JSON | 0xafe990, batch 0xaefee0 |
| `leaderboard/1.0/level-{level}` | no | GET | fetchScore 0xb04160 |
| `leaderboard/1.0/level-{level}/query` | no | POST JSON | fetchScores 0xb13e30 |
| `leaderboard/1.0/level-{level}/match` | no | GET | matchmake 0xb22f40 |
| `leaderboard/1.0/level-{level}/query/top` | no | GET | 0xb2f050 |
| `matchmaking/1.0/attributes` | no | GET, POST | 0xaa23b0, 0xaa3fb0 |
| `matchmaking/1.0/match/{matcher}` | no | POST JSON | `matchUsers` 0xaa6de0 |
| `matchmaking/1.0/lobby` | no | GET | 0xacd7e0 |
| `matchmaking/1.0/lobby/{name}/match` | no | POST JSON (`timeout`) | joinLobby 0xad18e0 |
| `matchmaking/1.0/lobby/{name}/cancel` | no | **GET** | leaveLobby 0xacb080 |
| `messaging/1.0/actor/{type}[-{id}][/message]` | no | see 11 | `Messaging::Impl` |
| `consent/1/player/consents` | yes | GET, POST | 0x7c5820, 0x7c7d50 |
| `erasure/1/player`, `player/erase`, `player/cancel` | yes (first proved) | GET, PUT, PUT | 0x7e6010, 0x7e1ef0, 0x7e4040 |
| `push2/1/...` | yes | [?] | 0x9eac60 |
| `hoarder/1/events/apps/...` | no | POST | 0xc2cb40 (analytics) |
| `logs/tracer/1` | yes | POST | 0x53e9a0, only if login config enables it |
| `ads/1.0/...`, `attribution/1/...` | [?] | [?] | 0x67e120, 0x863ce0 |
| `wallet/3.0/...`, `catalog/3.0/products`, `codes/1.0/...`, `reward/1.0/...` | no | mixed | payment, not studied further |
| `apcatalog/1/providers/{p}/products` | yes | [?] | payment |

The `level-` prefix is static string 0x1308870 (`level`) followed by `-`. That the operand after it is the level name is inferred from the signatures. [I]

### What the game calls [P]

Identity login, AppConfiguration.Fetch, Assets, Storage Get/Set, Leaderboard (fetch, matchmake, submit), OfflineMatchmaker, OnlineMatchmaker, Mailbox, Friends, Payment, Ads, Analytics, PushNotifications and the consent/erasure dialogs. It does **not** call `Rcs.Session` or `Rcs.NetworkTime`.

## 5. Login and identity

`POST {ServerUrl}/session/1/apps/{clientId}/sessions`

Request: an `access` object, plus `refresh: {token}` when a refresh token is stored. [P] (N: 0xd17040, 0x5ce060)

| `access` field | Note |
|---|---|
| clientId, clientVersion | from parameters |
| clientSignature, clientSalt | hash over the client secret with a random salt (N: 0x550e20). The server may ignore them [I] |
| persistentGuid, installationId | device identity; candidates for the guest account key [I] |
| deviceType, os, osVersion, sdkVersion, fusionVersion | device info |
| distributionChannel, utcOffset, definition, buildId | appear conditional |

Response, HTTP 200 only (compare at N: 0x5cf53d):

| Field | Type | Evidence |
|---|---|---|
| userAuth.accessToken | string | [P] N: 0xc23a86 |
| userAuth.refreshToken | string | [P] N: 0xc23bbd |
| userAuth.expiresIn | int, seconds | [P] N: 0xc23cea; unit [I] |
| segments | array of integers, joined into `Rovio-Sgs` | [P] N: 0xc22bde |
| profile | object, see below | [P] N: 0x5d0133 |
| config | object; `sdkDebugLoggingEnabled` is read | [P] N: 0x5d0292, 0x5d0991 |

Send all of them. Which ones may be missing without an error was not tested. [?]

Profile keys seen in the parser (N: 0x61ade0) and its static table (N: 0x2d6c90 onward): `accountId`, `publicAccountId`, `email`, `isConfirmed`, `personal`, `abid`, `facebook`, `nickName`; avatars as `{url, hash, dimension, size}`; social entries as `{provider, id, socialAttributes: {avatarUrl, name}}`. The exact nesting and the avatar array's name are not confirmed. [?]

Suggested minimal response [I]:

    {"userAuth":{"accessToken":"...","refreshToken":"...","expiresIn":86400},
     "segments":[],"config":{},
     "profile":{"accountId":"...","publicAccountId":"...","personal":{}}}

### Errors [P]

| Status | Client |
|---|---|
| 400, 401, 403, 412 | each has its own branch (N: 0x5cf562 to 0x5cf5d0) |
| 401 | with a stored refresh token: clears it and logs in again without it; otherwise fails |
| other | fails; JSON `message` is used for the text |
| 200 with bad JSON | "Login failed: Invalid response string" |

Managed result: `IdentityServiceBeaconImpl.DoOnLoginError` (M: 0x10f2af0) clears the profile and raises `OnLoginError`. `BeaconConnectionMgr` (M: 0x1158c66) marks the player as not logged in and can show a login or registration error. The Chimera requests also carry this access token in their `RovioAccessToken` header (M: 0xe58d17). [P]

Legacy refresh sends form fields `level1RefreshToken` and `refreshToken` and drops the token on 403. [P]

## 6. App configuration (signed)

`POST /configmaster/1/apps/{clientId}/config`. Body keys: `request`, `variables`, `app`. Their nesting is not confirmed, so do not validate it. [?]

Response [P] (N: 0x7bab50):

    {"configuration":"<base64 of the JSON text>","signature":"<see below>"}

Signature:

1. key = client secret, right-padded with `=` to 32 characters
2. message = the `configuration` base64 string itself, not the decoded JSON
3. signature = standard base64 of HMAC-SHA256(key, message), cut at the first `=`
4. the client compares the strings exactly

Failure: the error callback logs and sets `m_IsInitialized` to true (M: 0xe2fec5), so the service counts as ready without data; that handler raises no dialog. [P] Whether startup waits for it is not determined. [?]

Network time uses the same scheme: `{time, signature}` over the decimal time string (N: 0x520470). The game does not call it.

## 7. Assets metadata and download

`POST /apdrive/{v}/apps/{clientId}/assets` with `request`, `variables`, `app`, `names`, or GET with `name` parameters, chosen by backend. `backendToApiVersion` (N: 0x878170) returns "1" or "2"; one enum value throws as deprecated. The backend value the game uses was not read, so serve both versions and both verbs. [P for mapping, ? for value]

| Response field | Rule |
|---|---|
| assets[].name, assets[].hash | non-empty string |
| assets[].cdnURL or url | non-empty string |
| assets[].size | int64, compared with the downloaded size |
| failedAssets[] | array of names |

Parsers N: 0x8ab660, 0x8aad00. The handler accepts 200 and 404 (N: 0x897300). [P]

Download: plain GET of the URL. HEAD is used to look for `Accept-Ranges: bytes`; resuming sends `Range: bytes=N-`. Wrong size or checksum fails the asset (N: 0xcc3bc0). [P] The checksum algorithm (N: 0x8ad480; a separate MD5 helper is at 0x8adbd0) is not confirmed. [?]

## 8. Storage (player save and public profile)

Keys are sent as a literal scope prefix `[my]/[client]/` plus the key name, with characters outside an allowed set escaped (N: 0x8aeaa0, 0x8b0660). Set, get and query all use the same `buildKey`, so the server can treat the key as an opaque string per account. [P for shared builder, I for escaping]

| Call | Request | Response |
|---|---|---|
| get | GET `state?key=` | array with exactly one `{hash, value, encoding}` |
| set | POST form: `key`, `value`, `encoding`, `hash`, `force` (`true`/`false`) | array with one element holding the new `hash` |
| query | POST JSON `{keys, accountIds}` | `{result:[{accountId, states:[{encoding, value}]}]}`, one state each |

Value encoding "SDKv1" is compressed (N: 0xbc0f30) then base64; "SDKv2" is plain. Store value and encoding unchanged and return them. [P] The compression format is not determined. [?]

| Status | Client error (N: 0x8b9fb0) |
|---|---|
| 400 | 0 |
| 404 | 1 |
| 409 | 2, conflict callback |
| -2 | 5 |
| other | 3 |

Concurrency: the client caches the last hash per key and sends it. If it differs from the stored one and `force` is not `true`, return 409. [I] The hash looks opaque to the client. [I]

## 9. Leaderboard

Submit body: `score` with `level`, `points` and extra properties. Headers include `Content-type: application/json` and `EM: 1`. Several queued scores go out as a multi-JSON body, so the server must accept more than one JSON value; the separator was not read. [P / ?]

| Call | Input |
|---|---|
| match | query `amount`, `offset` |
| query | JSON `ids`, `type`, `query`, `noCache` (some optional) |
| query/top | query `amount` |

Response for all fetches (N: 0xb47440), HTTP 200 required [P]:

    {"scores":[{"accountId":"...","score":{"points":123},"ranking":{"rank":1}}]}

Other members of `score` become score properties. fetchScore uses element 0.
Without a token, submissions are cached in `skynest_game_scores_*` and sent later. A 4xx appears to drop queued scores and other failures keep them. [I]

## 10. Matchmaking

| Call | Request | Response (200 required) |
|---|---|---|
| set attributes | `{attributes:{...}}` | status only |
| get attributes | none | `{attributes:{...}}` |
| match users | `{arguments:{...}, amount}` | `{accounts:[{id}]}` |
| list lobbies | none | `{lobbyRooms:[{name}]}` |
| join lobby | `{timeout}` | accounts with `id` |

Status rule N: 0xaa96e0; parsers 0xaa9200, 0xae6e80. The client then loads opponents' public data through storage `states/query`. [P for calls]

## 11. Messaging and mailbox

`Rcs.Mailbox` uses service `messaging`, version 1.0 and actor type `u` (N: 0xa102f0), so paths look like `messaging/1.0/actor/u-{id}/message`. That the ID is the account ID is inferred. [I]

Verb argument in `performRequest` (N: 0xa20980): 0 = DELETE, 1 = GET, 2 = POST. [P]

| Operation | Verb | Notes |
|---|---|---|
| tell (send) | POST | response `id` |
| ask | POST | `wait=true` |
| fetch | GET | `amount`, `backwards=true`, cursor |
| fetchMany | POST | `{requests:[{actor, cursor, backwards, amount}]}` to `batch/message` |
| delete | DELETE | `id` |
| query actor | GET | |

Fetch response:

    {"messages":[{"cursor":"...","message":{"class":"","id":"","from":"","sender":"","content":"","timestamp":0}}]}

- Header `Node-Key` carries a cached node, or `_index`. Status 410 with JSON `node` saves the node and retries. A single-origin server never needs 410. [P]
- Error map (N: 0xa35ad0): 205 -> 0, 400 -> 1, 403 -> 2, other -> 3. [P]
- Monitoring starts at initialisation (M: 0x73ca8e) and polls on a 60-second timer (N: 0xa0ef50). [P for the timer constant] Each online player costs about one request a minute. [I]

## 12. Consent and erasure

`GDPRManager` only runs both prompts if the dialog is supported **and** the balancing value `EnableGDPR` is set (M: 0x1542dd6, 0x154266e). Both use a retry-until-success helper that shows an error. Serving balancing data with `EnableGDPR` false avoids both services. [P for the condition, I for the advice]

## 13. TLS

| Item | Finding |
|---|---|
| Library | curl 7.46.0 with a 2015-era BoringSSL [P] |
| Versions | TLS 1.x selected; 1.2 is the highest, no 1.3 [P / I from strings] |
| Verification | peer and host checks at curl defaults (on); no pinning option set [P] |
| Default curves | P-256, then P-384 (table N: 0x11874e4, used at 0xf5b4fa); no X25519 [P] |
| Ciphers | ECDHE with ECDSA or RSA, AES-GCM and CHACHA20 available [P] |
| ALPN | HTTP/1.1 only; no nghttp2 [P] |
| SNI | expected: the connect code tests for an IP literal first (N: 0xf2ea07), as stock curl does before setting SNI. The call itself was not identified [I] |
| Bundle | asset `data/certificates/cacert.pem`, copied to `files/cacert.pem` once per run (N: 0xd90640, 0xd90b20) [P] |

### Bundled roots (156, Mozilla data of 7 June 2017) [P]

| Root | Present | Expiry |
|---|---|---|
| ISRG Root X1 | yes | 2035-06-04 |
| ISRG Root X2 | no | |
| DST Root CA X3 | yes | 2021-09-30, expired |
| GlobalSign Root CA (R1) | yes | 2028-01-28 |
| GlobalSign R3 | yes | 2029-03-18 |
| GlobalSign ECC R4 | yes | 2038-01-19 |
| Comodo AAA | yes | 2028-12-31 |
| Baltimore CyberTrust | yes | 2025-05-12, expired |
| DigiCert, USERTrust, Amazon 1 to 4 | yes | not listed here |
| GTS Root R1 to R4 | no | |
| SSL.com | no | |

Outcome [I]:

- Let's Encrypt: accepted if the served chain reaches ISRG Root X1.
- Google Trust Services: accepted only if the server also sends the cross-signed root that chains to GlobalSign Root CA, and only until January 2028.
- `workers.dev`: Cloudflare picks the issuer, so do not depend on it.

**Recommendation:** append GTS Root R1 to R4, ISRG Root X2 and the SSL.com roots to the asset. It is a plain PEM file and is re-copied every run.

## 14. Cloudflare Workers fit

| Need | Verdict |
|---|---|
| HTTP/1.1, TLS 1.2, P-256 | Supported. Do not set the zone's minimum TLS to 1.3 |
| No User-Agent | Zone security features may challenge such clients. Use a skip rule on a custom domain [I] |
| HEAD and Range | Implement both in the R2 asset route |
| Form bodies, multi-JSON body | Parse from text; do not call `request.json()` on score batches |
| `wait=true` | Answer at once, or hold in a Durable Object. The game was not seen using `ask` |
| HMAC-SHA256 | Web Crypto; keep the secret as a Worker secret |
| Raw sockets, UDP, client certificates | None found |

## 15. If a service fails

| Service | Effect |
|---|---|
| Identity | Not logged in; no token, so every other SDK call fails locally |
| App configuration | Error logged, service still marked initialised, no dialog in the handler |
| Assets | Error callback; missing packs unavailable |
| Storage 409 | Conflict callback; the game merges or overwrites [?] |
| Leaderboard submit | Deferred when there is no token |
| Mailbox | Error state; polling continues [I] |

Safe order to build: login, configuration, assets, storage, then leaderboard and matchmaking, then mailbox. Return `{}` with 200 for analytics and push. [I]

## 16. Open items and the test for each

1. **Chain acceptance.** Run a curl limited to TLS 1.2 and P-256 with the extracted `cacert.pem` against our own `workers.dev` and custom host. Then repeat in the patched client.
2. **Request bodies.** Log full requests on our own Worker for config, assets, scores and mailbox. This settles nesting, asset backend, score separator and actor ID.
3. **Required login fields.** Remove one response field at a time and watch for "Invalid response string".
4. **401 loop.** Answer 401 repeatedly on storage and count requests.
5. **Asset checksum.** Serve one known file with an MD5, then a SHA-1, then a SHA-256 hash and see which is accepted.
6. **Startup without configuration.** Return 500 for `configmaster` and see whether the main menu still loads.
