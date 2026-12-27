---
title: Gifts and currencies
description: Item names for each currency, and the ways the game can receive a gift from a server.
---

# Gifts and currencies

> Read from the program code and data of version 3.0.1. **No gift has been delivered to a running game yet.**
> Statements marked *likely* are conclusions, not direct readings.
{:.info}

## Currency names

| In the game | Item name | Note |
| --- | --- | --- |
| Snoutlings, the coins | `gold` | |
| Lucky Coins | `lucky_coin` | The premium currency |
| Friendship Essence | `friendship_essence` | Not the same as `resource_friendship_essence` |
| Enchantment Shards | `shard` | |
| Event stamina | `event_energy` | At most 15, plus an extension item |
| Arena energy | `pvp_energy` | See [energy]({{ '/arena-internals.html' | relative_url }}#energy) |

Amounts are 32-bit numbers. We found no other upper limit for the first four, but see the lucky coin check below.

## Why amounts are fixed

A gift message does not contain an amount. It names a row in
[`CustomMessageBalancingData`]({{ '/reference.html' | relative_url }}#CustomMessageBalancingData), and that row holds the
items. The original data has 15 such rows. Our data tool adds 30 more, from 10 to 10,000 of each currency.

| Field | Meaning |
| --- | --- |
| `NameId` | Name of the gift |
| `LocaId` | Text shown to the player |
| `LootTableReward` | Items and amounts |
| `AddMessageRequirements` | What the player needs first, such as a bird or a place on the map |

Never rename or remove a row after sending it. Unopened gifts in a save still refer to it.

## Four ways to deliver a gift

| Way | Arrives | Can it pay twice? |
| --- | --- | --- |
| Gift file | At the next start | No, the save remembers opened gifts |
| Mailbox | After about 60 to 90 seconds | Yes, if the server sends it again |
| Changing the cloud save | At the next save | Applied once, but it discards recent play |
| Purchase voucher | About 90 seconds, without a tap | *Likely* not, but it needs Google Play payments |

Our server uses the first, and offers the second as a faster option.

### Gift file

At each start the game downloads a text file, *likely* named `live_CustomMessages.txt`. Each line has a unique key and a
row name:

```
gift-7f3a01;gift_gold_1000
gift-7f3a02;gift_lucky_coin_50
```

1. The game skips lines whose key and row name are already in `AcknowledgedCustomMessages` in the save.
2. It puts the others in the player's mailbox.
3. When the player opens one, the game gives the items and stores the key in the same save.

A key must never be used twice. A repeated key makes the game ignore the rest of the file.

### Mailbox message

The message uses `MessageType` 10, with the row name in `Parameter1`. It is a
[`MessageDataIncoming`]({{ '/reference.html' | relative_url }}#MessageDataIncoming) in Base64, inside the
[mailbox answer]({{ '/rovio-services.html' | relative_url }}#mailbox).

The game never tells the server that a message arrived. A server has to send each gift once and accept that a lost
connection can lose it.

## The lucky coin check

When the game starts with 50,000 or more lucky coins in a save, it can take away lucky coins, coins and essence. The limit
is `LimeGreenValue` in the `GameConstants` table, and a host can raise it with a [setting]({{ '/settings.html' | relative_url }}).

## Not known yet

- Whether the gift file has the expected name
- What the player sees when a gift's text is missing
- Whether the purchase voucher works in a patched copy
