import { Router } from "express";
import { demoAuth } from "../middleware/auth";
import turso from "../database.turso";
import type { Transaction } from "@libsql/client";

const router = Router();

async function withRead<T>(operation: (tx: Transaction) => Promise<T>): Promise<T> {
    const tx = await turso.transaction("read");
    try {
        const result = await operation(tx);
        await tx.commit();
        return result;
    } catch (error) {
        if (!tx.closed) await tx.rollback();
        throw error;
    } finally {
        if (!tx.closed) tx.close();
    }
}


// ========================================
// DEMO AUTHENTICATION AND LOCAL DEVELOPMENT PREVIEW
// ========================================

router.use((req, res, next) => {
    res.setHeader("Cache-Control", "no-store");

    // Online requests must pass the centralized demo authentication.
    if (process.env.VERCEL === "1") {
        return demoAuth(req, res, next);
    }

    const previewEnabled = process.env.TEAM_LEADER_PREVIEW === "true";
    const address = req.socket.remoteAddress;
    const isLocal = address === "127.0.0.1" ||
        address === "::1" || address === "::ffff:127.0.0.1";

    if (previewEnabled && isLocal) {
        return next();
    }

    return res.status(403).json({
        success: false,
        message: "Team Leader authentication is required."
    });
});

// ========================================
// INTERFACES
// ========================================




// ========================================
// GET TEAMS FOR LOCAL PREVIEW
// ========================================

router.get("/teams", async (req, res) => {

    try {

        const teams = (await turso.execute({ sql: `
            SELECT
                t.id,
                t.team_name,
                t.leader_user_id,
                t.branch_id,
                b.branch_name,
                l.location_name

            FROM teams t

            INNER JOIN branches b
                ON b.id = t.branch_id

            LEFT JOIN team_locations tl
                ON tl.team_id = t.id

            LEFT JOIN locations l
                ON l.id = tl.location_id

            WHERE b.is_active = 1

            ORDER BY t.team_name ASC
        `, args: [] })).rows;

        res.json(teams);

    } catch (error) {

        console.error(error);

        res.status(500).json({
            message: "Unable to load teams."
        });
    }
});

// ========================================
// GET TEAM LEADER DASHBOARD
// ========================================

