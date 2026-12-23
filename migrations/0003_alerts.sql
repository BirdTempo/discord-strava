CREATE TABLE alert_preferences (
  uid TEXT PRIMARY KEY REFERENCES accounts(uid) ON DELETE CASCADE,
  since INTEGER NOT NULL,
  blocked INTEGER NOT NULL DEFAULT 0 CHECK (blocked IN (0,1))
) STRICT;
CREATE TABLE alert_jobs (
  event_key TEXT PRIMARY KEY,
  uid TEXT NOT NULL REFERENCES alert_preferences(uid) ON DELETE CASCADE,
  box TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  due INTEGER NOT NULL,
  expires INTEGER NOT NULL
) STRICT;
CREATE INDEX alert_user ON alert_jobs(uid);
CREATE INDEX alert_due ON alert_jobs(due) WHERE box IS NOT NULL;
CREATE INDEX alert_expire ON alert_jobs(expires);
