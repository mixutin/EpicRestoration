---
title: Asset service
description: How the game lists, downloads and checks its data files.
---

# Asset service

> Read from the program code of version 3.0.1 and checked by a second reader. **None of it has been
> tested against a running game yet.** Rows marked *likely* are conclusions, not direct readings.
{:.info}

## Asking for files

```
POST /apdrive/2/apps/{clientId}/assets
```

The body contains `request`, `variables`, `app` and `names`, a list of file names. How they are nested
is not confirmed. The original server answers 401 without a session.

```json
{
  "assets": [
    {
      "name": "live_English.bytes",
      "url": "https://example.com/files/live_English.bytes",
      "hash": "<MD5 of the file, in small letters>",
      "size": 123456
    }
  ],
  "failedAssets": []
}
```

| Field | Rule |
| --- | --- |
| `name` | Must not be empty |
| `cdnURL` or `url` | Must not be empty; `cdnURL` is used first |
| `hash` | Must not be empty; MD5 of the file exactly as sent |
| `size` | Exact number of bytes as sent |
| `failedAssets` | Names the server does not have |

An older iOS version (1.4.0) used `GET /apdrive/1/apps/Gold/assets?name=...`, as recorded by the
[epicfail](https://github.com/shizotoaster/epicfail) project. The code for it is still in 3.0.1 but the
game does not choose it.

## Downloading

1. If the saved hash and size match the list, the game keeps its copy.
2. Otherwise it downloads the file. It can resume with `Range` if the server sends
   `Accept-Ranges: bytes`.
3. It compares the size, then the MD5. If either differs, the file is refused.

> The balance files are already gzip files, and the hash covers those bytes. Send them without a
> `Content-Encoding` header, or the hash may not match.
{:.tip}

## Files requested at startup

| File | Contents |
| --- | --- |
| `live_StoreVersionsFile.txt` | Newest store version |
| `live_SerializedBalancingDataContainer_3.0.1.bytes` | Game balance, gzip and protobuf |
| `live_SerializedEventBalancingDataContainer.bytes` | Events and arena seasons, gzip and protobuf |
| `live_English.bytes` | Text for the selected language |
| `live_shopiconatlasassetprovider.assetbundle` | Shop icons |
| `live_alleventsassetprovider.assetbundle` | Index of event packs |
| `live_videoclipintro.mp4` | Intro video |

If the store version is newer than the game, the game opens the store page. The file for this version
holds exactly `3.0.1`, with no line break.

If the balance files are missing, the game uses older copies from the APK. Their last arena season ended
in 2019.

## Updating while the game runs

The game checks for new balance files when the map or camp opens and when it returns from the
background. A new hash makes it load them again, so a server can change events without a game update.

## Event packs

Event artwork is in separate `live_<event>assetprovider.assetbundle` files. The copies found in fan
builds were rebuilt with Unity 2021 or Unity 6. The original game uses Unity 5.6.3p3, so they are
expected to need converting before it can load them.
