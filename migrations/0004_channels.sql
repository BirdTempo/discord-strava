-- Keep automatic channel posts independent of private alerts.
CREATE TABLE channel_preferences (
  uid TEXT PRIMARY KEY REFERENCES accounts(uid) ON DELETE CASCADE,
  guild TEXT NOT NULL,
  channel TEXT NOT NULL,
  since INTEGER NOT NULL,
  blocked INTEGER NOT NULL DEFAULT 0 CHECK (blocked IN (0,1))
) STRICT;
CREATE TABLE channel_jobs (
  event_key TEXT PRIMARY KEY,
  uid TEXT NOT NULL REFERENCES channel_preferences(uid) ON DELETE CASCADE,
  box TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  due INTEGER NOT NULL,
  expires INTEGER NOT NULL
) STRICT;
CREATE INDEX channel_user ON channel_jobs(uid);
CREATE INDEX channel_due ON channel_jobs(due) WHERE box IS NOT NULL;
CREATE INDEX channel_expire ON channel_jobs(expires);
