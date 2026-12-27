---
title: Self-hosting
description: Run your own server at home, on a VPS or on Cloudflare, with your own rules and admin tools.
---

# Host your own server

> **The server is built, but the game has not connected to it yet.** Its automated tests pass on Node and on a local
> copy of Cloudflare Workers. Wait for the first game test before you invite friends.
{:.warning}

One server lets you play alone or with friends. You choose the rules, and you control your players and data.

[Open the full host guide]({{ site.repo_url }}/blob/main/server/README.md) for every command.

## Where it runs

| | Home computer or VPS | Cloudflare Workers |
| --- | --- | --- |
| Good for | Full control of the data | No machine to look after |
| Needs | Node 26, or Docker | A Cloudflare account and Wrangler |
| Player data | One SQLite file | Cloudflare D1 |
| Game files | A folder | Cloudflare R2, which may ask for a payment method |
| Tested so far | Node on Windows; Docker not yet | Only on a local copy of Workers |

Both use the same code, database layout and settings.

## What you have to supply

1. **The game:** the APK and OBB of version 3.0.27463.4821. [Preserved files]({{ '/preservation.html' | relative_url }})
   lists the checksums.
2. **Six data files** that the original server sent while it was online.

> The six data files are **not inside the game**, and we cannot share them. A device that played this version may
> still have them. This stops many people from hosting today, and we want to remove the need for them.
{:.warning}

## Start it on your own computer

In the project folder:

```
python -I tools/unpack_game.py path/to/main.4821.com.rovio.gold.obb
python -I tools/make_data.py
cd server
npm run load-data
npm start
```

The server then answers at `http://127.0.0.1:8787`, and only that computer can reach it. There are no packages to install.

## Rules

There are {{ site.data.settings.size }} [settings]({{ '/settings.html' | relative_url }}) and three presets:

| Preset | For |
| --- | --- |
| `classic` | The original rules, as far as we know them |
| `friends` | A private group. You approve new players, and friends can meet in the arena |
| `solo` | One player with bots and faster progress |

You also choose who can join: anyone, people with your invite code, people you approve, or nobody new.

## Admin page

The page is at `/admin` and stays off until you set a password. There is no default password.

| Section | What you can do |
| --- | --- |
| Players | Search, rename, approve, ban and delete |
| Gifts | Give coins, lucky coins, friendship essence, shards and some items to one player or everyone |
| Settings | Change rules, compare presets and download the rules file |
| Arena | See the season, rounds and scores, reset a leaderboard, and turn bots on or off |
| Action log | See every admin change |

[Gifts and currencies]({{ '/gifts.html' | relative_url }}) explains why the amounts are fixed.

## Multiplayer

| Feature | State |
| --- | --- |
| Arena against friends' saved teams | Built on the server, not tested in the game |
| Friends on the same leaderboard | Planned |
| Shared boss with one health bar | Planned |
| Clans and clan leaderboards | Planned, needs new screens in the game |
| Co-op raids | Planned, needs new screens in the game |
| Live battles | Planned last, needs large changes to the battle code |

## Good to know

- **Scores can be faked.** The game reports points, not battles. The server limits them but cannot prove they are honest.
- **A device ID works like a password.** There is no email login yet.
- **Use HTTPS** for any server that others can reach. Without it, logins and saves can be read on the way.
- **The game files belong to Rovio**, even after editing. Think about that before you put them on a public server.
