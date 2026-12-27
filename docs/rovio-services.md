---
title: Rovio services
description: Requests and answers for cloud saves, leaderboards, matchmaking and the mailbox.
---

# Rovio services

> Read from the program code of version 3.0.1 and checked by a second reader. **None of it has been
> tested against a running game yet.** Rows marked *likely* are conclusions, not direct readings.
{:.info}

Every address below follows the main Rovio address. Some services put the client ID in the path:

```
{server}/{service}/{version}/{method}
{server}/{service}/{version}/apps/{clientId}/{method}
```

## All services the SDK knows

| Path | Method | Client ID in path | Used by the arena |
| --- | --- | --- | --- |
| `session/1/apps/{clientId}/sessions` | POST | Yes | Yes, [sign-in]({{ '/connection.html' | relative_url }}#sign-in) |
| `configmaster/1/config` | POST | Yes | No |
| `apdrive/2/assets` | POST | Yes | Yes, [downloads]({{ '/asset-service.html' | relative_url }}) |
| `storage/1.0/state` | GET, POST | No | Yes |
| `storage/1.0/states/query` | POST | No | Yes |
| `leaderboard/1.0/level-{level}/query` | POST | No | Yes |
| `leaderboard/1.0/level-{level}` | GET | No | No |
| `leaderboard/1.0/score` | POST | No | No, events only |
| `matchmaking/1.0/attributes` | GET, POST | No | Yes |
| `matchmaking/1.0/match/{function}` | POST | No | Yes |
| `matchmaking/1.0/lobby` | GET | No | Not in recent seasons |
| `messaging/1.0/actor/...` | GET, POST, DELETE | No | No |
| `consent/1/player/consents` | GET, POST | Yes | No |
| `erasure/1/player` | GET, PUT | Yes | No |

Advertising, analytics, push messages and payments use further paths that we did not study.

## Cloud saves

A save is a key, a text value, the name of its encoding, and a hash.

### Read

```
GET /storage/1.0/state?key={key}

[{"hash": "h1", "value": "...", "encoding": "SDKv1"}]
```

The answer must be a list with exactly one entry. Status 404 means there is no save.

### Write

```
POST /storage/1.0/state
key=...&value=...&encoding=SDKv1&hash=h1&force=false

[{"hash": "h2"}]
```

The game sends the last hash it received. Status 409 means the server has a newer save. The rule for
when to send it is *likely* "the hash differs and `force` is not true".

### Read other players

```
POST /storage/1.0/states/query
{"keys": ["..."], "accountIds": ["player-a", "player-b"]}

{"result": [{"accountId": "player-a", "states": [{"encoding": "SDKv2", "value": "..."}]}]}
```

> `states` must have exactly one entry. Leave out players without a save: an empty list makes the
> reader fail.
{:.warning}

| Encoding | Meaning |
| --- | --- |
| `SDKv1` | Compressed, then Base64 |
| `SDKv2` | Plain |

A server can store the value without understanding it. The two saves the game writes are described
under [Saves and opponents]({{ '/saves.html' | relative_url }}).

## Leaderboards

For the arena, the level is the turn ID, for example `pvp_season_29_turn_03`.

```
POST /leaderboard/1.0/level-pvp_season_29_turn_03/query
{"ids": ["player-a", "player-b"]}

{"scores": [
  {"accountId": "player-a", "score": {"points": 350}, "ranking": {"rank": 1}}
]}
```

> The arena **sends** its points to the Chimera server but **reads** them back from this service. A
> replacement server has to connect the two and use the same player IDs in both.
{:.tip}

### Encrypted event scores

`POST leaderboard/1.0/score` is used only for events. Its body is encrypted and has the header `EM: 1`.

1. Take the SHA-1 of the current access token. Its first 16 bytes are the key.
2. Encrypt the JSON with AES-128 in CBC mode, with an IV of zero bytes and normal padding.
3. Encode the result as Base64.

One body can hold several scores. How they are separated is not known.

## Matchmaking

```
POST /matchmaking/1.0/match/get_battle_by_powerlevel_difficulty_01
{"arguments": {...}, "amount": 1}

{"accounts": [{"id": "player-b"}]}
```

The last two digits are the current difficulty. The game sends these facts about the player to
`matchmaking/1.0/attributes`: `pvpturn`, `league`, `timezone`, `activity`, `variance`, `level` and
`powerlevel`.

The game code calls this "offline" matchmaking because the opponent does not have to be online. It
still asks a server. If the server reports an error, the game
[builds its own opponent]({{ '/arena-internals.html' | relative_url }}#finding-an-opponent).

## Mailbox

```
GET /messaging/1.0/actor/{type}-{id}/message

{"messages": [{
  "cursor": "c1",
  "message": {"class": "", "id": "", "from": "", "sender": "", "content": "", "timestamp": 0}
}]}
```

The game asks for messages about once a minute while it runs. An empty list is a valid answer. A
server with one address should never answer 410, which tells the game to move to another server.

| Status | Error number in the game |
| ---: | ---: |
| 205 | 0 |
| 400 | 1 |
| 403 | 2 |
| Other | 3 |

## Not known yet

- The exact nesting of the request bodies for app settings and downloads
- What happens after a save conflict
- How several event scores are separated
- Which ID the mailbox address uses; it is *likely* the account ID
