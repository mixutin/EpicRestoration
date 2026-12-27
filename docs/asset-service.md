---
title: Asset service
description: How the game downloads its data, and what is known about event packs.
---

# Asset service notes

How the 3.0.1 client gets its downloadable data. Checked on 2026-12-27.

## Listing format

An older client version (iOS 1.4.0) used this request, as recorded by the
[epicfail](https://github.com/shizotoaster/epicfail) project:

    GET /apdrive/1/apps/Gold/assets?name=<file>&name=<file>

    {
      "assets": [
        { "id": 1, "name": "live_English.bytes", "hash": "<md5>",
          "url": "https://...", "modified": 0, "size": 0 }
      ],
      "failedAssets": []
    }

The original server answers HTTP 401 to this request without a login. Whether
3.0.1 on Android uses the same path and fields is **not confirmed yet**.

## Files the 3.0.1 client requested in a normal session

| File | Contents |
| --- | --- |
| `live_StoreVersionsFile.txt` | newest store version |
| `live_SerializedBalancingDataContainer_3.0.1.bytes` | game balance, gzip + protobuf |
| `live_SerializedEventBalancingDataContainer.bytes` | events and arena seasons, gzip + protobuf |
| `live_English.bytes` | text for the selected language |
| `live_shopiconatlasassetprovider.assetbundle` | shop icons |
| `live_alleventsassetprovider.assetbundle` | index of event packs |
| `live_videoclipintro.mp4` | intro video |

The schedule has expired: the last event ended on 2020-12-27 and the last arena
season on 2021-01-03. A replacement server has to supply new dates.

## Event packs

Event artwork is in separate `live_<event>assetprovider.assetbundle` files. The
copies found in fan builds were rebuilt with Unity 2021 or Unity 6. The original
client uses Unity 5.6.3p3, so they are expected to need converting before it can
load them (not tested).
