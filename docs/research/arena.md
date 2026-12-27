# Arena: availability gates and full loop

Offline static analysis of 3.0.27463.4821. Nothing here has been run on a device.

Marks: **[P]** proved from disassembly or decoded data, **[I]** inferred, **[ND]** not determined.
Addresses are x86 `libil2cpp.so` offsets (file offset = VA). ARM offsets are given for the main hooks.
Sources: `server-archive/live-from-rovio`, `server-archive/packed-in-game`.

## 1. Answer

- The arena is closed because its **season table ran out of dates**. The last season in the live data ended 2021-01-03 20:00 UTC (2019-02-03 in the packed data). With no running or future row, no season object is created and every arena gate fails. [P for code and data, I that nothing else also blocks it]
- The arena sunset switch exists but is **false** in both copies. It is not the cause. [P]
- **Smallest data change:** one currently running row in `PvPSeasonManagerBalancingData`, in the **event** balancing container. No other table has to change. [I, needs the test in section 10]
- Data alone is not enough at runtime. The client also needs an answer to its **server time** request: the arena clock starts at 1970 and never uses the device clock. [P]
- Opponents, battles, energy and points have local paths. Turn results do not finish cleanly without a score server (section 7).

## 2. Gates

| Gate | x86 | ARM | Condition | Now |
|---|---|---|---|---|
| ActivateArenaSunset getter | 0xabb72b | 0xb13aec | `GameConstantsBalancingData["ActivateArenaSunset"].BoolValue` (tag 6) | false live, false packed [P] |
| ActivateShopSunset getter | 0xabb6b4 | | same table | false live, false packed [P] |
| IsCurrentPvPTurnAvailable | 0x574125 | 0x55b5e8 | season object not null, turn object not null, both valid | false [I] |
| IsPvpUnderConstruction | 0x581d9e | 0x56ba48 | `!IsCurrentPvPTurnAvailable` or season state 0 | true [I] |
| CheckForArenaUnderConstructionPopup | 0xe3d51c | 0xee8d80 | no pending season-end popup, and under construction | popup |
| Map node click | 0x12f1d20 | | hotspot active and turn available, else PopupArenaLocked 0x11ee600 | |
| CheckIfArenaUnlocked | 0xa8606e | | player owns item `unlock_pvp` | per player |
| StartRankedMatch | 0xe3c168 | | turn available, opponent set, turn running (0x5741e0) | |

Notes:

- **Keep both sunset rows.** The getters dereference the row, so a missing row raises a null reference. [P]
- Arena sunset users: ArenaCampStateMgr start (0xe47239, shows SunsetModePopup), BaseCampStateMgr.CheckForAdvancedGacha (0xf8add1), WorldMapStateMgr.CheckForButtonMarkers (0x16db009). Shop sunset is used only in CoreStateMgr.SetInitialShopCategory (0xdd6146). [P]
- Under construction in arena start loads UI level `Popup_ArenaUnderConstruction` (0xe46b71). [P]
- CheckPvpUnderConstructionPopupShown (0x58eeab) requires a turn to be available. With no season at all, ShowFeatureLockedPopup(1) therefore shows nothing. [P]
- `ClientConfigBalancingData` has **no arena or sunset field**. The fields compared match in live and packed. For rows rovio and chimera: UseSkynestTimingService true, UseChimeraLeaderboards true, PvPEquipmentLevelDeltaCap 6, EnableProfileMerging true, TimeZonePersistCooldownInSec 120. These flags are unset for kunlun. [P] Key and app fields were left out on purpose.

### Player requirement

No player-level gate was found; it is story progress plus one item.

| Object | Data |
|---|---|
| BasicItem `unlock_pvp` | ItemType 7 |
| Hotspot `hotspot_002_01_arena` | VisibleRequirements: HaveItem (2) `unlock_pvp` 1 |
| ConditionalInventory `unlock_pvp` | DropRequirements: NotHaveItem (3) `unlock_pvp`; HaveUnlockedHotpsot (15) `hotspot_053_battleground` |
| Content | `loot_unlockpvp`, giving `unlock_pvp` and `comic_cutscene_pvp` |

The arena state manager does not start its season loop until the item is owned; it then subscribes to StoryItemGained (0x811a94). [P]

## 3. Season table

Table `PvPSeasonManagerBalancingData` is in `SerializedEventBalancingDataContainer`, not the main container. [P]

| | Live | Packed |
|---|---|---|
| Rows | 29 | 19 |
| First start | 2014-12-14 | 2014-12-14 |
| Last row | pvp_season_29 | pvp_season_19 |
| Last end | 1609704000 (2021-01-03 20:00 UTC) | 1549224000 (2019-02-03 20:00 UTC) |

The 19 shared rows are identical. Turns last 7 days and change on Sunday 20:00 UTC.

