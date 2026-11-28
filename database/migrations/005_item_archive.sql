-- ========================================
-- 005: ITEM ARCHIVE AND RESTORE
-- ========================================

-- Archive status

ALTER TABLE items
ADD COLUMN is_archived INTEGER NOT NULL DEFAULT 0
CHECK (is_archived IN (0, 1));

-- Date and time of archiving

ALTER TABLE items
ADD COLUMN archived_at TEXT;

-- Administrator who archived the tool

ALTER TABLE items
ADD COLUMN archived_by TEXT;

-- ========================================
-- ARCHIVE ACTIVITY HISTORY
-- ========================================

CREATE TABLE IF NOT EXISTS item_archive_logs (
    id INTEGER PRIMARY KEY,

    item_id INTEGER NOT NULL,

    action TEXT NOT NULL
        CHECK (action IN (
            'ARCHIVED',
            'RESTORED'
        )),

    performed_by TEXT NOT NULL,

    remarks TEXT,

    created_at TEXT NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (item_id)
        REFERENCES items(id)
);

-- ========================================
-- ARCHIVE INDEXES
-- ========================================

CREATE INDEX IF NOT EXISTS idx_items_archived
ON items(is_archived);

CREATE INDEX IF NOT EXISTS idx_items_archived_at
ON items(archived_at);

CREATE INDEX IF NOT EXISTS idx_archive_logs_item
ON item_archive_logs(item_id);

CREATE INDEX IF NOT EXISTS idx_archive_logs_date
ON item_archive_logs(created_at);