---
title: Inside the arena
description: The arena's gates, clock, season states, matchmaking, energy and weekly results, step by step.
---

# Inside the arena

> Read from the program code of version 3.0.1 and checked by a second reader. **None of it has been
> tested against a running game yet.** Rows marked *likely* are conclusions, not direct readings.
{:.info}

Function addresses are for the x86 library `libil2cpp.so` of version 3.0.27463.4821. In that file the
address and the file offset are the same.

## What has to be true

| Check | Address | Passes when |
| --- | --- | --- |
| Turn available | `0x574125` | There is a season and a turn, and both are found in the season table |
| Under construction | `0x581d9e` | It is shown when no turn is available or the season is pending |
| Arena unlocked | `0xa8606e` | The player owns the item `unlock_pvp` |
| Shutdown switch | `0xabb72b` | `ActivateArenaSunset` is off |

With no current or future season in the table, no season is created and the first check fails. This
is what closes the arena today.

> Keep the rows `ActivateArenaSunset` and `ActivateShopSunset`, even though both are off. The game
> reads them without checking that they exist.
{:.warning}

The player gets `unlock_pvp` by reaching `hotspot_053_battleground` in the story. We found no separate
level requirement.

## The clock

The arena uses only the server's time. It starts at 1970 and moves to the right date when the
[time answer]({{ '/connection.html' | relative_url }}#the-time-check) arrives.

The first season check runs 0.1 seconds after the arena starts, so it may run before the answer. The
game then picks the first season that lies in the future. If the table still has the old seasons,
that is season 1. A table with only current and future seasons *likely* avoids this.

## Seasons and turns

The game checks the season every 5 seconds.

1. Use the first season that is running now.
2. If there is none, use the first that has not started.
3. If there is none, the arena stays closed.

A turn lasts one week in every known season:

```
length = (season end - season start) / number of turns
turn   = floor((now - season start) / length) + 1
```

The turn ID joins the season name and a two-digit number, such as `pvp_season_29_turn_03`. Scores use
it on both servers.

| Situation | What the game does |
| --- | --- |
| No saved season | Starts the season and a turn |
| Season running, no turn | Starts a turn |
| Saved turn has ended | Finishes it |
| Season is over | Ends the season |

## Finding an opponent

1. The game asks for an opponent if it has none, or if 1,200 seconds have passed.
2. The server returns player IDs.
3. The game reads the public save of the first one.
4. It checks that save. If the check fails, it builds an opponent itself.

| The game builds its own opponent when | Reason stored |
| --- | --- |
| The request fails | `MATCHMAKING_ERROR` |
| No other player is returned | `NO_OPPONENT_ID` |
| The player has no public save | `NO_PLAYER_PROFILE` |
| The save looks invalid | `CHEAT_...` |
| The opponent is too strong | `POWERLEVEL_DIFFERENCE` |

A built opponent has gear based on the player's level and league, three of five birds, and a random
banner. This means the arena *likely* works with no other players at all.

> The server has to answer, even with an error. If a request never ends, the game *likely* keeps
> showing the loading sign.
{:.tip}

## Energy

| Event | Change to `pvp_energy` |
| --- | ---: |
| Daily refresh, after hour 20 | Set to 3 |
| Starting a fight | -1 |
| Winning | +1 |
| Losing | 0 |

In practice a player can lose three times a day, not fight three times. A win also raises the
opponent difficulty by one, and a loss lowers it.

## Points

Points are added on the phone first. The game then sends **the points just gained**, not the total,
as [`AddPvpScoreRequestDto`]({{ '/server-messages.html' | relative_url }}#arena). It sends them only
while the turn is running and the score is above zero. A failed request is only logged.

The answer must contain a leaderboard ID and at least two players. Otherwise the game ignores the
board but still reports success, so the leaderboard looks empty.

## End of the week

1. A turn without points ends with no result.
2. Otherwise the game asks for the scores of everyone on the board.
3. The player's rank is one plus the number of higher scores.
4. League rewards and rank bonuses are granted on the phone.

| Score request | Result |
| --- | --- |
| Success, even with an empty list | The result is shown |
| Error 0 or 1 | The result is shown |
| Network failure (2) or other error (3) | The result keeps waiting |

### Moving between leagues

| Case | Change |
| --- | --- |
| Rank 1 to 5, with at least one star | Up one league, to a maximum of 6 |
| One whole turn missed, league 4 to 6 | Down three leagues |
| One whole turn missed, league 1 to 3 | No change by this rule |

## What a new season needs

| Field | Value |
| --- | --- |
| `NameId` | A new name, such as `pvp_season_30` |
| `SeasonStartTimeStamp` | A past Sunday at 20:00 UTC |
| `SeasonEndTimeStamp` | Start plus 604,800 seconds for each turn |
| `SeasonTurnAmount` | Number of weeks |
| `LocaBaseId` | An existing one, such as `pvp_season_29`, so its text can be shown |

Everything else can be copied from season 29. If several new seasons share a `LocaBaseId`, they have
the same name in the game, and the end-of-season message is *likely* skipped.

## Not known yet

- Whether one new season and a correct clock are enough to open the arena
- How many points a win gives
- How long the game waits for a matchmaking answer
- What happens to old saves that name a season missing from the table