router.get("/dashboard/:teamId", async (req, res) => {

    const teamId = Number(req.params.teamId);

    if (
        !Number.isSafeInteger(teamId) ||
        teamId <= 0
    ) {

        return res.status(400).json({
            message: "Invalid team ID."
        });
    }

    try {

        const getDashboard = withRead(async (tx) => {

            // ====================================
            // TEAM INFORMATION
            // ====================================

            const team = (await tx.execute({ sql: `
                SELECT
                    t.id,
                    t.team_name,
                    t.leader_user_id,
                    t.branch_id,
                    b.branch_name,
                    l.id AS location_id,
                    l.location_name,
                    l.description AS location_description

                FROM teams t

                INNER JOIN branches b
                    ON b.id = t.branch_id

                LEFT JOIN team_locations tl
                    ON tl.team_id = t.id

                LEFT JOIN locations l
                    ON l.id = tl.location_id

                WHERE t.id = ?
                    AND b.is_active = 1

            `, args: [teamId] })).rows[0];

            if (!team) {
                return null;
            }

            // ====================================
            // EXISTING INDIVIDUAL TOOL RECORDS
            // ====================================

            const individualTools = (await tx.execute({ sql: `
                SELECT
                    a.id,
                    a.item_id,
                    a.asset_code,
                    a.barcode,
                    a.serial_number,
                    a.condition,
                    a.status,
                    i.item_name,
                    i.value_category,
                    l.location_name

                FROM tool_assets a

                INNER JOIN items i
                    ON i.id = a.item_id

                INNER JOIN locations l
                    ON l.id = a.location_id

                WHERE a.assigned_team_id = ?

                    AND l.branch_id = ?

                    AND a.status NOT IN (
                        'LOST',
                        'RETIRED'
                    )

                ORDER BY i.item_name ASC

            `, args: [teamId, Number(team.branch_id)] })).rows;

            // ====================================
            // ASSIGNED QUANTITY-BASED TOOLS
            // ====================================

            const quantityTools = (await tx.execute({ sql: `
                SELECT
                    tq.id,
                    tq.item_id,
                    i.item_code,
                    i.item_name,
                    i.barcode,
                    i.value_category,
                    tq.quantity,
                    u.abbreviation AS unit,
                    l.location_name

                FROM team_tool_quantities tq

                INNER JOIN items i
                    ON i.id = tq.item_id

                INNER JOIN units u
                    ON u.id = i.unit_id

                INNER JOIN locations l
                    ON l.id = tq.location_id

                WHERE tq.team_id = ?

                    AND l.branch_id = ?

                    AND tq.quantity > 0

                ORDER BY i.item_name ASC

            `, args: [teamId, Number(team.branch_id)] })).rows;

            // ====================================
            // DASHBOARD STATISTICS
            // ====================================

            const statistics = (await tx.execute({ sql: `
                SELECT

                    COUNT(*) AS total_individual_tools,

                    COALESCE(SUM(
                        CASE
                            WHEN a.status = 'BORROWED'
                            THEN 1 ELSE 0
                        END
                    ), 0) AS borrowed_tools,

                    COALESCE(SUM(
                        CASE
                            WHEN a.status = 'IN_USE'
                            THEN 1 ELSE 0
                        END
                    ), 0) AS tools_in_use,

                    COALESCE(SUM(
                        CASE
                            WHEN a.condition = 'DAMAGED'
                            THEN 1 ELSE 0
                        END
                    ), 0) AS damaged_tools

                FROM tool_assets a

                INNER JOIN locations l
                    ON l.id = a.location_id

                WHERE a.assigned_team_id = ?

                    AND l.branch_id = ?

                    AND a.status NOT IN (
                        'LOST',
                        'RETIRED'
                    )

            `, args: [teamId, Number(team.branch_id)] })).rows[0];

            // ====================================
            // QUANTITY STATISTICS BY UNIT
            // ====================================

            const quantityStatistics = (await tx.execute({ sql: `
                SELECT
                    u.id AS unit_id,
                    u.abbreviation AS unit,

                    COUNT(DISTINCT tq.item_id)
                        AS total_item_types,

                    COALESCE(SUM(tq.quantity), 0)
                        AS total_assigned_quantity

                FROM team_tool_quantities tq

                INNER JOIN items i
                    ON i.id = tq.item_id

                INNER JOIN units u
                    ON u.id = i.unit_id

                INNER JOIN locations l
                    ON l.id = tq.location_id

                WHERE tq.team_id = ?

                    AND l.branch_id = ?

                    AND tq.quantity > 0

                GROUP BY
                    u.id,
                    u.abbreviation

                ORDER BY u.abbreviation ASC

            `, args: [teamId, Number(team.branch_id)] })).rows;

            // ====================================
            // HIGH AND LOW VALUE ITEM TYPES
            // ====================================

            const categories = (await tx.execute({ sql: `
                SELECT

                    COUNT(DISTINCT CASE
                        WHEN i.value_category = 'HIGH'
                        THEN i.id
                    END) AS high_value_types,

                    COUNT(DISTINCT CASE
                        WHEN i.value_category = 'LOW'
                        THEN i.id
                    END) AS low_value_types

                FROM items i

                WHERE i.id IN (

                    SELECT a.item_id

                    FROM tool_assets a

                    INNER JOIN locations l
                        ON l.id = a.location_id

                    WHERE a.assigned_team_id = ?

                        AND l.branch_id = ?

                        AND a.status NOT IN (
                            'LOST',
                            'RETIRED'
                        )

                    UNION

                    SELECT tq.item_id

                    FROM team_tool_quantities tq

                    INNER JOIN locations l
                        ON l.id = tq.location_id

                    WHERE tq.team_id = ?

                        AND l.branch_id = ?

                        AND tq.quantity > 0
                )

            `, args: [teamId,
                Number(team.branch_id),
                teamId,
                Number(team.branch_id)] })).rows[0];

            // ====================================
            // TRANSACTION HISTORY
            // ====================================

            const transactions = (await tx.execute({ sql: `
                SELECT
                    sl.id,
                    sl.transaction_type,
                    sl.quantity,
                    sl.remarks,
                    sl.created_at,
                    i.item_name,
                    a.asset_code,

                    fl.location_name
                        AS from_location,

                    tl.location_name
                        AS to_location

                FROM stock_logs sl

                INNER JOIN items i
                    ON i.id = sl.item_id

                LEFT JOIN tool_assets a
                    ON a.id = sl.asset_id

                LEFT JOIN locations fl
                    ON fl.id = sl.from_location_id

                LEFT JOIN locations tl
                    ON tl.id = sl.to_location_id

                WHERE sl.team_id = ?
                    OR sl.from_team_id = ?

                ORDER BY
                    sl.created_at DESC,
                    sl.id DESC

                LIMIT 100

            `, args: [teamId, teamId] })).rows;

            return {

                team,

                statistics,

                quantityStatistics,

                categories,

                individualTools,

                quantityTools,

                transactions
            };
        });

        const dashboard = await getDashboard;

        if (!dashboard) {

            return res.status(404).json({
                message: "Active team not found."
            });
        }

        res.json(dashboard);

    } catch (error) {

        console.error(
            "Team Leader dashboard error:",
            error
        );

        res.status(500).json({
            message: "Unable to load Team Leader dashboard."
        });
    }
});

