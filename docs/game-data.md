---
title: Game data
description: The format of the game's balance files and the tables inside them.
---

# Game data

The game keeps almost all of its rules in two downloadable files: birds, pigs,
items, battles, shops and events. The names and row counts below were read from the last
copies the original server sent to version 3.0.1.

## File format

- The file is gzip-compressed.
- Inside is one [Protocol Buffers](https://protobuf.dev/) message.
- Field 1 repeats once per table. In each entry, field 1 is the full type name and
  field 2 holds the rows.
- Field 2 of the outer message was `0001` in both files. Its meaning is not
  confirmed.
- Dates are Unix timestamps in seconds.

## Main balance file

`live_SerializedBalancingDataContainer_3.0.1.bytes`, compressed on 2019-06-28,
51 tables. Every type name ends in `BalancingData`, which is left out here.

| Table | Rows |
| --- | ---: |
| `Banner` | 3 |
| `BannerItem` | 484 |
| `BasicItem` | 322 |
| `Battle` | 1852 |
| `BattleHint` | 19 |
| `BattleParticipantTable` | 1519 |
| `Bird` | 47 |
| `Boss` | 6 |
| `BuyableShopOffer` | 391 |
| `ChronicleCaveBattle` | 524 |
| `ChronicleCaveBattleParticipantTable` | 1895 |
| `ChronicleCaveFloor` | 26 |
| `ChronicleCaveHotspot` | 312 |
| `ClassItem` | 207 |
| `ClassSkin` | 116 |
| `ClientConfig` | 3 |
| `CollectionGroup` | 15 |
| `ConditionalInventory` | 19 |
| `ConsumableItem` | 55 |
| `CraftingItem` | 33 |
| `CraftingRecipe` | 148 |
| `CustomMessage` | 15 |
| `DailyLoginGifts` | 71 |
| `Enchanting` | 121 |
| `Equipment` | 312 |
| `EventItem` | 59 |
| `ExperienceLevel` | 99 |
| `ExperienceMastery` | 100 |
| `ExperienceScaling` | 28 |
| `GachaShopOffer` | 232 |
| `GameConstants` | 99 |
| `Hotspot` | 538 |
| `Inventory` | 266 |
| `LoadingHint` | 50 |
| `LootTable` | 2044 |
| `MasteryItem` | 47 |
| `MiniCampaign` | 11 |
| `Pig` | 506 |
| `PigTypePowerLevel` | 40 |
| `PowerLevel` | 100 |
| `PremiumShopOffer` | 76 |
| `PvPObjectives` | 111 |
| `ResourceCostPerLevel` | 528 |
| `SalesManager` | 214 |
| `Score` | 1 |
| `SetFusion` | 10 |
| `Shop` | 56 |
| `Skill` | 792 |
| `SocialEnvironment` | 1 |
| `SplashScreen` | 18 |
| `ThirdPartyId` | 114 |

## Event file

`live_SerializedEventBalancingDataContainer.bytes`, compressed on 2019-01-31,
5 tables. The [schedule]({{ '/schedule.html' | relative_url }}) is decoded from these.

| Table | Rows |
| --- | ---: |
| `BonusEvent` | 173 |
| `Event` | 41 |
| `EventManager` | 217 |
| `EventPlacement` | 140 |
| `PvPSeasonManager` | 29 |

The meaning of the individual fields in each table is not documented here yet.