| Tag | Field | Season 29 |
|---|---|---|
| 1 | NameId | pvp_season_29 |
| 2 / 3 | SeasonStartTimeStamp / SeasonEndTimeStamp | 1603656000 / 1609704000 |
| 4 | SeasonTurnAmount | 10 |
| 5 | PvPRewardLootTablesPerLeague | loot_pvp_reward_wood, stone, silver, gold, platinum, diamond |
| 6 | PvPBonusLootTablesPerRank | `pvp_bonus_{rank}` |
| 7 | StarRatingForRanking | ranks 1-3: 3, 4-10: 2, 11-19: 1, 20-25: 0 |
| 8, 24, 25 | Reroll cost, increase, max | 10 friendship_essence, +10, 50 |
| 9 | MaximumMatchmakingPlayers | 24 |
| 10 | MaxLeague | 6 |
| 11 | LocaBaseId | pvp_season_29 |
| 12-18 | Online strategy, lobby prefix, timeout, fallbacks | **absent** |
| 19 | OfflineGetBattleFunction | `get_battle_by_powerlevel_difficulty_{value_1}` |
| 20 | TimeTillMatchmakingBattleRefreshes | 1200 |
| 21 | HourOfDayToRefreshEnergyAndObjectives | 20 |
| 22 | MaxMatchmakingDifficulty | 3 |
| 23 | PvpRewardFirstRank | `pvp_firstrankbonus_{levelrange}_<league>` |
| 26 | TresholdRewards | 25000 / 150000 / 300000: loot_arena_rewards_tier_01 / 02 / 03 |
| 27 | TrophyId | 9 |

## 4. Time

PvPSeasonService gets the **server-only** timing service: get_PvPSeasonService 0x1092a62 calls GetServerOnlyTimingService, then SetTimingService. [P]

TimingServiceSkynestOnlyImpl [P]:

| Step | x86 | Behaviour |
|---|---|---|
| Static init | 0x10d96e9 | MinDateTime uses year 0x7b2 = 1970 |
| Constructor | 0x10d71b0 | last server time = MinDateTime |
| GetCurrentTime | 0x10d788a | last server time + elapsed Unity time |
| GetTrustedTime iterator | 0x10d97ae | calls back at once with GetCurrentTime, **no wait and no validity check** |
| TryGetTrustedTime | 0x10d7c8b | always returns true |
| MaybeRequestServerTime | 0x10d7375 | ContentLoader.CheckConnectivityAsync 0xdc9c7e |
| OnServerTimeJsonReceived | 0x10d76b6 | JSON object with key `time` (compared in lower case), integer Unix seconds; parser 0xaf9db2 |

Consequences:

- With no time answer the arena believes it is 1970. No season is running, so GetCurrentSeason returns the first row that starts in the future. With the original table that is `pvp_season_01`, state Pending, so the arena shows under construction. [I from the code above]
- The state loop first runs 0.1 s after init. If the time answer comes later, a new profile can get a **wrong season saved first**. How this recovers is [ND]. Serving only current and future rows should avoid it, because the 1970 lookup then picks the right season. [I] Check old saves too: they refer to a season by NameId.

The other service, TimingServiceSkynestStrictImpl (0xe55a22), is used by general UI. It retries every 0.5 s up to 80 times, then returns untrusted time.

## 5. Season and turn state machine

`PvPSeasonStateMgr.Start` 0x81281a, then InitializePvPSystem 0x811c7e, then `InvokeRepeating("UpdatePvPSeason", 0.1, 5.0)`. Each tick calls OnTrustedTimeReceivedUpdatePvpSeasonState (0x81206a, ARM 0x849a84).

States: -1 Invalid, 0 Pending, 1 Running, 2 Finished, 3 FinishedWithoutPoints, 4 FinishedAndResultIsValid, 5 FinishedAndConfirmed.

| Situation | Action |
|---|---|
| No season object | StartNewSeason 0x589ba3, then StartNewPvPTurn |
| Computed season state -1 | log and return |
| Saved season 0, computed 1 or 3 | set season to 1 |
| Season > 0, saved turn <= 0 | StartNewPvPTurn |
| Turn running, computed turn >= 2 | FinishCurrentPvPTurn 0x582402 |
| Turn finished and season over | TriggerSeasonEnd 0x58219b |
| Season 1 and turn 1 | StartPvPTurn 0x585e4d |

- GetCurrentSeason 0x582e73 (ARM 0x56cb18): first running row, else first row with now < start, else null. [P]
- Turn number 0x58307c: `floor(max(0, now - start) / round((end - start) / turns)) + 1`. The inner division is a 64-bit **integer** division. [P]
- Turn end 0x581ff6: `start + len * max(CurrentSeason, 1)`.
- Turn ID: `<season NameId>_turn_NN`, two digits. The Chimera EventId and the Beacon score board use it (0xe59a36).

