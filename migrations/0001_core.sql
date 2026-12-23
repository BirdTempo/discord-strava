CREATE TABLE accounts (
  uid TEXT PRIMARY KEY,
  athlete TEXT NOT NULL UNIQUE,
  vault TEXT NOT NULL,
  expires INTEGER NOT NULL,
  scopes TEXT NOT NULL,
  units TEXT NOT NULL DEFAULT 'metric' CHECK (units IN ('metric','imperial')),
  lease INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE links (
  uid TEXT PRIMARY KEY,
  state TEXT NOT NULL UNIQUE,
  browser TEXT,
  expires INTEGER NOT NULL
) STRICT;
CREATE INDEX links_expire ON links(expires);

CREATE TABLE receipts (
  id TEXT PRIMARY KEY,
  expires INTEGER NOT NULL
) STRICT;
CREATE INDEX receipts_expire ON receipts(expires);

CREATE TABLE quotas (
  bucket TEXT PRIMARY KEY,
  hits INTEGER NOT NULL,
  expires INTEGER NOT NULL
) STRICT;

CREATE TABLE meetups (
  id TEXT PRIMARY KEY,
  host TEXT NOT NULL,
  title TEXT NOT NULL,
  place TEXT NOT NULL,
  starts INTEGER NOT NULL
) STRICT;
CREATE INDEX meetups_start ON meetups(starts);
CREATE INDEX meetups_host ON meetups(host);
CREATE TABLE guests (
  event TEXT REFERENCES meetups(id) ON DELETE CASCADE,
  uid TEXT NOT NULL,
  PRIMARY KEY(event,uid)
) STRICT;
CREATE INDEX guests_user ON guests(uid);