// ========================================
// TEAM LEADER BARCODE SCAN
// POST /api/team-leader/barcode/scan
// ========================================

router.post("/barcode/scan", async (req, res) => {

    const { barcode, team_id } = req.body ?? {};

    // ========================================
    // VALIDATE TEAM ID
    // ========================================

    if (
        typeof team_id !== "number" ||
        !Number.isSafeInteger(team_id) ||
        team_id <= 0
    ) {

        return res.status(400).json({

            success: false,

            message: "Please select a valid team."
        });
    }

    // ========================================
    // VALIDATE BARCODE
    // ========================================

    if (
        typeof barcode !== "string" ||
        !barcode.trim() ||
        barcode.trim().length > 200 ||
        /[\x00-\x1F\x7F]/.test(barcode.trim())
    ) {

        return res.status(400).json({

            success: false,

            message: "Invalid barcode."
        });
    }

    const barcodeValue = barcode.trim();

    try {

        const scanItem = withRead(async (tx) => {

            // ====================================
            // VERIFY ACTIVE TEAM AND BRANCH
            // ====================================

            const team = (await tx.execute({ sql: `
                SELECT
                    t.id,
                    t.team_name,
                    t.branch_id,
                    b.branch_name

                FROM teams t

                INNER JOIN branches b
                    ON b.id = t.branch_id

                WHERE t.id = ?

                    AND b.is_active = 1

            `, args: [team_id] })).rows[0];

            if (!team) {

                return {

                    status: 404,

                    body: {

                        success: false,

                        message: "Active team not found."
                    }
                };
            }

            // ====================================
            // FIND REGISTERED TOOL
            // ====================================

            const archivedItem = (await tx.execute({ sql: `
                SELECT id FROM items
                WHERE barcode = ? AND is_archived = 1
            `, args: [barcodeValue] })).rows[0];

            if (archivedItem) {
                return {
                    status: 409,
                    body: {
                        success: false,
                        message: "This tool is archived. Please contact your administrator."
                    }
                };
            }

            const item = (await tx.execute({ sql: `
                SELECT
                    i.id AS item_id,
                    i.item_code,
                    i.item_name,
                    i.description,
                    i.barcode,
                    i.value_category,
                    i.tracking_type,
                    i.minimum_stock,
                    i.is_active,
                    u.unit_name,
                    u.abbreviation AS unit

                FROM items i

                INNER JOIN units u
                    ON u.id = i.unit_id

                WHERE i.barcode = ?

                    AND i.tracking_type = 'QUANTITY'

                    AND i.is_active = 1
                    AND i.is_archived = 0

            `, args: [barcodeValue] })).rows[0];

            if (!item) {

                return {

                    status: 404,

                    body: {

                        success: false,

                        message:
                            "No active quantity-tracked tool matches this barcode."
                    }
                };
            }

            // ====================================
            // GET STOCK WITHIN TEAM'S BRANCH
            // ====================================

            const rows = (await tx.execute({ sql: `

                WITH stock_locations AS (

                    SELECT location_id

                    FROM quantities

                    WHERE item_id = ?

                    UNION

                    SELECT location_id

                    FROM team_tool_quantities

                    WHERE item_id = ?

                        AND quantity > 0
                )

                SELECT

                    l.id AS location_id,

                    l.location_name,

                    b.id AS branch_id,

                    b.branch_name,

                    COALESCE(q.quantity, 0)
                        AS total_quantity,

                    COALESCE((

                        SELECT SUM(tq.quantity)

                        FROM team_tool_quantities tq

                        WHERE tq.item_id = ?

                            AND tq.location_id = l.id

                    ), 0) AS assigned_quantity,

                    COALESCE((

                        SELECT SUM(tq.quantity)

                        FROM team_tool_quantities tq

                        WHERE tq.item_id = ?

                            AND tq.location_id = l.id

                            AND tq.team_id = ?

                    ), 0) AS my_team_quantity

                FROM stock_locations sl

                INNER JOIN locations l
                    ON l.id = sl.location_id

                INNER JOIN branches b
                    ON b.id = l.branch_id

                LEFT JOIN quantities q
                    ON q.location_id = l.id

                    AND q.item_id = ?

                WHERE l.branch_id = ?

                    AND b.is_active = 1

                ORDER BY l.location_name ASC

            `, args: [Number(item.item_id),

                Number(item.item_id),

                Number(item.item_id),

                Number(item.item_id),

                Number(team.id),

                Number(item.item_id),

                Number(team.branch_id)] })).rows;

            // ====================================
            // CALCULATE STOCK AVAILABILITY
            // ====================================

            const stock = rows.map(raw => {
                const row = {
                    ...raw,
                    location_id: Number(raw.location_id),
                    branch_id: Number(raw.branch_id),
                    total_quantity: Number(raw.total_quantity),
                    assigned_quantity: Number(raw.assigned_quantity),
                    my_team_quantity: Number(raw.my_team_quantity)
                };

                const inconsistent =

                    row.assigned_quantity >
                    row.total_quantity;

                return {

                    ...row,

                    stock_inconsistent:
                        inconsistent,

                    available_quantity:

                        inconsistent

                            ? 0

                            : Math.max(
                                0,

                                row.total_quantity -
                                row.assigned_quantity
                            )
                };
            });

            // ====================================
            // TOTAL BRANCH QUANTITY
            // ====================================

            const totalQuantity = stock.reduce(

                (sum, row) =>
                    sum + row.total_quantity,

                0
            );

            // ====================================
            // AVAILABLE BRANCH QUANTITY
            // ====================================

            const availableQuantity = stock.reduce(

                (sum, row) =>
                    sum + row.available_quantity,

                0
            );

            // ====================================
            // QUANTITY ASSIGNED TO SELECTED TEAM
            // ====================================

            const myTeamQuantity = stock.reduce(

                (sum, row) =>
                    sum + row.my_team_quantity,

                0
            );

            // ====================================
            // CHECK INVENTORY CONSISTENCY
            // ====================================

            const hasDiscrepancy = stock.some(

                row => row.stock_inconsistent
            );

            const isAvailable =

                availableQuantity > 0 && !hasDiscrepancy;

            let reason =
                "No available stock in your branch.";

            if (isAvailable) {

                reason =
                    "Stock is available in your branch.";
            }

            if (stock.length === 0) {

                reason =
                    "No stock has been recorded in your branch.";
            }

            if (hasDiscrepancy) {

                reason =
                    "Inventory discrepancy detected. Contact your administrator.";
            }

            // ====================================
            // RETURN BARCODE RESULT
            // ====================================

            return {

                status: 200,

                body: {

                    success: true,

                    found: true,

                    barcode: item.barcode,

                    type: "ITEM",

                    tracking_type: "QUANTITY",

                    data: item,

                    team: team,

                    stock: stock,

                    total_quantity:
                        totalQuantity,

                    available_quantity:
                        availableQuantity,

                    my_team_quantity:
                        myTeamQuantity,

                    stock_inconsistent:
                        hasDiscrepancy,

                    availability: {

                        available:
                            isAvailable,

                        reason: reason
                    }
                }
            };
        });

        const result = await scanItem;

        return res.status(
            result.status
        ).json(result.body);

    } catch (error) {

        console.error(
            "Team Leader barcode scan error:",
            error
        );

        return res.status(500).json({

            success: false,

            message:
                "Unable to retrieve barcode information."
        });
    }
});

// ========================================
// EXPORT ROUTER
// ========================================

export default router;