Saved player data:

| PvPSeasonManagerData | PvPTurnManagerData |
|---|---|
| 1 NameId | 1 NameId |
| 2 CurrentLeague | 2 CurrentSeason |
| 3 CurrentSeason (this is the turn number) | 3 CurrentScore |
| 4 CurrentSeasonState | 4 CurrentState |
| 5 CurrentSeasonTurn | 5 MatchmakingScoreSubmitted |
| 6 HasPendingDemotionPopup | 6 CurrentOpponents |
| 7 CurrentRank | 7 MatchmakingScore, 8 MatchmakingScoreOffset |
| 8 HighestLeagueRecord | 9 CachedRolledResultWheelIndex, 10 LastUsedPvpEnergy |
| 9 UnderConstructionPopupShown | 11 CurrentMatchingDifficulty, 12 LeaderboardId, 13 CheatingOpponents, 14 StartingPlayerLevel |

## 6. Matchmaking and opponent

1. UpdateMatchmakingOpponent 0xe3eac6: runs if there is no opponent, or 1200 s have passed (device clock).
2. MatchmakeForSinglePvPOpponentOffline 0x58a5a2 calls Rcs.OfflineMatchmaker with OfflineGetBattleFunction. `{value_1}` is CurrentMatchingDifficulty in two digits; the last argument is 1. "Offline" means asynchronous: **it still calls a server**.
3. Result codes: 0 Success, 1 ErrorNetworkFailure, 2 ErrorOtherReason. Any other value throws. [P]
4. On success the client removes its own ID, then reads public profiles through Rcs.Storage.Get (0x10cba38). The storage key is `ConstantsConfig.StoragePublicProfileKey`.
5. IsCheating 0x58c31f checks the profile.

The online lobby strategy is unused in recent seasons because tags 12-18 are absent. The leaderboard is a separate step (section 7).

Attributes sent (0x587355): pvpturn (if given), league, timezone, activity, variance, level, powerlevel.

**Fallback opponent**, GetFallbackPvPOpponent 0x58b264 (ARM 0x5758a8): built locally with 5 birds, a random banner, gear based on the player and league, and 3 of 5 birds chosen. Used for MATCHMAKING_ERROR, NO_OPPONENT_ID, NO_PLAYER_PROFILE and CHEAT_*. [P] It needs an error **callback**. A request that never returns leaves the match button on its spinner. [I]

### Opponent profile: PublicPlayerData (protobuf-net)

| Tag | Field | Tag | Field |
|---|---|---|---|
| 1 | SocialId | 10 | EventPlayerName |
| 2 | Inventory | 11 | Banner {1 NameId, 2 Level, 3 Inventory} |
| 3 | Birds {1 NameId, 2 Level, 3 Inventory, 4 IsUnavaliable} | 12 | PvPIndices |
| 4 | ChronicleCave | 13 | PvPRank |
| 5 | LocationProgress | 14 | League |
| 6 | LastSaveTime | 15 | Trophy |
| 7 | Level | 16 | WorldBoss |
| 8 / 9 | SocialPlayerName / SocialAvatarUrl | 17 | RandomDecisionSeed |

The value is written with the game's string serializer (0x10cc45f). The packed `profile_*.bytes` files are Base64 of a PlayerData protobuf [P], so Base64 is likely here too [I]. A server can store and return the string unchanged.

A served profile is rejected when PvPIndices is missing, a bird is above the level cap, mastery is above max, main or off-hand gear is above the bird's level, enchant is above max, or team power differs by more than PvpMaxPowerlevelDiff (150, percent).

## 7. Battle, energy, score, turn end

| Step | x86 | Behaviour |
|---|---|---|
| Daily refresh | 0xe4338f, 0xe3f843 | after hour 20: SetItem `pvp_energy` **3**, difficulty reset to 0, new objectives [P] |
| Start | 0xe345a9 | needs `pvp_energy`, max 3 birds |
| Battle setup | 0xe34d74 | table `battle_pvp_<league, 2 digits>`, `Battleground_Arena_01`, built from the local opponent object [P] |
| Energy cost | 0x5049f0 | RemoveItem `pvp_energy` 1 (`starting_pvp_fight`) [P] |
| Win | 0x4ff0f7, 0x4ff413 | AddItem `pvp_energy` **1** (refund), difficulty +1 [P] |
| Loss | 0x502638 | no refund seen, difficulty -1 [P] |
| Score | 0x70e53d | added **locally first**, then submitted |
| Submit | 0x5866d3 | Chimera POST `pvp/score`; failure is only logged |
| Board | 0x587742, 0x58326b | Chimera gives members, Beacon gives profiles and scores |

In effect a player has three losses per day, not three fights. [I]

