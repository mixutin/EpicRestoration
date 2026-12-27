---
title: Arena
description: How arena seasons are configured, which switches control them and what is still unknown.
---

# Arena

Arena seasons are defined by one table that the server sends. The rules below are the values
in the last file, with the names used in the game's code, where the arena is called PvP.

## Why it closed

There are two separate mechanisms in the game:

1. **The schedule.** A season runs only between `SeasonStartTimeStamp` and
   `SeasonEndTimeStamp`. The last season ended on 3 January 2021, and no later one exists.
2. **A shutdown switch.** The `GameConstants` table has a row named
   `ActivateArenaSunset`. In both the packed file and the last downloaded file its value is
   missing, which reads as **off**.

> The data points to the schedule running out, not to the switch. We have not yet tested
> whether a new season is enough to open the arena.
{:.tip}

The server can also answer with result code 12, `PvpDisabled`.

## Season settings

One row of [`PvPSeasonManagerBalancingData`]({{ '/reference.html' | relative_url }}#PvPSeasonManagerBalancingData)
describes one season. These are the values for season 29.

| Setting | Value | Same in all 29 seasons |
| --- | --- | --- |
| `SeasonTurnAmount` | 10, one per week | No: 10 to 14 |
| `MaximumMatchmakingPlayers` | 24 | Yes |
| `MaxLeague` | 6 | Yes |
| `TimeTillMatchmakingBattleRefreshes` | 1,200 | Yes |
| `HourOfDayToRefreshEnergyAndObjectives` | 20 | Yes |
| `MaxMatchmakingDifficulty` | 3 | Yes |
| `OfflineGetBattleFunction` | `get_battle_by_powerlevel_difficulty_{value_1}` | 26 of 29 |
| `RerollResultRequirement` | 10 `friendship_essence` | Yes |
| `RerollResultCostIncrease` | 10 | Yes |
| `RerollResultCostMax` | 50 | Yes |
| `TrophyId` | 9 | No |

`MatchmakingStrategy` and the online matchmaking fields are missing from every season, so
the game uses its built-in defaults for them.

### Leagues and rewards

| League | Name | Weekly reward table |
| ---: | --- | --- |
| 1 | Wood | `loot_pvp_reward_wood` |
| 2 | Stone | `loot_pvp_reward_stone` |
| 3 | Silver | `loot_pvp_reward_silver` |
| 4 | Gold | `loot_pvp_reward_gold` |
| 5 | Platinum | `loot_pvp_reward_platinum` |
| 6 | Diamond | `loot_pvp_reward_diamond` |

The reward tables are matched to the leagues by their order and names.

| Final rank | Stars |
| --- | ---: |
| 1 to 3 | 3 |
| 4 to 10 | 2 |
| 11 to 19 | 1 |
| 20 to 25 | 0 |

Six seasons use a different star table. Points also unlock rewards in season 29: 25,000,
150,000 and 300,000 points give `loot_arena_rewards_tier_01`, `_02` and `_03`.

### Season states

| Value | `PvPSeasonState` |
| ---: | --- |
| -1 | `Invalid` |
| 0 | `Pending` |
| 1 | `Running` |
| 2 | `Finished` |
| 3 | `FinishedWithoutPoints` |
| 4 | `FinishedAndResultIsValid` |
| 5 | `FinishedAndConfirmed` |

## Related constants

From the `GameConstants` table in the last downloaded file.

| Constant | Value |
| --- | --- |
| `PvpMaxPowerlevelDiff` | 150 |
| `NumberOfPromotedPlayers` | 5 |
| `EnergyRefreshTimeInSeconds` | 900 |
| `ReviveBirdsPvpRequirement` | 15 `lucky_coin` |
| `RerollPvpObjectivesRequirement` | 10 `lucky_coin` |
| `RerollPvpObjectivesCostMax` | 50 |
| `ArenaPointBoostVideoTimeSpan` | 43,200 |
| `EnableFriendLeaderboards` | true |

`EnergyRefreshTimeInSeconds` may also apply outside the arena.

## Computer opponents

The game can make its own opponents. The `SocialEnvironment` table sets how often each kind
appears and how strong it is.

| | Easy | Medium | Hard |
| --- | --- | --- | --- |
| Chance setting | none, so probably the rest | 40 | 20 |
| Level difference | -2 | -1 | 0 |
| Mastery difference | -1 | 0 | 0 |
| `sets` | 0 | 1 | 2 |
| `high_average` | 0 | 1 | 1 |

This is useful for small servers, where there may not be enough players to fill a league.

## Daily objectives

The `PvPObjectives` table has 111 objectives built from 24 kinds of goal, such as
`winRow`, `notUseRage` and `killBannerInEnemyTurn`. All of them are listed under
[`ObjectivesRequirement`]({{ '/reference.html' | relative_url }}#enum-ObjectivesRequirement).

## Not known yet

- The built-in matchmaking defaults
- How an opponent's team is stored and sent
- How arena points are calculated
- What `TimeTillMatchmakingBattleRefreshes` is measured in (probably seconds)
