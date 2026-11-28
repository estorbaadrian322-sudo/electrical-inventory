-- ========================================
-- MIGRATION 003: ITEM IMAGE STORAGE
-- ========================================

CREATE TABLE IF NOT EXISTS item_images (
    item_id INTEGER PRIMARY KEY,

    image_data BLOB NOT NULL,

    mime_type TEXT NOT NULL
        CHECK (
            mime_type IN (
                'image/jpeg',
                'image/png',
                'image/webp'
            )
        ),

    file_size INTEGER NOT NULL
        CHECK (
            file_size > 0
            AND file_size <= 5242880
            AND file_size = length(image_data)
        ),

    created_at TEXT NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    updated_at TEXT NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (item_id)
        REFERENCES items(id)
        ON DELETE CASCADE
);