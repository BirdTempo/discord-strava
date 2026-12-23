-- This version invalidates all edge entries for one authorization.
ALTER TABLE accounts ADD COLUMN cache_version TEXT NOT NULL DEFAULT '';
UPDATE accounts SET cache_version=hex(randomblob(16));
CREATE TRIGGER cache_on_link AFTER INSERT ON accounts BEGIN
 UPDATE accounts SET cache_version=hex(randomblob(16)) WHERE uid=NEW.uid;
END;
CREATE TRIGGER cache_on_relink AFTER UPDATE OF scopes ON accounts BEGIN
 UPDATE accounts SET cache_version=hex(randomblob(16)) WHERE uid=NEW.uid;
END;
CREATE TABLE requests (
  resource TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  expires INTEGER NOT NULL
) STRICT;
CREATE INDEX requests_expire ON requests(expires);
