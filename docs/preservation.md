---
title: Preserved files
description: Checksums for the last Android version and the files the original server still sent.
---

# Preserved files

Use these SHA-256 checksums to check that your own copy is complete. We do not share
the files here.

## Game, Android version 3.0.1

Package `com.rovio.gold`, internal version 3.0.27463.4821, built with Unity 5.6.3p3
and IL2CPP. The game needs both files. Without the second one it stays on
"Checking Expansion File".

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| `com.rovio.gold-3.0.27463.4821.apk` | 66,222,929 | `314c9f10bf8afc18ff1a384aa5598be3986103f3e0c5a7f5f5fcd21580b74586` |
| `main.4821.com.rovio.gold.obb` | 106,750,072 | `52e85243d3866b94482c6aed6f2bc8f0c37a49428470cb60a8c405b07459d9d7` |

## Files from the original server

The game received these from the original server on 2026-12-27.

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| `live_English.bytes` | 164,051 | `a2c8d4c92335d4c236b7a995530b3c173e5cf357ef0578a6a5e9899b5a7118a4` |
| `live_SerializedBalancingDataContainer_3.0.1.bytes` | 285,668 | `b413ce8e1636f40699105d65990beb3c4c531fba8ca92380cebd7a78e70d7d8a` |
| `live_SerializedEventBalancingDataContainer.bytes` | 10,422 | `efce7e643d3c931b63e6cd3915bde1bad5bd274f8e575f7e06d84485189350dc` |
| `live_StoreVersionsFile.txt` | 5 | `892bef45a1a5205bfddb7849303ee13093d77185b84931419c334a38bc035672` |
| `live_alleventsassetprovider.assetbundle` | 4,861 | `27c6e098de78be20a6ff43b4ea73a72e732e242208f91e462ca3bc544fd1dae6` |
| `live_shopiconatlasassetprovider.assetbundle` | 3,487,975 | `d11b64c229711489bdafddd81b818dc251c24413d60e609c7829477fe364f2f1` |
| `live_videoclipintro.mp4` | 5,066,331 | `307c971cd63b13724a213b494c067aac97dec52930be8ae35bb210a477c223a6` |

## Still missing

- **Original event packs for version 3.0.1.** Only copies rebuilt by fans for newer
  Unity versions have been found. See the
  [asset service notes]({{ '/asset-service.html' | relative_url }}).
- **Recordings of arena network traffic** from when the arena was open.

If you have either, please
[open an issue]({{ site.repo_url }}/issues). Remove account details and access tokens
from recordings first.
