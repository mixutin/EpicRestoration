# Client patch: side-by-side install and server redirect

Target: version 3.0.27463.4821, versionCode 4821. Method: offline static analysis only. Nothing was built, signed, installed or run.
Labels: **[P]** proved from the files, **[I]** inferred, **[?]** not determined.
Addresses are for the x86 library unless marked. In x86 `libil2cpp.so`, file offset equals address.

## 1. Short answer

1. Rename the package in two binary files, `AndroidManifest.xml` and `resources.arsc`. A new name of exactly 14 characters allows in-place edits.
2. Edit two string literals in `global-metadata.dat`. That one file serves both ABIs.
3. Edit one host string in `libRCSSDK.so`, once per ABI.
4. Append current root certificates to `assets/data/certificates/cacert.pem`.
5. Rebuild the zip, sign with our own key, and supply the untouched OBB under the new package name.

No smali change, native hook or code patch is needed for the redirect. No check of the game's own signature was found that would block a re-signed build.

## 2. Package facts

| Item | Value | Status |
|---|---|---|
| Package | `com.rovio.gold` | [P] |
| minSdk / targetSdk | 19 / 27 | [P] |
| ABIs | `armeabi-v7a`, `x86`; no 64-bit libraries | [P] |
| Launcher activity | `de.chimeraentertainment.unity.UnityPlayerProxyActivity`, which starts `UnityPlayerActivity` | [P] |
| Signature | v1 (JAR) only, `META-INF/CERT.SF` + `CERT.RSA`, no APK Signing Block | [P] |
| Zip | 904 entries: 304 deflated, 600 stored. All `.so` files are deflated | [P] |
| `<provider>` elements | none, so no authority conflicts | [P] |
| `usesCleartextTraffic`, `networkSecurityConfig` | absent | [P] |
| Component names | all fully qualified, so a package rename does not break them | [P] |

## 3. Side-by-side install

### Values that must change

| File | Location | Current | Action |
|---|---|---|---|
| `AndroidManifest.xml` | string pool entry at 0x650 (UTF-16, one entry) | `com.rovio.gold` | Replace. The same entry feeds the `package` attribute and the push receiver's category |
| `AndroidManifest.xml` | string pool entry at 0x8d6 | `com.rovio.gold.permission.C2D_MESSAGE` | Replace the prefix. It is both declared and requested |
| `resources.arsc` | fixed 256-byte UTF-16 field at 0x41444 | `com.rovio.gold` | Replace, keep the NUL padding |
| `resources.arsc` | string `app_name`, id 0x7f0600a2 | game title | Optional: a different label so the two icons are distinguishable |

- **The custom permission is the main install blocker.** [P] It is declared with signature protection. [I] Android refuses a second app that declares the same permission under a different certificate (`INSTALL_FAILED_DUPLICATE_PERMISSION`).
- **`resources.arsc` matters too.** [P] 34 `getIdentifier` calls exist in the Rovio, Chimera and prime31 code (23 in `IdentityLoginUIScreen`), and that code reads `getPackageName()`. [I] If only the manifest is renamed, those lookups return 0.
- **Name length.** With exactly 14 characters both files can be edited in place. Any other length means rebuilding the manifest string pool and its chunk sizes. Avoid a `com.rovio` prefix.
- Java classes under `com.rovio.gold` (the `R` classes) can stay. They are class names, not the application ID.
- [P] No smali file outside the `com/rovio/gold` folder contains the package name as a literal. `RCSSDK.Initialize("com.rovio", "gold")` is an SDK identifier, not the Android package; leave it alone.

### OBB

| Consumer | Lookup | Status |
|---|---|---|
| Unity Java, `UnityPlayer` | `<external>/Android/obb/<package>/main.<versionCode>.<package>.obb`, also `patch.` | [P] |
| Game, `AndroidExpansionFileMgr.populateOBBData` 0xe2a760 | reads package and versionCode at run time | [P] |
| Game, `GetExpansionFilePath` 0xe296ee, `GetMainOBBPath` 0xe29b4d | same path and name pattern | [P] |

