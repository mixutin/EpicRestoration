---
title: Overview
layout: home
---

> **There is nothing to play yet.** The server, admin page and patch tool are built. Next is the first test
> with the real game.
{:.warning}

We also document everything we learn about the game, so other restoration
projects can use it. [You can help]({{ '/contributing.html' | relative_url }}).

## Start here

<ul class="cards">
{% for g in site.data.nav %}{% for item in g.items %}{% unless item.url == "/" %}<li><a href="{{ item.url | relative_url }}">{% include icon.html name=item.icon %}<strong>{{ item.title }}</strong><span>{{ item.text }}</span></a></li>
{% endunless %}{% endfor %}{% endfor %}</ul>

## The road back

<ol class="milestones">
{% for m in site.data.milestones %}<li{% if m.state == "In progress" %} class="now"{% endif %}><div><h3>{{ m.name }} <span class="state">{{ m.state }}</span></h3><p>{{ m.text }}</p></div></li>
{% endfor %}</ol>

## What we know so far

- The arena code is still inside version 3.0.1 of the game.
- The last arena season ended on 3 January 2021, and the game's own shutdown switch is
  off. A new schedule may be enough to reopen the [arena]({{ '/arena.html' | relative_url }}).
- Every serialized field in the game is listed in the
  [type reference]({{ '/reference.html' | relative_url }}).
- Arena appears to use other players' saved teams controlled by the game, not live
  battles.

The [asset service notes]({{ '/asset-service.html' | relative_url }}) describe how the game downloads its data.

## How it will work

- **Server:** our own code, which you host at home, on a VPS or on Cloudflare Workers. See
  [Self-hosting]({{ '/self-hosting.html' | relative_url }}).
- **Client:** a patch applied to a copy of the game you already have, installed as
  a separate app beside the original.

We don't share the game, its artwork or any keys.
