# Research notes

Raw notes from reading version 3.0.27463.4821. They hold addresses and evidence that the
[website](https://mixutin.github.io/EpicRestoration/) leaves out. Nothing in them was run in the game.
A second pass checked most claims. Where a note and this list disagree, this list is right.

| File | Note says | Correct |
| --- | --- | --- |
| `rcs.md` | The certificate file has 156 roots | 155 |
| `rcs.md` | Score submissions are JSON | The body is AES-128-CBC encrypted, then Base64. Events only |
| `rcs.md` | The backend version of the asset request is open | The game uses `POST /apdrive/2/...` |
| `rcs.md` | The asset checksum is open | MD5 |
| `rcs.md` | `joinLobby` is 0xad18e0 | That is `fetchLobbies`; `joinLobby` is 0xacb640 |
| `arena.md` | A profile without `PvPIndices` is rejected | It is accepted and probably crashes the match |
| `arena.md` | Opponents are rejected at 150 percent difference | Above 1.25 times the player's own power |
| `arena.md` | One missed turn costs three leagues | Only from league 4 up |
| `gifts.md` | The server only has `pendingMessages` | Both gift routes are built now |
