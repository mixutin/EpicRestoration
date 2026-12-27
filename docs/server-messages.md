---
title: Server messages
description: The messages between the game and Chimera's game server, with field numbers.
---

# Server messages

The game talks to two backends. [Rovio's services]({{ '/rovio-services.html' | relative_url }}) handle
accounts, saves and downloads. A second one, built by the game's developer Chimera, handles arena
scores, event scores and bosses. This page covers the second one.

> Read from the program code of version 3.0.1 and checked by a second reader. **None of it has been
> tested against a running game yet.** Rows marked *likely* are conclusions, not direct readings.
{:.info}

## Requests

All paths follow the [Chimera address]({{ '/connection.html' | relative_url }}#three-separate-addresses).

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `auth` | Sign in |
| POST | `pvp/score` | Add arena points and get a leaderboard |
| GET | `pvp/leaderboard` | Read an arena leaderboard |
| POST | `event/score` | Add event points and get a leaderboard |
| GET | `event/leaderboard` | Read an event leaderboard |
| POST | `event/boss` | Report a boss defeat |
| GET | `event/boss` | Read the list of boss defeats |

POST bodies and all answers are plain protobuf. GET requests put the same fields in the address, with
the exact names used below:

```
GET pvp/leaderboard?LeaderboardId=lb1&v=1.3.5&Signature=&ClientVersion=3.0.1&PlatformName=&
```

There is no compression, encryption or signature. `Signature` exists as a field, but the game never
fills it in. `v` is the API version.

### Headers

| Header | Value |
| --- | --- |
| `Content-Type` | `application/x-protobuf` |
| `PlayerId` | The player ID from Rovio sign-in |
| `RovioAccessToken` | The Rovio access token |
| `AuthToken` | The token from `auth`, or empty |

### Rules for a server

| Rule | If it is broken |
| --- | --- |
| Always include the right numbered sub-message, even if it is empty | The game does nothing: neither success nor error |
| Send `Result` 7 for success | The game treats it as an error |
| Use only result codes 0 to 12 | The game does nothing |
| List each player once | The answer *likely* cannot be read |
| Put errors in `Result` and answer with status 200 | The game *likely* sees every other status as a timeout |

The game signs in once at startup. If that fails, it sends no arena or event requests until the next
Rovio sign-in. It never renews a rejected token by itself, so a token should outlast a long session.

## Every request

A request is always written as `BaseRequestDto`. Exactly one of the numbered sub-messages
says what kind of request it is.

```
message BaseRequestDto {
  oneof request {
    GetBossDefeatLogRequestDto getBossDefeatLog = 100;
    AddEventScoreRequestDto    addEventScore    = 101;
    TrackBossDefeatRequestDto  trackBossDefeat  = 102;
    AddPvpScoreRequestDto      addPvpScore      = 103;
    GetLeaderboardRequestDto   getLeaderboard   = 106;
    AuthRequestDto             auth             = 108;
  }
  string v             = 90;
  string Signature     = 92;
  string ClientVersion = 93;
  string PlatformName  = 94;
}
```

`oneof` is used here as a description. In the game these are C# subclasses.

## Every response

```
message BaseResponseDto {
  oneof response {
    HelloResponse               hello            = 81;
    GetBossDefeatLogResponseDto getBossDefeatLog = 100;
    AddEventScoreResponseDto    addEventScore    = 101;
    TrackBossDefeatResponseDto  trackBossDefeat  = 102;
    AddPvpScoreResponseDto      addPvpScore      = 103;
    GetLeaderboardResponseDto   getLeaderboard   = 106;
    AuthResponseDto             auth             = 108;
  }
  uint32 ServerTimeUtc  = 93;
  string ClientIp       = 94;
  RESTResultEnum Result = 200;
}
```

### Result codes

> Success is 7, not 0. If the field is missing, it reads as 0, which is `Fail`.
{:.tip}

| Value | Name |
| ---: | --- |
| 0 | `Fail` |
| 1 | `Timeout` |
| 2 | `TokenExpired` |
| 3 | `ApiVersionExpired` |
| 4 | `DataNotFound` |
| 5 | `DatabaseError` |
| 6 | `SignatureError` |
| 7 | `Success` |
| 8 | `BalancingError` |
| 9 | `InvalidToken` |
| 10 | `BalancingVersionExpired` |
| 11 | `TimestampExpired` |
| 12 | `PvpDisabled` |

## Sign in

```
message AuthRequestDto  { }                          // no fields of its own
message AuthResponseDto {
  string PlayerToken        = 90;
  string UnencryptedRovioId = 91;
}
```

## Arena

```
message AddPvpScoreRequestDto {
  string EventId           = 1;
  int32  Score             = 2;
  int32  MatchMakingScore  = 3;
  PvpLeague League         = 4;
  ScoreSourceType ScoreType = 5;
  int32  LuckyCoins        = 6;
}
message AddPvpScoreResponseDto {
  map<string, bool> Leaderboard = 1;
  string LeaderboardId          = 2;
}
```

The game sends a score, not a replay of the battle. A server can only check that a score is
plausible, which matters for public servers.

| League | Name |
| ---: | --- |
| 1 | `Wood` |
| 2 | `Stone` |
| 3 | `Silver` |
| 4 | `Gold` |
| 5 | `Platin` |
| 6 | `Diamond` |

## Events

```
message AddEventScoreRequestDto {
  string EventId                      = 1;
  int32  Score                        = 2;
  int32  MatchMakingScore             = 3;
  GameplayEventType GameplayEventType = 4;
  ScoreSourceType ScoreType           = 5;
  int32  LuckyCoins                   = 6;
}
message AddEventScoreResponseDto {
  map<string, bool> Leaderboard = 1;
  string LeaderboardId          = 2;
}
```

| Event type | Name |
| ---: | --- |
| 0 | `Boss` |
| 1 | `Campaign` |
| 2 | `Invasion` |

| Score type | Name |
| ---: | --- |
| 0 | `EventBattle` |
| 1 | `EventBattleBoosted` |
| 2 | `EventCampaignFallback` |
| 3 | `EventCollectible` |
| 4 | `PvpObjectiveEasy` |
| 5 | `PvpObjectiveMedium` |
| 6 | `PvpObjectiveHard` |
| 7 | `PvpBattle` |
| 8 | `PvpBattleBoosted` |
| 9 | `LeaderboardUpdate` |

## Leaderboards

The answers list player IDs without scores or names. The game gets those from
[Rovio's leaderboard and save services]({{ '/rovio-services.html' | relative_url }}), so both backends must
use the same IDs. A leaderboard needs at least two players.

The `bool` marks a player as a **cheater**. The player stays on the board. The list may include the
player who asked.

```
message GetLeaderboardRequestDto {
  string LeaderboardId = 1;
  // Field 1000 makes it an event leaderboard, field 1001 an arena leaderboard.
  // Both are empty messages.
}
message GetLeaderboardResponseDto {
  map<string, bool> Leaderboard = 1;
}
```

## Bosses

```
message TrackBossDefeatRequestDto  { string EventLeaderboardId = 1; }
message TrackBossDefeatResponseDto { }
message GetBossDefeatLogRequestDto { string EventLeaderboardId = 1; }
message GetBossDefeatLogResponseDto {
  map<string, uint32> BossDefeatLog = 1;             // a list of pairs in the game
}
```

## Not known yet

- How the original server chose the players on a leaderboard, and how many
- What the number in a boss defeat means; it is *likely* a time
- How the game treats error statuses such as 401 and 500
