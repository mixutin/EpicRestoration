---
title: Saves and opponents
description: The private and public player saves, and what makes an arena opponent valid.
---

# Saves and opponents

> Read from the program code of version 3.0.1 and checked by a second reader. **None of it has been
> tested against a running game yet.** Rows marked *likely* are conclusions, not direct readings.
{:.info}

The game stores two versions of a player in the [cloud save service]({{ '/rovio-services.html' | relative_url }}#cloud-saves).

| Key | Type | Who needs it |
| --- | --- | --- |
| `privateprofile` | [`PlayerData`]({{ '/reference.html' | relative_url }}#PlayerData), the full save | Only the player |
| `publicprofile` | [`PublicPlayerData`]({{ '/reference.html' | relative_url }}#PublicPlayerData), a short version | Arena opponents and friends |

Both are protobuf data written as Base64. The game adds a prefix to each key, so a server should
treat keys as plain text.

> **Never share a private save.** It has fields for the login email, password and access tokens.
> Do not attach one to a bug report.
{:.warning}

## The public save

| Field | Name | Contents |
| ---: | --- | --- |
| 1 | `SocialId` | Empty when the game writes it |
| 2 | `Inventory` | Story items and player statistics only |
| 3 | `Birds` | Each bird with its level and gear |
| 4 | `ChronicleCave` | Cave progress |
| 5 | `LocationProgress` | Progress by location |
| 6 | `LastSaveTime` | Seconds since 1970 |
| 7 | `Level` | Player level |
| 8 to 10 | `SocialPlayerName`, `SocialAvatarUrl`, `EventPlayerName` | Names and picture |
| 11 | `Banner` | Arena banner with its level and parts |
| 12 | `PvPIndices` | Which birds fight, as positions in `Birds` |
| 13 to 15 | `PvPRank`, `League`, `Trophy` | Arena standing |
| 16 | `WorldBoss` | Boss event progress |
| 17 | `RandomDecisionSeed` | Seed for random choices |

## What makes an opponent valid

The save is ignored unless `Birds`, `Inventory` and `LocationProgress` are all there. An empty
`LocationProgress` is not written at all, so it needs at least one entry.

The game then checks each bird that will fight:

| Check | Limit |
| --- | --- |
| Bird level | 99 |
| Class level | The highest mastery rank |
| Weapon and off-hand level | Bird level plus 2 |
| Weapon and off-hand enchantment | The highest allowed for the item |
| Team power, including the banner | 1.25 times the player's own |

The power limit comes from `PvpMaxPowerlevelDiff`, which is 150:

```
abs(2 * opponent - own) / own > 1.5   means too strong
```

There is no lower limit. A weak opponent always passes.

> A save without `PvPIndices` passes these checks, but the missing list *likely* crashes the match. A
> server should refuse such a save.
{:.warning}

## Making computer opponents

A server can offer a bot like any other player: a player ID, a public save and a score. The bot needs
three birds with weapons and off-hand items, a banner, `PvPIndices` and one `LocationProgress` entry.
Because the power limit depends on the player, a server should pick bots by strength.

## Not known yet

- When the game replaces its own save with the cloud copy
- How two different saves are merged
- How team power is calculated
