---
title: Changing the server address
description: Where the game stores its server addresses and package name, and the limits for changing them.
---

# Changing the server address

These notes are for patching **your own copy** of version 3.0.27463.4821 on Android. The aim is a
separate app that sits next to the original and leaves its save alone.

> We have worked this out from the files. **A patched copy has not been installed or started yet.**
{:.warning}

No program code has to change. All edits below replace text or data.

## Server addresses

| Address | File | Offset | Longest text |
| --- | --- | --- | ---: |
| Rovio services, x86 | `libRCSSDK.so` | `0x10e9d26` | 70 |
| Rovio services, ARM | `libRCSSDK.so` | `0xd23c76` | 70 |
| Chimera server | `global-metadata.dat` | `0x572cc` | 58 |
| Time check | `global-metadata.dat` | `0x4bb4f` | 41 |

### In `libRCSSDK.so`

The address has 23 characters. Two unused test addresses follow it, so a longer one can run over
them. End it with a zero byte, fill the rest with zeros, and leave out the final slash.

### In `global-metadata.dat`

Each text has a table entry with its length and position, both as 32-bit little-endian numbers.
Write the new text, fill the rest with zeros and set the new length.

| Text | Table entry |
| --- | --- |
| Chimera server | `0x13698` |
| Time check | `0xfc40` |

The Chimera address must end with a slash. If you leave out `{environment}` and `{api_version}`, the
game uses the address as it is.

## Installing next to the original

The original package name is `com.rovio.gold`. A new name with exactly 14 characters can be written in
place.

| File | Offset | Text |
| --- | --- | --- |
| `AndroidManifest.xml` | `0x650` | Package name |
| `AndroidManifest.xml` | `0x8d6` | `com.rovio.gold.permission.C2D_MESSAGE` |
| `resources.arsc` | `0x41444` | Package name |

The permission has to change too. Android refuses two apps that define the same permission but are
signed with different keys.

> If Android reports a signature or permission conflict, **do not uninstall the original game**. That
> deletes its save. Fix the patch instead.
{:.warning}

Both offsets in `AndroidManifest.xml` point at a 16-bit length, and the text starts two bytes later. Texts
in these two files are UTF-16.

## The expansion file

Copy the OBB file unchanged under the new name:

```
Android/obb/<new package>/main.4821.<new package>.obb
```

Unity checks the MD5 of its last 65,558 bytes against `assets/bin/Data/settings.xml`. An unchanged copy
passes. The game has no working download as a fallback, so a missing file stops it.

## Certificates

For HTTPS, add current root certificates to `assets/data/certificates/cacert.pem`. The game copies the
file again every time it starts. Leave certificate checks switched on.

Keep `targetSdkVersion` at 27. Android allows plain HTTP by default up to that version, which helps
when testing on your own computer.

## Signing

Remove the three old signature files from `META-INF`, then sign with your own key. Keep that key: later
updates need the same one. Do not publish a patched APK, because it contains Rovio's files. Share the
patch instead.

We found no check of the game's own signature. Google Play purchases, Play Games sign-in, push messages
and Facebook sign-in will *likely* stop working in a renamed copy.

## Not known yet

- Whether the re-signed game starts
- Whether an update refreshes the extracted copy of `global-metadata.dat`
- Whether other native code checks the files