- Required file: `Android/obb/<new package>/main.4821.<new package>.obb`. Keep versionCode 4821, or rename the file to match.
- **The OBB contents are checked.** [P] Unity takes the MD5 of the last 65,558 bytes (0x10016) and mounts the file only if `assets/bin/Data/settings.xml` has a `bool` with that hash as its name. The hash computed from the local OBB matches the key in the APK.
- An unmodified, renamed copy passes. If the OBB is ever edited, recompute the hash and rename that key.
- **There is no download fallback.** [P] `UnityDownloaderBridge` and `UnityDownloaderService` are referenced but missing from both dex files. [I] A missing OBB ends in an error or an endless wait.

### Integrity, root and licence checks

| Check | Finding |
|---|---|
| Play licensing (LVL), SafetyNet, Play Integrity | [P] No matching classes in either dex. `CHECK_LICENSE` is requested, but no licence code was found |
| APK signature reads | [P] Found only in Facebook, Google Play services and Unity Ads code, not in Rovio or Chimera Java code |
| Installer name reads | [P] Two Rovio `Utils` classes and ad SDKs. [?] What Rovio does with the value |
| Managed code | [P] No signature, root, tamper or installer check found by name or literal search |
| Root strings | [P] `libunity.so` contains `Superuser.apk` and `test-keys`. [I] Engine status probe; no managed user found |
| Metadata or library hash | [?] None seen, but absence was not proved for native code |

### Google Play and other services

- Billing, Play Games sign-in, push and Facebook login depend on package name plus certificate. [I] They will fail in the renamed app.
- [P] The game has a null purchasing implementation (`PurchasingServiceNullImpl`). [?] When it is selected.
- Ad and analytics SDKs (Flurry, Facebook, Google Analytics, AdColony, Vungle, Unity Ads) remain active. Neutralising them is a sensible later step, so the revival client does not report to third parties.
- [P] The manifest also names four classes that do not exist (`BillingService`, `BillingReceiver`, `com.facebook.LoginActivity`, `UnityDownloaderService`). This is original behaviour.

## 4. Redirecting the servers

### 4.1 Where each address comes from

| Backend | Source | Path to use | Status |
|---|---|---|---|
| EPIC SERVER (Chimera) | literal #9906 `https://{environment}.abh.chimeraws.com/api/{api_version}/` | `ChimeraBackendService..ctor` 0xe58062 (arm 0xf0674c) stores it; `get_m_serverBaseUrl` 0xe580bf (arm 0xf067d8) fills it | [P] |
| Connectivity and time check | literal #8039 `https://cloud.rovio.com/identity/2.0/time` | `DIContainerInfrastructure.GetNetworkStatusService` 0x108cb27 (arm 0x1177db8), five callers including the time services | [P] |
| Rovio SDK (Beacon) | `rcs::Application::SERVER_PRODUCTION` in `libRCSSDK.so` | `BeaconConnectionMgr.Init` 0x1157bca (arm 0x125c320) calls `get_ServerProduction` 0x129ba05 (arm 0x13ad4dc), then `IdentitySessionParameters.set_ServerUrl` 0x12fa450 | [P] |

**The time check is easy to miss.** It is a third, separate address in managed code, and patching the SDK does not change it.

Chimera URL details:

- [P] The environment is always `live`. Because it contains `live`, the host label becomes `live-` plus the API version with dots changed to dashes.
- [P] The version comes from the `server_api_version` text asset, which holds `1.3.5`. [I] The original base was therefore `https://live-1-3-5.abh.chimeraws.com/api/1.3.5/`.
- [P] If a template has no `{environment}`, the replacement step simply does nothing.
- [P] Request paths appended to it: `auth`, `event/leaderboard`, `event/boss`, `event/score`, `pvp/score`, `status/`. See `epicserver.md` for the mapping.
- [P] Headers sent: `Content-Type: application/x-protobuf`, `PlayerId`, `RovioAccessToken`, `AuthToken`. All are credentials or identifiers, so the server must not log them.

### 4.2 Metadata edits (shared by both ABIs)

`global-metadata.dat`: magic 0xfab11baf, version 23. Literal table at 0x108, literal data at 0x18e30. Each table entry is two little-endian uint32 values: length, then offset into the data.

| Literal | Table entry | Text at | Max length in place |
|---|---|---|---|
| #9906 Chimera template | 0x13698 | 0x572cc | 58 |
| #8039 time URL | 0xfc40 | 0x4bb4f | 41 |

Procedure: write the new text, zero the rest, set the new length. [P] Neither text range overlaps another literal. [P] An in-memory dry run gave correct strings and an unchanged file size.

