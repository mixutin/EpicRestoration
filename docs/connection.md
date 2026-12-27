---
title: Connecting and signing in
description: The three server addresses in the game, the time check, sign-in, access tokens and TLS.
---

# Connecting and signing in

> Read from the program code of version 3.0.1 and checked by a second reader. **None of it has been
> tested against a running game yet.** Rows marked *likely* are conclusions, not direct readings.
{:.info}

## Three separate addresses

The game holds three addresses in two different files. Changing only one of them leaves the
others pointing at servers that may be gone.

| Address | Used for | Stored in |
| --- | --- | --- |
| `https://cloud.rovio.com` | Sign-in, saves, downloads, scores, matchmaking, mailbox | `libRCSSDK.so`, once per processor type |
| `https://cloud.rovio.com/identity/2.0/time` | Server time and connection check | `global-metadata.dat` |
| `https://{environment}.abh.chimeraws.com/api/{api_version}/` | Arena scores, event scores and bosses | `global-metadata.dat` |

The environment is always `live` and the version is `1.3.5`. The host then becomes `live-1-3-5`,
while the path keeps the dots:

```
https://live-1-3-5.abh.chimeraws.com/api/1.3.5/
```

[Changing the address]({{ '/client-patching.html' | relative_url }}) shows where each one is.

## The time check

```
GET /identity/2.0/time

{"time": 1798401600}
```

`time` is a whole number of seconds since 1970. The game reads it as a 32-bit number, so it works
until 2038.

> The arena never uses the phone's clock. Until the first answer arrives, it believes it is 1970.
{:.tip}

## Sign-in

```
POST /session/1/apps/{clientId}/sessions
```

The body has an `access` object, plus `refresh` with a `token` if the player signed in before.

| Field in `access` | Meaning |
| --- | --- |
| `clientId`, `clientVersion` | Which game and version |
| `clientSignature`, `clientSalt` | A hash made with the game's client secret and a random salt |
| `persistentGuid`, `installationId` | Identify the device and the installation |
| `deviceType`, `os`, `osVersion`, `sdkVersion`, `fusionVersion` | Device details |
| `distributionChannel`, `utcOffset`, `definition`, `buildId` | *Likely* sent only in some cases |

A replacement server does not need the client secret. It can ignore the signature.

### The answer

Only status 200 counts as success.

```json
{
  "userAuth": {
    "accessToken": "example-access",
    "refreshToken": "example-refresh",
    "expiresIn": 604800
  },
  "segments": [],
  "config": {},
  "profile": {
    "accountId": "example-player",
    "publicAccountId": "example-player",
    "personal": {}
  }
}
```

`publicAccountId` becomes the player ID used for saves, scores and the arena. It has to stay the
same for a player on every service. Which of the other fields are required is not known.

### When it fails

| Status | What the game does |
| --- | --- |
| 401 with a saved refresh token | Deletes that token and signs in again without it |
| 400, 401, 403, 412 | Each has its own handling, and sign-in fails |
| Anything else | Sign-in fails, using `message` from the answer as the text |
| 200 with unreadable JSON | Fails with "Invalid response string" |

Without a session, every other Rovio service fails inside the game before a request is sent.

## Headers after sign-in

| Header | Value |
| --- | --- |
| `X-Access-Token` | The access token |
| `Rovio-Sgs` | The numbers from `segments`, joined together |

If any service answers 401, the game signs in once more and repeats that request once. A server
should therefore never answer 401 to a token it has just issued.

## App settings

```
POST /configmaster/1/apps/{clientId}/config

{"configuration": "<Base64 JSON>", "signature": "<Base64>"}
```

This is the only signed answer the game reads:

1. The key is the client secret, filled up with `=` to 32 characters.
2. The message is the `configuration` text exactly as sent, still in Base64.
3. The signature is HMAC-SHA256 in Base64, cut at the first `=`.

If the request fails, the game logs it, marks the service as ready anyway and shows no message. A
server can *likely* leave it out.

## Secure connections

| | Rovio services | Chimera server and time check |
| --- | --- | --- |
| Network code | curl 7.46 inside `libRCSSDK.so` | Unity's `WWW` |
| Trusted certificates | A list inside the APK, from June 2017 | *Likely* the phone's own list |
| Highest TLS version | 1.2 | Not checked |
| Certificate pinning | None found | Not checked |

The list in the APK has 155 root certificates. It includes ISRG Root X1, used by Let's Encrypt until
2035. It has none from Google Trust Services or SSL.com, which some hosts use, so a server's
certificate has to be checked against it.

## Not known yet

- Which sign-in fields are required, and how the full profile is nested
- Whether the phone's certificate list is used for the Chimera server
- Which certificates Cloudflare would serve, and whether the game accepts them
