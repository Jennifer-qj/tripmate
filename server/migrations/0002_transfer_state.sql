CREATE TABLE IF NOT EXISTS tm_transfer_state (id INTEGER PRIMARY KEY, phase TEXT NOT NULL);
INSERT OR IGNORE INTO tm_transfer_state VALUES (1,'live');
