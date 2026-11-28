
-- ========================================
-- ELECTRICAL INVENTORY MANAGEMENT SYSTEM
-- Database: SQLite
-- ========================================

PRAGMA foreign_keys = ON;

BEGIN TRANSACTION;

-- ========================================
-- 1. COMPANY BRANCHES
-- ========================================

CREATE TABLE IF NOT EXISTS branches (
    id INTEGER PRIMARY KEY,

    external_branch_id TEXT UNIQUE,

    branch_code TEXT NOT NULL UNIQUE,

    branch_name TEXT NOT NULL,

    address TEXT,

    is_active INTEGER NOT NULL DEFAULT 1
        CHECK (is_active IN (0, 1)),

    created_at TEXT NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    updated_at TEXT NOT NULL
        DEFAULT CURRENT_TIMESTAMP
);

-- ========================================
-- 2. BRANCH ADMINISTRATOR REFERENCES
-- Accounts are managed by the existing website.
-- ========================================

CREATE TABLE IF NOT EXISTS branch_admins (
    branch_id INTEGER PRIMARY KEY,

    external_user_id TEXT NOT NULL UNIQUE,

    assigned_at TEXT NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (branch_id)
        REFERENCES branches(id)
);

CREATE INDEX IF NOT EXISTS idx_branches_name
ON branches(branch_name);

-- ========================================
-- 3. UNITS OF MEASUREMENT
-- ========================================

CREATE TABLE IF NOT EXISTS units (
    id INTEGER PRIMARY KEY,

    unit_name TEXT NOT NULL UNIQUE,

    abbreviation TEXT NOT NULL
);

-- Default Unit: Pieces (pcs)

INSERT INTO units (
    unit_name,
    abbreviation
)
SELECT
    'Pieces',
    'pcs'
WHERE NOT EXISTS (
    SELECT 1
    FROM units
    WHERE LOWER(TRIM(abbreviation)) = 'pcs'
);

-- Default Unit: Box (box)

INSERT INTO units (
    unit_name,
    abbreviation
)
SELECT
    'Box',
    'box'
WHERE NOT EXISTS (
    SELECT 1
    FROM units
    WHERE LOWER(TRIM(abbreviation)) = 'box'
);

-- ========================================
-- 4. LOCATIONS
-- ========================================

CREATE TABLE IF NOT EXISTS locations (
    id INTEGER PRIMARY KEY,

    location_name TEXT NOT NULL UNIQUE,

    description TEXT,

    created_at TEXT NOT NULL
        DEFAULT CURRENT_TIMESTAMP
);

-- ========================================
-- 5. TEAMS
-- ========================================

CREATE TABLE IF NOT EXISTS teams (
    id INTEGER PRIMARY KEY,

    team_name TEXT NOT NULL UNIQUE,

    leader_user_id TEXT,

    created_at TEXT NOT NULL
        DEFAULT CURRENT_TIMESTAMP
);

-- ========================================
-- 6. INVENTORY ITEMS
-- ========================================

CREATE TABLE IF NOT EXISTS items (
    id INTEGER PRIMARY KEY,

    item_code TEXT NOT NULL UNIQUE,

    item_name TEXT NOT NULL,

    description TEXT,

    barcode TEXT UNIQUE,

    value_category TEXT NOT NULL
        CHECK (value_category IN (
            'HIGH',
            'LOW'
        )),

    tracking_type TEXT NOT NULL
        CHECK (tracking_type IN (
            'INDIVIDUAL',
            'QUANTITY'
        )),

    unit_id INTEGER NOT NULL,

    minimum_stock INTEGER NOT NULL DEFAULT 0
        CHECK (minimum_stock >= 0),

    is_active INTEGER NOT NULL DEFAULT 1
        CHECK (is_active IN (0, 1)),

    created_at TEXT NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    updated_at TEXT NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (unit_id)
        REFERENCES units(id)
);

-- ========================================
-- 7. INVENTORY QUANTITIES
-- Actual stock per storage location
-- ========================================

CREATE TABLE IF NOT EXISTS quantities (
    id INTEGER PRIMARY KEY,

    item_id INTEGER NOT NULL,

    location_id INTEGER NOT NULL,

    quantity INTEGER NOT NULL DEFAULT 0
        CHECK (quantity >= 0),

    updated_at TEXT NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (item_id)
        REFERENCES items(id),

    FOREIGN KEY (location_id)
        REFERENCES locations(id),

    UNIQUE (item_id, location_id)
);

-- ========================================
-- 8. TOOL ASSETS
-- Retained for existing database compatibility.
-- ========================================

