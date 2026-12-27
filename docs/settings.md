---
title: Settings
description: Every rule a host can change, with its original value, limits and presets.
---

# Settings

A host can change {{ site.data.settings.size }} settings on the admin page. `classic` keeps the original rules as
far as we know them. `friends` suits a private group, and `solo` suits one player with bots.

> The settings are built and checked against the game's data files. **Their effect in the running game has not been tested yet.**
{:.warning}

{% assign parts = "server,data" | split: "," %}{% for part in parts %}
{% if part == "server" %}## Work immediately

Saving one of these on the admin page is enough.
{% else %}## Need new game files

The game reads these rules from its data files. After changing one, download `rules.json` from the admin page and run
`make_data.py`, as described in the [host guide]({{ site.repo_url }}/blob/main/server/README.md#5-settings).
{% endif %}
{% assign groups = site.data.settings | where: "appliesTo", part | group_by: "group" %}{% for g in groups %}
### {{ g.name }}

<table><thead><tr><th>Setting</th><th>Allowed</th><th>classic</th><th>friends</th><th>solo</th></tr></thead><tbody>
{% for s in g.items %}<tr><td><strong>{{ s.label | escape }}</strong><br><code>{{ s.key }}</code><br>{{ s.help | escape }}</td><td>{{ s.range }}</td><td>{{ s.classic | escape }}</td><td>{% if s.friends != s.classic %}<strong>{{ s.friends | escape }}</strong>{% else %}{{ s.friends | escape }}{% endif %}</td><td>{% if s.solo != s.classic %}<strong>{{ s.solo | escape }}</strong>{% else %}{{ s.solo | escape }}{% endif %}</td></tr>
{% endfor %}</tbody></table>
{% endfor %}{% endfor %}

Values in bold differ from `classic`.
