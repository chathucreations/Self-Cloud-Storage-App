-- SelfCloud MySQL schema (MySQL 8.0+). Executed on every boot; all statements are idempotent.
-- The database itself is created by the server if it does not exist yet.

CREATE TABLE IF NOT EXISTS users (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  username      VARCHAR(64) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  -- 'super_admin' can manage users; 'user' has a private drive only.
  -- Existing databases are upgraded in database.js (the oldest account
  -- becomes the first super admin).
  role          VARCHAR(20) NOT NULL DEFAULT 'user',
  -- Optional phone number in digits-only international format (e.g. 94703268696),
  -- used for SMS OTP sign-in. NULL when the user has not added a number.
  phone         VARCHAR(20) CHARACTER SET ascii COLLATE ascii_bin NULL,
  created_at    DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  -- Case-insensitive because of the table collation (utf8mb4_0900_ai_ci).
  UNIQUE KEY uq_users_username (username),
  -- NULLs do not collide, so any number of users may have no phone.
  UNIQUE KEY uq_users_phone (phone),
  CONSTRAINT chk_users_role CHECK (role IN ('user', 'super_admin'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Opaque bearer tokens. Only the SHA-256 hex digest of a token is stored.
CREATE TABLE IF NOT EXISTS sessions (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id      INT UNSIGNED NOT NULL,
  token_hash   CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at   DATETIME(3) NOT NULL,
  expires_at   DATETIME(3) NOT NULL,
  last_used_at DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sessions_token_hash (token_hash),
  KEY idx_sessions_user (user_id),
  KEY idx_sessions_expires (expires_at),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Short-lived SMS login codes. Only the SHA-256 hash of a code is stored, so a
-- database leak does not expose usable codes. A code is single-use: successful
-- verification or the attempt limit sets consumed_at.
CREATE TABLE IF NOT EXISTS otp_codes (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     INT UNSIGNED NOT NULL,
  phone       VARCHAR(20) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  code_hash   CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  attempts    INT UNSIGNED NOT NULL DEFAULT 0,
  created_at  DATETIME(3) NOT NULL,
  expires_at  DATETIME(3) NOT NULL,
  consumed_at DATETIME(3) NULL,
  PRIMARY KEY (id),
  KEY idx_otp_user (user_id, id),
  KEY idx_otp_expires (expires_at),
  CONSTRAINT fk_otp_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Super-admin SMS/OTP overrides edited in the web admin area. NULL in every
-- settings column means "fall back to server/.env" (see services/smsSettings.js).
-- Single row: id is always 1. The API token is write-only and never returned.
CREATE TABLE IF NOT EXISTS sms_settings (
  id                   TINYINT UNSIGNED NOT NULL,
  enabled              TINYINT(1) NULL,
  api_url              VARCHAR(512) NULL,
  api_token            VARCHAR(512) NULL,
  sender_id            VARCHAR(64) NULL,
  timeout_ms           INT UNSIGNED NULL,
  otp_ttl_seconds      INT UNSIGNED NULL,
  otp_cooldown_seconds INT UNSIGNED NULL,
  otp_max_attempts     INT UNSIGNED NULL,
  updated_at           DATETIME(3) NOT NULL,
  updated_by           INT UNSIGNED NULL,
  PRIMARY KEY (id),
  CONSTRAINT chk_sms_settings_singleton CHECK (id = 1),
  CONSTRAINT fk_sms_settings_user FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Files and folders share one table ("nodes") so every item has one stable id,
-- one change stream and one set of rename/move/delete endpoints.
-- All timestamps are UTC and stored as DATETIME(3).
CREATE TABLE IF NOT EXISTS nodes (
  id              CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  owner_id        INT UNSIGNED NOT NULL,
  -- utf8mb4 VARCHAR (not ascii CHAR) so the generated column below needs no
  -- CONVERT; MariaDB rejects CONVERT()/CAST() and CONCAT() with CHAR operands
  -- inside GENERATED ALWAYS AS expressions.
  parent_id       VARCHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,  -- NULL = user's root
  type            VARCHAR(10) NOT NULL,
  name            VARCHAR(255) NOT NULL,
  name_key        VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL, -- lowercase NFC name
  size            BIGINT UNSIGNED NOT NULL DEFAULT 0,
  mime_type       VARCHAR(255) NULL,
  storage_key     VARCHAR(255) NULL,   -- relative path inside data/blobs (files only)
  hash            CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL, -- SHA-256 (files only)
  version         INT UNSIGNED NOT NULL DEFAULT 1,
  created_at      DATETIME(3) NOT NULL,
  updated_at      DATETIME(3) NOT NULL,
  modified_at     DATETIME(3) NOT NULL, -- client mtime when supplied, otherwise server time
  change_seq      BIGINT UNSIGNED NOT NULL DEFAULT 0, -- latest change feed id for this item
  deleted_at      DATETIME(3) NULL,     -- soft delete keeps change history and id stability
  -- Public share link (files only). NULL = private. The token is a random
  -- base64url string; the public URL is /s/<share_token>. Existing databases
  -- get these columns and the unique index in database.js.
  share_token     VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  shared_at       DATETIME(3) NULL,     -- when the file was first made public
  -- MySQL has no partial unique indexes. This stored generated column is
  -- "<parent or root>:<name_key>" for active rows and NULL for soft-deleted
  -- rows; NULLs do not collide in a UNIQUE index. It enforces "two active items
  -- may not share a name (case-insensitively) inside the same folder" while
  -- allowing a deleted name to be reused.
  active_name_key VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin
    GENERATED ALWAYS AS (
      CASE WHEN deleted_at IS NULL
           THEN CONCAT(COALESCE(parent_id, _utf8mb4'root'), _utf8mb4':', name_key)
           ELSE NULL
      END
    ) STORED,
  PRIMARY KEY (id),
  UNIQUE KEY uq_nodes_active_name (owner_id, active_name_key),
  -- NULLs do not collide, so any number of files may stay private.
  UNIQUE KEY uq_nodes_share_token (share_token),
  KEY idx_nodes_parent (owner_id, parent_id, deleted_at),
  KEY idx_nodes_type (owner_id, type, deleted_at),
  KEY idx_nodes_hash (owner_id, hash),
  CONSTRAINT chk_nodes_type CHECK (type IN ('file', 'folder')),
  CONSTRAINT chk_nodes_file_storage CHECK (type = 'folder' OR storage_key IS NOT NULL),
  CONSTRAINT fk_nodes_owner FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE
  -- No FK from parent_id to id: MySQL rejects self-referencing ON DELETE CASCADE,
  -- and deleting a user must cascade through the whole tree. Parent integrity is
  -- enforced by the service layer (moves into self/descendants are rejected).
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Single-row counters. The "change_seq" row is locked with SELECT ... FOR UPDATE
-- by every mutating transaction, which serializes writers and guarantees that
-- change feed ids become visible in commit order (no cursor can skip an event).
CREATE TABLE IF NOT EXISTS counters (
  name  VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  value BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

INSERT IGNORE INTO counters (name, value) VALUES ('change_seq', 0);

-- Append-only change log. Its id is the sync cursor (assigned by the server
-- from the change_seq counter, never reused).
CREATE TABLE IF NOT EXISTS changes (
  id          BIGINT UNSIGNED NOT NULL,
  owner_id    INT UNSIGNED NOT NULL,
  node_id     CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  action      VARCHAR(10) NOT NULL,
  item_type   VARCHAR(10) NOT NULL,
  name        VARCHAR(255) NULL,
  parent_id   CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  version     INT UNSIGNED NULL,
  size        BIGINT UNSIGNED NULL,
  mime_type   VARCHAR(255) NULL,
  hash        CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  modified_at DATETIME(3) NULL,
  created_at  DATETIME(3) NULL,
  updated_at  DATETIME(3) NULL,
  changed_at  DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  KEY idx_changes_owner_id (owner_id, id),
  CONSTRAINT chk_changes_action CHECK (action IN ('upsert', 'delete')),
  CONSTRAINT chk_changes_item_type CHECK (item_type IN ('file', 'folder')),
  CONSTRAINT fk_changes_owner FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