CREATE TABLE IF NOT EXISTS tool_assets (
    id INTEGER PRIMARY KEY,

    item_id INTEGER NOT NULL,

    asset_code TEXT NOT NULL UNIQUE,

    barcode TEXT NOT NULL UNIQUE,

    serial_number TEXT,

    location_id INTEGER,

    assigned_team_id INTEGER,

    condition TEXT NOT NULL DEFAULT 'GOOD'
        CHECK (condition IN (
            'GOOD',
            'FAIR',
            'DAMAGED',
            'UNDER_REPAIR'
        )),

    status TEXT NOT NULL DEFAULT 'AVAILABLE'
        CHECK (status IN (
            'AVAILABLE',
            'BORROWED',
            'IN_USE',
            'MAINTENANCE',
            'LOST',
            'RETIRED'
        )),

    created_at TEXT NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    updated_at TEXT NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (item_id)
        REFERENCES items(id),

    FOREIGN KEY (location_id)
        REFERENCES locations(id),

    FOREIGN KEY (assigned_team_id)
        REFERENCES teams(id),

    UNIQUE (id, item_id)
);

-- ========================================
-- 9. STOCK TRANSACTION LOGS
-- ========================================

CREATE TABLE IF NOT EXISTS stock_logs (
    id INTEGER PRIMARY KEY,

    item_id INTEGER NOT NULL,

    asset_id INTEGER,

    team_id INTEGER,

    from_team_id INTEGER,

    transaction_type TEXT NOT NULL
        CHECK (transaction_type IN (
            'STOCK_IN',
            'STOCK_OUT',
            'BORROW',
            'RETURN',
            'TRANSFER',
            'ADJUSTMENT_IN',
            'ADJUSTMENT_OUT'
        )),

    quantity INTEGER NOT NULL
        CHECK (quantity > 0),

    from_location_id INTEGER,

    to_location_id INTEGER,

    performed_by TEXT NOT NULL,

    reference_number TEXT,

    remarks TEXT,

    created_at TEXT NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    CHECK (
        asset_id IS NULL OR quantity = 1
    ),

    FOREIGN KEY (item_id)
        REFERENCES items(id),

    FOREIGN KEY (asset_id, item_id)
        REFERENCES tool_assets(id, item_id),

    FOREIGN KEY (team_id)
        REFERENCES teams(id),

    FOREIGN KEY (from_team_id)
        REFERENCES teams(id),

    FOREIGN KEY (from_location_id)
        REFERENCES locations(id),

    FOREIGN KEY (to_location_id)
        REFERENCES locations(id)
);

-- ========================================
-- 10. TEAM LOCATION ASSIGNMENTS
-- ========================================

CREATE TABLE IF NOT EXISTS team_locations (
    team_id INTEGER PRIMARY KEY,

    location_id INTEGER NOT NULL,

    assigned_at TEXT NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (team_id)
        REFERENCES teams(id),

    FOREIGN KEY (location_id)
        REFERENCES locations(id)
);

-- ========================================
-- 11. TEAM TOOL QUANTITIES
-- Tools currently under team responsibility
-- ========================================

CREATE TABLE IF NOT EXISTS team_tool_quantities (
    id INTEGER PRIMARY KEY,

    team_id INTEGER NOT NULL,

    item_id INTEGER NOT NULL,

    location_id INTEGER NOT NULL,

    quantity INTEGER NOT NULL DEFAULT 0
        CHECK (quantity >= 0),

    updated_at TEXT NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (team_id)
        REFERENCES teams(id),

    FOREIGN KEY (item_id)
        REFERENCES items(id),

    FOREIGN KEY (location_id)
        REFERENCES locations(id),

    UNIQUE (
        team_id,
        item_id,
        location_id
    )
);

-- ========================================
-- DATABASE INDEXES
-- ========================================

-- Inventory Indexes

CREATE INDEX IF NOT EXISTS idx_items_name
ON items(item_name);

CREATE INDEX IF NOT EXISTS idx_quantities_location
ON quantities(location_id);

-- Tool Asset Indexes

CREATE INDEX IF NOT EXISTS idx_assets_item
ON tool_assets(item_id);

CREATE INDEX IF NOT EXISTS idx_assets_status
ON tool_assets(status);

CREATE INDEX IF NOT EXISTS idx_assets_team
ON tool_assets(assigned_team_id);

CREATE INDEX IF NOT EXISTS idx_assets_location
ON tool_assets(location_id);

-- Transaction Log Indexes

CREATE INDEX IF NOT EXISTS idx_logs_item
ON stock_logs(item_id);

CREATE INDEX IF NOT EXISTS idx_logs_team
ON stock_logs(team_id);

CREATE INDEX IF NOT EXISTS idx_logs_date
ON stock_logs(created_at);

-- Team Location Indexes

CREATE INDEX IF NOT EXISTS idx_team_locations_location
ON team_locations(location_id);

-- Team Tool Quantity Indexes

CREATE INDEX IF NOT EXISTS idx_team_tool_quantities_team
ON team_tool_quantities(team_id);

CREATE INDEX IF NOT EXISTS idx_team_tool_quantities_item
ON team_tool_quantities(item_id);

CREATE INDEX IF NOT EXISTS idx_team_tool_quantities_location
ON team_tool_quantities(location_id);

-- ========================================
-- COMPLETE DATABASE INITIALIZATION
-- ========================================

COMMIT;
