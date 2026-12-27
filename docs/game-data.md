---
title: Tables
description: Every table in the game's two balance files, with row counts.
---

# Tables

The game keeps almost all of its rules in two downloadable files: birds, pigs,
items, battles, shops and events. The names and row counts below were read from the last
copies the original server sent to version 3.0.1.

Select a table to see its fields. The [file format]({{ '/file-format.html' | relative_url }}) page
explains how to read and write them.

## Main balance file

`live_SerializedBalancingDataContainer_3.0.1.bytes`, compressed on 2019-06-28,
51 tables. Every type name ends in `BalancingData`, which is left out here.

| Table | Rows |
| --- | ---: |
| [`Banner`]({{ '/reference.html' | relative_url }}#BannerBalancingData) | 3 |
| [`BannerItem`]({{ '/reference.html' | relative_url }}#BannerItemBalancingData) | 484 |
| [`BasicItem`]({{ '/reference.html' | relative_url }}#BasicItemBalancingData) | 322 |
| [`Battle`]({{ '/reference.html' | relative_url }}#BattleBalancingData) | 1852 |
| [`BattleHint`]({{ '/reference.html' | relative_url }}#BattleHintBalancingData) | 19 |
| [`BattleParticipantTable`]({{ '/reference.html' | relative_url }}#BattleParticipantTableBalancingData) | 1519 |
| [`Bird`]({{ '/reference.html' | relative_url }}#BirdBalancingData) | 47 |
| [`Boss`]({{ '/reference.html' | relative_url }}#BossBalancingData) | 6 |
| [`BuyableShopOffer`]({{ '/reference.html' | relative_url }}#BuyableShopOfferBalancingData) | 391 |
| [`ChronicleCaveBattle`]({{ '/reference.html' | relative_url }}#ChronicleCaveBattleBalancingData) | 524 |
| [`ChronicleCaveBattleParticipantTable`]({{ '/reference.html' | relative_url }}#ChronicleCaveBattleParticipantTableBalancingData) | 1895 |
| [`ChronicleCaveFloor`]({{ '/reference.html' | relative_url }}#ChronicleCaveFloorBalancingData) | 26 |
| [`ChronicleCaveHotspot`]({{ '/reference.html' | relative_url }}#ChronicleCaveHotspotBalancingData) | 312 |
| [`ClassItem`]({{ '/reference.html' | relative_url }}#ClassItemBalancingData) | 207 |
| [`ClassSkin`]({{ '/reference.html' | relative_url }}#ClassSkinBalancingData) | 116 |
| [`ClientConfig`]({{ '/reference.html' | relative_url }}#ClientConfigBalancingData) | 3 |
| [`CollectionGroup`]({{ '/reference.html' | relative_url }}#CollectionGroupBalancingData) | 15 |
| [`ConditionalInventory`]({{ '/reference.html' | relative_url }}#ConditionalInventoryBalancingData) | 19 |
| [`ConsumableItem`]({{ '/reference.html' | relative_url }}#ConsumableItemBalancingData) | 55 |
| [`CraftingItem`]({{ '/reference.html' | relative_url }}#CraftingItemBalancingData) | 33 |
| [`CraftingRecipe`]({{ '/reference.html' | relative_url }}#CraftingRecipeBalancingData) | 148 |
| [`CustomMessage`]({{ '/reference.html' | relative_url }}#CustomMessageBalancingData) | 15 |
| [`DailyLoginGifts`]({{ '/reference.html' | relative_url }}#DailyLoginGiftsBalancingData) | 71 |
| [`Enchanting`]({{ '/reference.html' | relative_url }}#EnchantingBalancingData) | 121 |
| [`Equipment`]({{ '/reference.html' | relative_url }}#EquipmentBalancingData) | 312 |
| [`EventItem`]({{ '/reference.html' | relative_url }}#EventItemBalancingData) | 59 |
| [`ExperienceLevel`]({{ '/reference.html' | relative_url }}#ExperienceLevelBalancingData) | 99 |
| [`ExperienceMastery`]({{ '/reference.html' | relative_url }}#ExperienceMasteryBalancingData) | 100 |
| [`ExperienceScaling`]({{ '/reference.html' | relative_url }}#ExperienceScalingBalancingData) | 28 |
| [`GachaShopOffer`]({{ '/reference.html' | relative_url }}#GachaShopOfferBalancingData) | 232 |
| [`GameConstants`]({{ '/reference.html' | relative_url }}#GameConstantsBalancingData) | 99 |
| [`Hotspot`]({{ '/reference.html' | relative_url }}#HotspotBalancingData) | 538 |
| [`Inventory`]({{ '/reference.html' | relative_url }}#InventoryBalancingData) | 266 |
| [`LoadingHint`]({{ '/reference.html' | relative_url }}#LoadingHintBalancingData) | 50 |
| [`LootTable`]({{ '/reference.html' | relative_url }}#LootTableBalancingData) | 2044 |
| [`MasteryItem`]({{ '/reference.html' | relative_url }}#MasteryItemBalancingData) | 47 |
| [`MiniCampaign`]({{ '/reference.html' | relative_url }}#MiniCampaignBalancingData) | 11 |
| [`Pig`]({{ '/reference.html' | relative_url }}#PigBalancingData) | 506 |
| [`PigTypePowerLevel`]({{ '/reference.html' | relative_url }}#PigTypePowerLevelBalancingData) | 40 |
| [`PowerLevel`]({{ '/reference.html' | relative_url }}#PowerLevelBalancingData) | 100 |
| [`PremiumShopOffer`]({{ '/reference.html' | relative_url }}#PremiumShopOfferBalancingData) | 76 |
| [`PvPObjectives`]({{ '/reference.html' | relative_url }}#PvPObjectivesBalancingData) | 111 |
| [`ResourceCostPerLevel`]({{ '/reference.html' | relative_url }}#ResourceCostPerLevelBalancingData) | 528 |
| [`SalesManager`]({{ '/reference.html' | relative_url }}#SalesManagerBalancingData) | 214 |
| [`Score`]({{ '/reference.html' | relative_url }}#ScoreBalancingData) | 1 |
| [`SetFusion`]({{ '/reference.html' | relative_url }}#SetFusionBalancingData) | 10 |
| [`Shop`]({{ '/reference.html' | relative_url }}#ShopBalancingData) | 56 |
| [`Skill`]({{ '/reference.html' | relative_url }}#SkillBalancingData) | 792 |
| [`SocialEnvironment`]({{ '/reference.html' | relative_url }}#SocialEnvironmentBalancingData) | 1 |
| [`SplashScreen`]({{ '/reference.html' | relative_url }}#SplashScreenBalancingData) | 18 |
| [`ThirdPartyId`]({{ '/reference.html' | relative_url }}#ThirdPartyIdBalancingData) | 114 |

## Event file

`live_SerializedEventBalancingDataContainer.bytes`, compressed on 2019-01-31,
5 tables. The [schedule]({{ '/schedule.html' | relative_url }}) is decoded from these.

| Table | Rows |
| --- | ---: |
| [`BonusEvent`]({{ '/reference.html' | relative_url }}#BonusEventBalancingData) | 173 |
| [`Event`]({{ '/reference.html' | relative_url }}#EventBalancingData) | 41 |
| [`EventManager`]({{ '/reference.html' | relative_url }}#EventManagerBalancingData) | 217 |
| [`EventPlacement`]({{ '/reference.html' | relative_url }}#EventPlacementBalancingData) | 140 |
| [`PvPSeasonManager`]({{ '/reference.html' | relative_url }}#PvPSeasonManagerBalancingData) | 29 |
