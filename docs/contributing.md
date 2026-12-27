---
title: Contribute
description: How to add findings, and what must stay out of the project.
---

# Help document the game

The aim is to write down how the whole game works, so that this project and other
game restoration projects can use it.

## What to document

| Area | Status |
| --- | --- |
| [Preserved files]({{ '/preservation.html' | relative_url }}) | Started |
| [File format]({{ '/file-format.html' | relative_url }}) and [types]({{ '/reference.html' | relative_url }}) | Names and numbers complete, meanings mostly not described |
| [Arena and event schedule]({{ '/schedule.html' | relative_url }}) | Complete for the last known file |
| [Asset service]({{ '/asset-service.html' | relative_url }}) | Partly known |
| Login and accounts | Being researched |
| [Arena]({{ '/arena.html' | relative_url }}) | Settings known, matchmaking and scoring being researched |
| Save files | Being researched |
| [Server messages]({{ '/server-messages.html' | relative_url }}) | Fields known, addresses and signing being researched |
| Changing the client's server address | Being researched |
| Battle rules and formulas | Not started |

## Writing up a finding

1. Say which game version and platform you looked at.
2. Say how you know: read from a file, seen in the running game, or worked out from
   the code.
3. Mark guesses as guesses. A gap is more useful than a wrong answer.
4. Describe how something works in your own words. Don't paste decompiled code.

[Open an issue]({{ site.repo_url }}/issues) or a pull request. Each page is a Markdown
file in the `docs` folder.

## Keep out of the project

- Game files, artwork, music or decompiled source code
- Keys, passwords, access tokens and signing certificates
- Save files or recordings that identify a player
