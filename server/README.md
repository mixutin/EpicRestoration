# Server

One game server with two ways to run it: Node with SQLite on your own machine, or
Cloudflare Workers with D1 and R2. Both use the same code, database layout and settings.

**Status:** the automated tests pass on both. The game itself has not connected to it yet.

There are no packages to install. You need Node 26 or newer, and Python 3 for the game files.

## 1. Prepare the game files

They come from your own copy of the game and are not part of this project. You need Android version 3.0.27463.4821:
the APK and `main.4821.com.rovio.gold.obb`. [Preserved files](../docs/preservation.md) lists the checksums.
Git ignores both folders below.

**`server-archive/packed-in-game/`** holds 26 files from the OBB: ten languages and the 16 profiles that become bots.
This command takes them out. It reads the OBB only and skips everything else:

```
python -I tools/unpack_game.py path/to/main.4821.com.rovio.gold.obb
```

**`server-archive/live-from-rovio/`** holds the last versions that the original server sent. All six are required, with
exactly these names:

- `live_SerializedBalancingDataContainer_3.0.1.bytes`
- `live_SerializedEventBalancingDataContainer.bytes`
- `live_English.bytes`
- `live_shopiconatlasassetprovider.assetbundle`
- `live_alleventsassetprovider.assetbundle`
- `live_videoclipintro.mp4`

> These six are **not in the APK or OBB**, and this project cannot give them to you. You have them only if you saved them
> while the original server was online, or if a device that played this version still has them in the game's storage.
> The OBB has older balance files, but they lack the last arena season and gift calendars that `make_data.py` starts from.

Then build the server's files:

```
python -I tools/make_data.py            # from the project folder, writes game-files/server
cd server
npm run load-data                       # bots into the Node database
```

Only `.bytes`, `.txt`, `.assetbundle` and `.mp4` files in `game-files/server/files` can be downloaded.

> The files belong to Rovio, even after editing. Think about that before you put them on a public server.

## 2a. Run on this computer

```
npm start
```

The server answers at `http://127.0.0.1:8787` and only this computer can reach it.
On this local address, game files need no login. On any other, players get links that expire.
Test aids, for a local address only: `DEV_SEED=1` gives new players the save loaded with
`npm run load-data -- --test-save`; `LOG_SHAPES=1` logs the field names of requests, never values.

| Variable | Default | Meaning |
| --- | --- | --- |
| `HOST`, `PORT` | `127.0.0.1`, `8787` | Where to listen. Another `HOST` opens the server to other computers and needs `PUBLIC_ORIGIN` |
| `PUBLIC_ORIGIN` | the local address | The address players use, for example `https://epic.example.com` |
| `DB_PATH` | `data/epic.db` | Database file |
| `FILES_DIR` | `../game-files/server/files` | Game files |
| `ADMIN_PASSWORD_HASH` | none | Output of `npm run hash-password`. Without it nobody can be admin |
| `TRUST_PROXY` | off | `1` only behind your own proxy: takes the player's address from `X-Forwarded-For` |

## 2b. Run on a VPS with Docker

1. Copy `server/` and `game-files/server/` to the VPS, side by side as here.
2. Create `server/.env` with two lines, `PUBLIC_ORIGIN=https://epic.example.com` and
   `ADMIN_PASSWORD_HASH=...` (made with `npm run hash-password` on any computer with Node).
3. Start it and load the bots:

```
docker compose up -d --build
docker compose exec epic node src/load-data.ts /game
```

