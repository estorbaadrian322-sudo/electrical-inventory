-- ============================================
-- Migration 002: Barcode Integrity
-- Electrical Inventory Management System
-- ============================================


-- 1. Validate barcode when creating an item

CREATE TRIGGER IF NOT EXISTS trg_item_barcode_insert
BEFORE INSERT ON items

WHEN NEW.barcode IS NOT NULL

BEGIN

    SELECT RAISE(ABORT, 'Invalid item barcode')
    WHERE length(trim(NEW.barcode)) = 0
       OR NEW.barcode != trim(NEW.barcode)
       OR length(NEW.barcode) > 200;

    SELECT RAISE(ABORT, 'Barcode already assigned to a tool asset')
    WHERE EXISTS (
        SELECT 1
        FROM tool_assets
        WHERE barcode = NEW.barcode
    );

END;


-- 2. Validate barcode when updating an item

CREATE TRIGGER IF NOT EXISTS trg_item_barcode_update
BEFORE UPDATE OF barcode ON items

WHEN NEW.barcode IS NOT NULL

BEGIN

    SELECT RAISE(ABORT, 'Invalid item barcode')
    WHERE length(trim(NEW.barcode)) = 0
       OR NEW.barcode != trim(NEW.barcode)
       OR length(NEW.barcode) > 200;

    SELECT RAISE(ABORT, 'Barcode already assigned to a tool asset')
    WHERE EXISTS (
        SELECT 1
        FROM tool_assets
        WHERE barcode = NEW.barcode
    );

END;


-- 3. Validate barcode when registering a tool asset

CREATE TRIGGER IF NOT EXISTS trg_asset_barcode_insert
BEFORE INSERT ON tool_assets

BEGIN

    SELECT RAISE(ABORT, 'Invalid asset barcode')
    WHERE NEW.barcode IS NULL
       OR length(trim(NEW.barcode)) = 0
       OR NEW.barcode != trim(NEW.barcode)
       OR length(NEW.barcode) > 200;

    SELECT RAISE(ABORT, 'Barcode already assigned to an inventory item')
    WHERE EXISTS (
        SELECT 1
        FROM items
        WHERE barcode = NEW.barcode
    );

END;


-- 4. Validate barcode when updating a tool asset

CREATE TRIGGER IF NOT EXISTS trg_asset_barcode_update
BEFORE UPDATE OF barcode ON tool_assets

BEGIN

    SELECT RAISE(ABORT, 'Invalid asset barcode')
    WHERE NEW.barcode IS NULL
       OR length(trim(NEW.barcode)) = 0
       OR NEW.barcode != trim(NEW.barcode)
       OR length(NEW.barcode) > 200;

    SELECT RAISE(ABORT, 'Barcode already assigned to an inventory item')
    WHERE EXISTS (
        SELECT 1
        FROM items
        WHERE barcode = NEW.barcode
    );

END;


-- 5. Prevent assets from referencing quantity-based items

CREATE TRIGGER IF NOT EXISTS trg_asset_tracking_insert
BEFORE INSERT ON tool_assets

BEGIN

    SELECT RAISE(ABORT, 'Asset requires an individually tracked item')
    WHERE NOT EXISTS (
        SELECT 1
        FROM items
        WHERE id = NEW.item_id
          AND tracking_type = 'INDIVIDUAL'
    );

END;


-- 6. Validate asset item changes

CREATE TRIGGER IF NOT EXISTS trg_asset_tracking_update
BEFORE UPDATE OF item_id ON tool_assets

BEGIN

    SELECT RAISE(ABORT, 'Asset requires an individually tracked item')
    WHERE NOT EXISTS (
        SELECT 1
        FROM items
        WHERE id = NEW.item_id
          AND tracking_type = 'INDIVIDUAL'
    );

END;


-- 7. Protect existing individually tracked assets

CREATE TRIGGER IF NOT EXISTS trg_item_tracking_update
BEFORE UPDATE OF tracking_type ON items

WHEN NEW.tracking_type != 'INDIVIDUAL'

BEGIN

    SELECT RAISE(ABORT, 'Cannot change tracking type with existing assets')
    WHERE EXISTS (
        SELECT 1
        FROM tool_assets
        WHERE item_id = OLD.id
    );

END;