-- Frozen input v1 schema, independent of current implementation/migrations.
CREATE TABLE messages(
  message_id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, reply_to TEXT,
  idempotency_key TEXT NOT NULL, fingerprint TEXT NOT NULL,
  sender_role TEXT NOT NULL, sender_workspace_id TEXT, sender_session_id TEXT NOT NULL,
  recipient_role TEXT NOT NULL, recipient_workspace_id TEXT, recipient_session_id TEXT NOT NULL,
  binding_snapshot TEXT NOT NULL, kind TEXT NOT NULL, content TEXT NOT NULL,
  delivery_status TEXT NOT NULL, review_status TEXT NOT NULL, created_at TEXT NOT NULL,
  delivered_at TEXT, failure_code TEXT, failure_message TEXT
);
CREATE TABLE delivery_attempts(
  attempt_id TEXT PRIMARY KEY, message_id TEXT NOT NULL, request_id TEXT NOT NULL,
  target_session_id TEXT NOT NULL, status TEXT NOT NULL, failure_code TEXT,
  failure_message TEXT, created_at TEXT NOT NULL
);
CREATE TABLE message_events(
  event_id TEXT PRIMARY KEY, message_id TEXT NOT NULL, event_type TEXT NOT NULL,
  event_data TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX messages_sender_idempotency ON messages(sender_session_id,idempotency_key);
CREATE INDEX messages_thread ON messages(thread_id);
PRAGMA user_version=1;