- For a template ending in `/api/{api_version}/` (19 characters) behind `https://` (8), the hostname can be **up to 31 characters**. A shorter path such as `/{api_version}/` allows 35.
- For the time URL, a one-letter path `/t` allows a 31-character hostname. The full path `/identity/2.0/time` (18) allows only 15.
- Longer names: append the text to the end of the file and point the table entry at it. [I] This works because the offset is a plain 32-bit value; the header's data size may need raising. Not tested.

### 4.3 SDK host edit (one per ABI)

| ABI | Production | Staging | Development | Pointer slot (production) |
|---|---|---|---|---|
| x86 | 0x10e9d26 | 0x10e9d3e | 0x10e9d55 | 0x12e5018 (virtual) |
| armeabi-v7a | 0xd23c76 | 0xd23c8e | 0xd23ca5 | 0xdd9640 (virtual) |

String offsets are both file offset and address. Lengths are 23, 22 and 23, stored back to back with single NULs.

- **Up to 23 characters:** overwrite in place and pad with NUL.
- **Up to 70 characters:** run on over the staging and development strings, then NUL. [P] Each host string has one pointer, each pointer has one user (its C getter), and the managed staging and development getters have no direct callers.
- Keep the form `https://host` with no trailing slash, like the original. [?] Whether a path prefix after the host works.
- [P] No other Rovio host appears in the SDK. The only other URLs in it are Facebook Graph and a comment. [I] The server can still return further URLs, for example for asset downloads, and those must point at our host.

### 4.4 Alternatives considered

| Method | Verdict |
|---|---|
| In-place strings (above) | **Recommended.** Small, reversible, same bytes logic on both ABIs |
| Patch the call at 0x1157dad to load a managed literal | Works in principle, needs different machine code per ABI |
| Smali change | Cannot reach either address; both are native or IL2CPP |
| Frida gadget or hook library | Useful for debugging, unnecessary for release |
| DNS or hosts override | Still needs a certificate for Rovio's hostname; also affects the original app |

## 5. TLS and cleartext

| Traffic | Client | Trust store |
|---|---|---|
| Rovio SDK | bundled libcurl + BoringSSL | `cacert.pem` from our APK |
| EPIC SERVER, time check | Unity `WWW` (Java `HttpURLConnection` classes present) | [I] Android system store |

SDK curl options read from the code (request setup 0xd8cf10, task setup near 0xd9da00) [P]:

- `CAINFO` (10065) is set at 0xd8d59f. `SSLVERSION` (32) is 1, meaning TLS 1.x. `FOLLOWLOCATION` (52) is 1.
- `SSL_VERIFYPEER` (64), `SSL_VERIFYHOST` (81), public key pinning and `PROTOCOLS` (181) are not set in those routines. [I] Verification therefore stays at curl's default, on, and `http://` is accepted.
- TLS 1.2 with ECDHE-ECDSA and ECDHE-RSA AES-GCM is available in both ABIs, which suits Cloudflare's ECDSA certificates [I].

`cacert.pem`:

- [P] The asset is copied to the app's private files as `cacert.pem` once per process (routine 0xd90640, copy 0xd90b20). No "already exists" test was seen, so a changed asset should take effect at next launch.
- [P] It is Mozilla's list of 7 June 2017. It has ISRG Root X1 and GlobalSign Root CA, but **no Google Trust Services (GTS) or SSL.com roots**.
- [I] Cloudflare chains to GTS may work today through a GlobalSign cross-signature, but that should not be relied on.
- Fix: append GTS Root R1, R3, R4, ISRG Root X2 and the two SSL.com TLS 2022 roots. [P] Node 26 on the build PC already contains all of these (`tls.rootCertificates`), so no download is needed. Do not disable verification.

Cleartext: [I] with targetSdk 27 and no network security config, Android allows `http://` by default. Raising targetSdk to 28 or higher would end that and would also bring in other rules. **Keep targetSdk 27.**

### Address sets

| Use | SDK host | Chimera template | Time URL |
|---|---|---|---|
| Production | `https://<host>` | `https://<host>/api/{api_version}/` | `https://<host>/t` |
| Local, port reversed over adb | `http://127.0.0.1:8787` (21 characters) | `http://127.0.0.1:8787/api/{api_version}/` | `http://127.0.0.1:8787/t` |
| Local, emulator host alias | `http://10.0.2.2:8787` (20 characters) | same pattern | same pattern |

