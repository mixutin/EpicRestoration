---
title: Self-hosting
description: The plan for running your own server, changing the rules and using admin tools.
---

# Host your own server

> **This is the plan. None of it is built yet.** Names and defaults will change.
{:.warning}

The goal is a complete server that anyone can run, to play alone or with friends.
You choose the rules, and you control your own players and data.

## Where it will run

| | Cloudflare Workers | VPS or home computer |
| --- | --- | --- |
| Good for | No machine to look after | Full control of the data |
| Setup | Deploy from the command line | Start one Docker container |
| Storage | Cloudflare D1 | One SQLite file |

Both will use the same game code and settings. Only the storage and startup parts
will differ.

## Settings for the host

Every change to the original rules will be a setting. A `classic` preset will keep
the original rules, so changes are always a choice.

| Group | Examples |
| --- | --- |
| Access | Private with invite codes, or open; player limit |
| Progress | Experience, coin and loot multipliers; energy costs |
| Arena | Season length, energy, matchmaking range, league rewards, number of bots |
| Events | Which events run, how often, and how strong bosses are |
| Shop | Prices and offers, using in-game currency only |
| Friends | Friend battles, gifts, shared bosses, clans |

The game downloads its [balance tables and schedule]({{ '/game-data.html' | relative_url }})
from its server, so many of these may need no change to the game itself. We still
have to test which edited values it accepts.

## Admin tools

- Give or remove coins, gems, items and experience, for yourself or another player
- Start or end an arena season or event
- Send gifts and announcements
- Reset, remove or ban a player
- Back up and restore the server

Admin actions will need a separate admin login and will be written to a log. The
host will create the first admin during setup, and there will be no default password.

How changes reach a player depends on how the game merges its save with the server's
copy. That is still being researched.

## Multiplayer

| Feature | Expected work |
| --- | --- |
| Arena against friends' saved teams | Server, if the original arena code can be reused |
| Shared boss with a common health bar | Server, if the original boss event can be reused |
| Clans and clan leaderboards | Server and new screens in the game |
| Co-op raids | Server and new screens in the game |
| Live battles | Large change to the game's battle code |

## What you will need to supply

Your own copy of the game. The project will provide the server and a patch, not the
game or its artwork.