4. Put an HTTPS proxy in front. For [Caddy](https://caddyserver.com), the whole `Caddyfile` is:

```
epic.example.com {
    reverse_proxy 127.0.0.1:8787
}
```

Keep TLS 1.2 on, because the game knows nothing newer. The proxy must not compress `/files/`.
The host name can have at most 31 characters. Without HTTPS, anyone on the way can read logins and saves.

## 2c. Run on Cloudflare

You need a Cloudflare account and [Wrangler](https://developers.cloudflare.com/workers/wrangler/).
R2 may ask for a payment method, even inside the free amount.

```
wrangler d1 create epic                 # put the printed ID into wrangler.jsonc
wrangler r2 bucket create epic-files
wrangler d1 migrations apply epic --remote
node src/load-data.ts --sql ../game-files/bots.sql
wrangler d1 execute epic --remote --file ../game-files/bots.sql
wrangler r2 object put epic-files/NAME --remote --file ../game-files/server/files/NAME    # once per file
npm run hash-password
wrangler secret put ADMIN_PASSWORD_HASH
```

Set `PUBLIC_ORIGIN` in `wrangler.jsonc` to your address, then run `wrangler deploy`. Until it is set, the server answers
every request from outside with 503. Keep the bucket
private; the server hands out links that expire. Keep the zone's minimum TLS version at 1.2 or lower.
To try it locally first, use `npm run dev:cloudflare` with `--local` in place of `--remote` above.

## 3. Patch and install the game

`tools/patch_client.py` makes a separate copy of the game, `org.epicrevive`, that talks to your server. Your original
APK is only read. You need Python 3 and a JDK. Run one of these in the project folder:

```
python tools/patch_client.py --server http://10.0.2.2:8787 --apk path/to/original.apk          # emulator on this computer
python tools/patch_client.py --server https://epic.example.com --apk path/to/original.apk      # public server
python tools/patch_client.py --server https://epic.example.com/i/CODE --apk path/to/original.apk    # with an invite code
```

- Which address leads from an emulator to this computer depends on the emulator; `10.0.2.2` is the one of Google's.
- The whole address can have **at most 39 characters**, including `https://` and `/i/CODE`. With a code of 8 characters,
  20 are left for the host name. Capital letters in the code matter.
- Plain `http` works only for this computer or your own network.

The program then prints the remaining commands with your file names. In short:

1. Create your own signing key once with `keytool`, and keep a backup. Updates need the same key.
2. Sign the APK with `jarsigner`, then run `patch_client.py --align` on it.
3. Install the result, for example with `adb install`.
4. Copy the OBB unchanged to `Android/obb/org.epicrevive/main.4821.org.epicrevive.obb` on the device.

> **Never uninstall the original game** (`com.rovio.gold`), whatever error you see. That deletes your original save.
> The copy has another package name, so both can be installed side by side.

Do not share the patched APK: it holds Rovio's game. Each friend patches their own copy.

## 4. Admin page

The page is at `/admin`: players, gifts, settings, arena, an action log and the state of the server. It is off until
you set a password. There is no default password, and player accounts have no access.

```
npm run hash-password        # asks for a password of at least 12 characters, prints one line
```

The password is not shown while you type. If your terminal shows it anyway, use PowerShell or cmd. Give the server the
printed line as `ADMIN_PASSWORD_HASH`: an environment variable, a line in `.env` for Docker, or `wrangler secret put` on
Cloudflare. Restart the server. A new password ends all sessions.

- **Use HTTPS**, or open the page on the server computer itself. Without it, others on the way can read the password.
- **Too many wrong passwords** block an address for up to ten minutes. A browser that signed in before has its own
  counter, so other people cannot keep you out.
- **Why the browser does the slow part:** the password goes through PBKDF2 with 600,000 rounds. The free Cloudflare plan
  allows 10 ms of CPU time per request and Workers stops at 100,000 rounds, so your browser does this work. The server
  keeps only a SHA-256 of the result. Nobody can log in with a stolen hash, and guessing from it stays slow.

### Gifts

> **Not tested in the game yet.** Both ways follow from our study of the game code (`docs/research/gifts.md`).
> No real game has received a gift. Try a small one on your own account first.

| Way | Arrives | If something fails |
| --- | --- | --- |
| When the game starts next (recommended) | A file for this player, loaded at the start | The game remembers claimed gifts, so none pays twice |
| Mailbox | After about a minute of playing | Handed out once. A lost connection loses the gift |

- The game cannot receive a free amount. It only accepts gifts that are rows in its own data
  (`CustomMessageBalancingData`), so the page offers exactly the rows in your game files.
- `make_data.py` adds rows for coins, lucky coins, friendship essence and enchantment shards, each with 10 to 10,000,
  and two bundles. They only need the red bird. Older rows of the game often wait for a certain place on the map; the page
  shows that. To add an amount, extend `GIFTS` in `tools/make_data.py`. Never rename or remove a row that you have sent.
- **Sent** means the game downloaded the gift. **Collected** means a later cloud save lists it as claimed. The mailbox way
  never reports that, so the page says "unknown".
- You can withdraw a gift until the game has been offered it.
- From 50,000 lucky coins on, the game can take currencies away. The page reads this limit from your game files and refuses
  a gift that reaches it alone, but it does not know how much the player already has.

## 5. Settings

Change them on the admin page. `src/settings.ts` lists every setting with its limits.

- **Server settings** work at once: who may join, bots, matchmaking, limits.
- **Game data settings** (experience, prices, seasons) need new game files:

1. Save them on the admin page and download `rules.json` there into `game-files/`. With Node you can also run
   `npm run export-settings -- ../game-files/rules.json`.
2. Run `python -I tools/make_data.py --settings game-files/rules.json` in the project folder.
3. If the server runs elsewhere, copy or upload the new files as in part 2.

The server cannot see which rules your files were built with. The effects in the game are not tested yet.

| Preset | For |
| --- | --- |
| `classic` | The original rules, as far as they are known |
| `friends` | A private group. You approve new players, and friends can meet in the arena |
| `solo` | One player, bots, faster progress |

A preset leaves the server name, invite code and season start alone. It never makes a closed server open.

**Invites:** set "New players" to `invite` and choose a code. Friends patch their game with the address
`https://epic.example.com/i/CODE` instead of `https://epic.example.com`. The code counts toward the limit of 39 characters
(part 3).

**New players:** one address can bring five per hour; the settings can change that. With approval, up to 50 people can
wait for 14 days. They take no player places, and the players page can delete them all at once.

**Opponents:** real players are matched only if the server can read their saved team and it is complete, because an
incomplete one probably crashes the game. Both ways the game packs a team (`SDKv1` and `SDKv2`) are read. Other players
are skipped and bots are used. After you open the gifts on the admin page once, teams with items that are not in your
game files are skipped too.

## 6. Backups

Saves are the important part: keep copies on another machine. A backup holds private data of your players, so the
commands write it outside the project folder, where it cannot end up in git. Create `epic-backup` next to that folder first.

| | Command |
| --- | --- |
| Node | `sqlite3 data/epic.db ".backup ../../epic-backup/epic.db"`, or stop the server and copy the whole `data` folder |
| Docker | `docker compose stop`, `docker compose cp epic:/data ../../epic-backup/data`, `docker compose start` |
| Cloudflare | `wrangler d1 export epic --remote --output ../../epic-backup/epic.sql` |

## Good to know

- A device ID works like a password: whoever knows it can log in. There is no email login yet.
- The game reports points, not battles. The server limits points per result, results per hour and the total per round, but
  cannot prove that a score is honest. The arena page marks totals that reached the limit.
- A banned player gets an error, never an empty save, and the save is kept.
- The log has one line per request, without IDs, tokens or contents. The proxy in front of the server has its own log.

## Tests

`npm test` starts both versions on free local ports with temporary data and runs the same checks against each.
The Cloudflare part is skipped if Wrangler is not installed. Nothing is deployed.