All local values fit in place. [?] Whether BlueStacks supports the 10.0.2.2 alias; `adb reverse tcp:8787 tcp:8787` is the safer first try. The Worker must also answer `/t` with the same body as `/identity/2.0/time`.

## 6. Build steps and tools

| Step | Local tool | Missing tool that would help |
|---|---|---|
| Read manifest | own AXML parser (written for this study) | apktool, aapt2 |
| Edit manifest and `resources.arsc` | Python, same-length edit | apktool (for any-length names) |
| Disassemble dex | baksmali 2.5.2 API jar in Ghidra, small Java driver | jadx |
| Reassemble dex (not needed) | none | smali |
| Edit metadata and libraries | Python | none |
| Check native edits | capstone, pyelftools, radare2, Ghidra | none |
| Extend `cacert.pem` | Node | none |
| Rebuild zip | Python `zipfile` | none |
| Align zip | Python padding, optional at targetSdk 27 [I] | zipalign |
| Create key | `keytool` (JDK 25) | none |
| Sign | `jarsigner` (JDK 25), v1 scheme | apksigner or uber-apk-signer |
| Install and logs | `adb` | none |
| Embed a hook (optional) | frida host tools only | frida-gadget for x86 and armeabi-v7a |

Order:

1. Copy the APK to a work folder. Verify the input hashes before editing.
2. Apply the edits. Check that each old value is present first, and stop if not.
3. Write a new zip **without** the old `META-INF/MANIFEST.MF`, `CERT.SF` and `CERT.RSA`. Keep each entry's stored or deflated state.
4. Sign with a new RSA 2048-bit or larger key, SHA-256. [I] v1 is enough while targetSdk is below 30; if a device refuses it, use apksigner for v2.
5. Keep the key outside the repository and back it up. Updates need the same key.
6. Do not publish the resulting APK or OBB. They contain Rovio's files. Publish the patch script and have users supply their own copy.

## 7. Risks to the existing install and save

| Risk | Assessment |
|---|---|
| Overwriting the original app | [I] Not possible under a different package name. If the rename is missed, Android rejects the update because the certificate differs |
| **Uninstalling to get past that error** | **This would destroy the original save.** Never uninstall `com.rovio.gold`. On any signature or duplicate-permission error, fix the patch instead |
| Shared data | [P] Preferences, private files, extracted IL2CPP data and the OBB folder are all under package-specific paths. [I] The two apps stay separate |
| Emulator disk | The second copy needs a second OBB (about 107 MB) plus the APK |
| Save import | The preferences key `player` probably holds the profile [I]. Copy it only from the backup, never by moving original files. The private files also hold session data, so do not import those |
| Stale metadata on update | [P] Unity extracts `global-metadata.dat` to the app's external files, `il2cpp/Metadata/`, and a copy is in the backup. [?] Whether it re-extracts when only the contents change. After each metadata edit, delete that folder **for the new package only** |
| Backup | A private data backup exists. Confirm it can be read before the first install |

## 8. Runtime tests still needed

1. **Rename only.** Build with sections 3 and 6 but no redirect, network off. Pass: both icons exist, the OBB mounts, the title screen appears.
2. **Missing OBB.** Start without the file and record whether it errors or hangs.
3. **SDK redirect.** Local address set with `wrangler dev` logging method and path only. Pass: `/identity/2.0/access` and `/t` arrive.
4. **EPIC redirect.** Pass: `/api/1.3.5/auth` arrives after SDK login succeeds.
5. **TLS.** Production host with the extended `cacert.pem`, then with the original, to learn whether the extra roots are required. Also confirms the Android store accepts the certificate for `WWW`.
6. **Metadata refresh.** Change only a literal, update in place, then compare the extracted file with the new one.
7. **Login screen.** Open the Rovio ID screen to verify the `resources.arsc` rename.
8. **ARM.** Repeat tests 1 and 3 on a 32-bit ARM capable device. BlueStacks covers only x86.

## 9. Not determined

- Whether native code verifies any file or library.
- The role of `libchimera.so`, which ships only for ARM. No Java code loads it by name.
- How the game behaves when Play Games and billing are refused.
- The Android version of the BlueStacks instance, which decides the system roots and storage rules.
- Certificate issuers for the final Cloudflare hostname.
