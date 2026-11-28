
-- ========================================
-- MIGRATION 004: DEFAULT MEASUREMENT UNITS
-- ========================================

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
