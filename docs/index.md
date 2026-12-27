---
title: Overview
---

# Bringing Angry Birds Epic back online
{:.no_toc}

The Android game still runs, but arena and events are gone. This project is
building a new server, and a patch for your own copy of the game, to restore them.
{:.lead}

**There is nothing to play or download yet.** We are working out what the game
expects from its server.

We also document everything we learn about the game, so other restoration
projects can use it. [You can help]({{ '/contributing.html' | relative_url }}).

## Milestones

<ol class="milestones">
{% for m in site.data.milestones %}<li{% if m.state == "In progress" %} class="now"{% endif %}><div><h3>{{ m.name }} <span class="state">{{ m.state }}</span></h3><p>{{ m.text }}</p></div></li>
{% endfor %}</ol>

## What we know so far

- The arena code is still inside version 3.0.1 of the game.
- The last scheduled arena season ended on 3 January 2021, so a new server has to
  supply new dates.
- Arena appears to use other players' saved teams controlled by the game, not live
  battles.

The [asset service notes]({{ '/asset-service.html' | relative_url }}) describe how the game downloads its data.

## How it will work

- **Server:** our own code, which you will be able to host on Cloudflare Workers or a
  VPS. See the [self-hosting plan]({{ '/self-hosting.html' | relative_url }}).
- **Client:** a patch applied to a copy of the game you already have, installed as
  a separate app beside the original.

We don't share the game, its artwork or any keys.