Points come from objectives (`pvp_points_standard`, UpdateObjectives 0x8082a0; 111 objective rows, same count in live and packed) and battle rewards. The exact points per win were not traced. [ND]

### Endpoints

See [epicserver.md](epicserver.md) for the full wire format.

| Call | Server | Request | Response | Needed |
|---|---|---|---|---|
| POST `pvp/score` | Chimera | wrapper 103: 1 EventId, 2 Score, 3 MatchMakingScore, 4 League, 5 ScoreType, 6 LuckyCoins | 1 Leaderboard (player to isCheater), 2 LeaderboardId | id not empty, **at least 2 players** |
| GET `pvp/leaderboard` | Chimera | LeaderboardId | wrapper 106: 1 Leaderboard | at least 2 players |
| OfflineMatchmaker.MatchUsers | Beacon | function, attributes, limit | user IDs | an error is acceptable |
| OfflineMatchmaker.SetAttributes | Beacon | attributes | | sent at init |
| Storage.Get / Set | Beacon | public profile key, account IDs | account to string | real opponents only |
| Leaderboard.FetchScores | Beacon | account IDs, board = turn ID | scores | turn end |
| Server time | Beacon | | JSON `time` | **required** |

Beacon URL paths were not traced here. [ND]

### Turn end

1. FinishCurrentPvPTurn 0x582402: state 2 with points, 3 without. State 3 skips results.
2. Scores are fetched. Success (0x588cb7) runs SetPvPResultValid 0x584010: rank, stars, loot.
3. Error (0x589126, ARM 0x573384): `cmp edi,1; ja` means **only codes 0 and 1 also validate the result**. Rcs names these ErrorNoSuchLevel and ErrorInvalidParameters. **ErrorNetworkFailure (2) and ErrorOtherReason (3) leave it pending.** [P for the compare, I that the Rcs code arrives unchanged]
4. ConfirmCurrentPvPTurn 0x584876 grants league loot and rank bonus locally, then clears the turn.

Rank counts stored scores above the player's own (0x70f61e predicate). An empty board gives rank 1. [I]

League change (0x5837eb): rank <= NumberOfPromotedPlayers (5) gives +1, up to league 6. Missed turns: when `now_turn > saved_turn + 1`, change is `-(now_turn - saved_turn) - 1`, with a floor of league 1 (0x585521, 0x58393e). So one fully missed turn costs 3 leagues as compiled. [P for the arithmetic]

## 8. What works without a server

| Step | No server |
|---|---|
| Season and turn start | **No**, clock is at 1970 |
| Opponent | Yes, local fallback, if the SDK reports an error |
| Battle | Yes [I] |
| Energy cost and win refund | Yes |
| Daily refresh | **No**, needs trusted time |
| Points | Added locally |
| Leaderboard with other players | No |
| Turn result and rewards | **Pending** on a network failure; granted locally once scores succeed or fail with 0 or 1 |
| Season end | Local, once the time is known |

The event container has two sources: the downloaded asset if present, otherwise the packed resource (FinishWithEventBalancingInit 0x108a4f7). The packed copy ends in 2019, so the server must deliver the new container, or the client must be patched with it. [P]

## 9. Smallest server-side change

Serve a new event container with this row. Copy season 29 and change only:

| Field | Value |
|---|---|
| NameId | new, unique (for example `pvp_season_30`) |
| SeasonStartTimeStamp | a past Sunday 20:00 UTC |
| SeasonEndTimeStamp | start + turns * 604800 |
| SeasonTurnAmount | number of weeks |
| LocaBaseId | keep `pvp_season_29`, so existing text is used |

- Leave both sunset rows present and false.
- Answer the server time request.
- Prefer rolling 10-turn seasons over one very long season; limits were not checked.
- Add the next season in advance, or the arena closes again at the end date.

Minimum server set, in order: time, event container, then an **error** for matchmaking (gives local opponents), then FetchScores success with an empty list, then `pvp/score` with at least two players, and last real profiles.

## 10. Runtime tests still needed

1. **Opens:** serve the row and time to a profile with `unlock_pvp`. Hook 0x581d9e, 0x582e73 and 0x81206a (ARM 0x56ba48, 0x56cb18, 0x849a84). Expect false, the new row, and the current date.
2. **Time race:** new profile, delay the time answer 30 s. Read the saved season NameId before and after. Repeat with past rows removed.
3. **Fallback:** return an error for matchmaking, then try no answer at all. Hook 0x58b264 and note the time until it is called.
4. **Turn end:** use a short test season (10-minute turns). Try FetchScores with an empty success, HTTP 404, HTTP 500 and no network. Log the argument of 0x589126 and whether the result popup appears.
5. **Missed turn:** skip one full turn from league 5 and read CurrentLeague. Expect 2.
6. **Old save:** load a profile whose season NameId is no longer in the table.
