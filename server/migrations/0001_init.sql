-- Used by Cloudflare D1 and by the Node runtime. Times are Unix seconds.

CREATE TABLE accounts (
  id TEXT PRIMARY KEY,                     -- UUID, sent as accountId and publicAccountId
  device_hash TEXT UNIQUE,                 -- SHA-256 of persistentGuid; NULL for bots
  kind TEXT NOT NULL DEFAULT 'player',     -- player | bot | seed (default save for local tests)
  support_id TEXT NOT NULL UNIQUE,         -- the ID the game shows to the player
  name TEXT,
  banned INTEGER NOT NULL DEFAULT 0,
  approved INTEGER NOT NULL DEFAULT 1,     -- 0 while waiting for the host (registration = approval)
  level INTEGER NOT NULL DEFAULT 1,
  power INTEGER,                           -- team power reported by the client, if known
  created INTEGER NOT NULL,
  last_login INTEGER
);
CREATE INDEX accounts_kind_level ON accounts (kind, level);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,             -- SHA-256; the token itself is never stored
  account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  kind TEXT NOT NULL,                      -- access | refresh | epic
  expires INTEGER NOT NULL
);
CREATE INDEX sessions_account ON sessions (account_id);
CREATE INDEX sessions_expires ON sessions (expires);

CREATE TABLE storage (
  account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  key TEXT NOT NULL,                       -- exactly as the client sent it
  name TEXT NOT NULL,                      -- last part of the key: privateprofile, publicprofile, ...
  value TEXT NOT NULL,
  encoding TEXT NOT NULL,
  hash TEXT NOT NULL,
  opponent_ok INTEGER NOT NULL DEFAULT 0,  -- 1 if this public profile is safe to serve as an arena opponent
  previous_value TEXT,
  updated INTEGER NOT NULL,
  PRIMARY KEY (account_id, key)
);
CREATE INDEX storage_name ON storage (name, account_id);

-- One board per player and turn for now. Membership, not ownership, decides who may read a
-- board, so shared boards can be added without changing these tables.
CREATE TABLE boards (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  league INTEGER NOT NULL,
  created INTEGER NOT NULL,
  UNIQUE (event_id, owner_id)
);
CREATE TABLE board_members (
  board_id TEXT NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  cheater INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (board_id, account_id)
);
CREATE INDEX board_members_account ON board_members (account_id);

CREATE TABLE scores (
  level TEXT NOT NULL,                     -- turn ID, for example pvp_season_30_turn_02
  account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  points INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  PRIMARY KEY (level, account_id)
);
CREATE INDEX scores_points ON scores (level, points);
CREATE INDEX scores_account ON scores (account_id);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,                     -- JSON; only values that differ from the default
  updated INTEGER NOT NULL
);
CREATE TABLE server_secrets (name TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE rate_limits (key TEXT PRIMARY KEY, window INTEGER NOT NULL, count INTEGER NOT NULL);

CREATE TABLE admin_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  action TEXT NOT NULL,
  account_id TEXT,                         -- no foreign key: the log outlives the account
  detail TEXT
);
CREATE TABLE admin_sessions (
  token_hash TEXT PRIMARY KEY,
  created INTEGER NOT NULL,
  expires INTEGER NOT NULL
);
CREATE TABLE gifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,                -- the game remembers claimed keys, so one is never used again
  account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  row_name TEXT NOT NULL,                  -- row of CustomMessageBalancingData; it holds the items
  items TEXT NOT NULL,                     -- JSON copy of those items, for the admin page
  route TEXT NOT NULL,                     -- start (file at the next app start) | now (mailbox)
  note TEXT,
  created INTEGER NOT NULL,
  listed INTEGER,                          -- offered to the game; can no longer be withdrawn
  sent INTEGER,                            -- the game downloaded it
  collected INTEGER,                       -- time of the save that lists it as claimed; only for route start
  checked TEXT,                            -- hash of the save that was searched last
  readable INTEGER                         -- 0 if that save could not be read
);
CREATE INDEX gifts_account ON gifts (account_id, route, sent);
CREATE TABLE gift_files (
  link_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  last_gift INTEGER NOT NULL,              -- the file holds the gifts up to this one
  expires INTEGER NOT NULL
);
CREATE INDEX gift_files_account ON gift_files (account_id);
CREATE TABLE gift_catalog (md5 TEXT PRIMARY KEY, value TEXT NOT NULL); -- JSON: the gifts found in the main game file
