import { Router } from "express";
import type { Transaction } from "@libsql/client";
import turso from "../database.turso";

const router = Router();

async function withTransaction<T>(
    operation: (tx: Transaction) => Promise<T>,
    mode: "read" | "write" = "write"
): Promise<T> {
    const tx = await turso.transaction(mode);
    try {
        const result = await operation(tx);
        await tx.commit();
        return result;
    } catch (error) {
        if (!tx.closed) {
            try { await tx.rollback(); }
            catch (rollbackError) { console.error("Rollback failed:", rollbackError); }
        }
        throw error;
    } finally {
        if (!tx.closed) tx.close();
    }
}


// ========================================
// INTERFACES
// ========================================

interface LocationRecord {
    id: number;
    name: string;
    description: string | null;
    branch_id: number | null;
    branch_name: string | null;
    created_at: string;
}

interface LocationTool {
    name: string;
    category: string;
    quantity: number;
    status: string;
    unit: string;
    tracking_type: string;
}

// ========================================
// VALIDATION
// ========================================

function validId(id: number): boolean {

    return Number.isSafeInteger(id) && id > 0;
}

async function branchExists(tx: Transaction, id: number): Promise<boolean> {

    return Boolean(
        (await tx.execute({ sql: `
            SELECT id
            FROM branches
            WHERE id = ?
            AND is_active = 1
        `, args: [id] })).rows[0]
    );
}

async function locationExists(
    tx: Transaction,
    name: string,
    excludeId: number = 0
): Promise<boolean> {

    return Boolean(
        (await tx.execute({ sql: `
            SELECT id
            FROM locations
            WHERE LOWER(location_name) = LOWER(?)
            AND id != ?
        `, args: [name, excludeId] })).rows[0]
    );
}

// ========================================
// LOCATION DEPENDENCIES
// ========================================

async function locationInUse(tx: Transaction, id: number): Promise<boolean> {

    const quantity = (await tx.execute({ sql: `
        SELECT id
        FROM quantities
        WHERE location_id = ?
        LIMIT 1
    `, args: [id] })).rows[0];

    const asset = (await tx.execute({ sql: `
        SELECT id
        FROM tool_assets
        WHERE location_id = ?
        LIMIT 1
    `, args: [id] })).rows[0];

    const log = (await tx.execute({ sql: `
        SELECT id
        FROM stock_logs
        WHERE from_location_id = ?
        OR to_location_id = ?
        LIMIT 1
    `, args: [id, id] })).rows[0];

    const team = (await tx.execute({ sql: `
        SELECT team_id
        FROM team_locations
        WHERE location_id = ?
        LIMIT 1
    `, args: [id] })).rows[0];

    const teamQuantity = (await tx.execute({ sql: `
        SELECT id
        FROM team_tool_quantities
        WHERE location_id = ?
        LIMIT 1
    `, args: [id] })).rows[0];

    return Boolean(
        quantity ||
        asset ||
        log ||
        team ||
        teamQuantity
    );
}

// ========================================
// GET ALL LOCATIONS
// ========================================

router.get("/", async (req, res) => {

    try {

        const locations = (await turso.execute({ sql: `
            SELECT
                l.id,
                l.location_name AS name,
                l.description,
                l.branch_id,
                b.branch_name,
                l.created_at

            FROM locations l

            LEFT JOIN branches b
                ON b.id = l.branch_id

            ORDER BY l.location_name ASC

        `, args: [] })).rows;

        res.setHeader("Cache-Control", "no-store");
        res.json(locations);

    } catch (error) {

        console.error(error);

        res.status(500).json({
            message: "Failed to retrieve locations."
        });
    }
});

// ========================================
// GET LOCATION OVERVIEW
// ========================================

router.get("/overview", async (req, res) => {

    try {

        const getOverview = await withTransaction(async (tx) => {

            const locations = (await tx.execute({ sql: `
                SELECT
                    l.id,
                    l.location_name AS name,
                    l.description,
                    l.branch_id,
                    b.branch_name,
                    l.created_at

                FROM locations l

                LEFT JOIN branches b
                    ON b.id = l.branch_id

                ORDER BY l.location_name ASC

            `, args: [] })).rows as unknown as LocationRecord[];

            // Assigned teams and team leaders

            const teamsQuery = `
                SELECT
                    t.id,
                    t.team_name AS name,
                    t.leader_user_id AS leader,
                    t.branch_id,
                    tl.assigned_at

                FROM team_locations tl

                INNER JOIN teams t
                    ON t.id = tl.team_id

                WHERE tl.location_id = ?

                ORDER BY t.team_name ASC
            `;

            // Individually tracked tools

            const individualToolsQuery = `
                SELECT
                    i.item_name AS name,
                    i.value_category AS category,
                    COUNT(ta.id) AS quantity,
                    ta.status,
                    u.abbreviation AS unit,
                    i.tracking_type

                FROM tool_assets ta

                INNER JOIN items i
                    ON i.id = ta.item_id

                INNER JOIN units u
                    ON u.id = i.unit_id

                WHERE ta.location_id = ?
                AND i.tracking_type = 'INDIVIDUAL'
                AND ta.status NOT IN ('LOST', 'RETIRED')

                GROUP BY
                    i.id,
                    ta.status

                ORDER BY i.item_name ASC
            `;

            // Quantity-tracked tools

            const quantityToolsQuery = `
                SELECT
                    i.item_name AS name,
                    i.value_category AS category,
                    q.quantity,
                    'STOCK' AS status,
                    u.abbreviation AS unit,
                    i.tracking_type

                FROM quantities q

                INNER JOIN items i
                    ON i.id = q.item_id

                INNER JOIN units u
                    ON u.id = i.unit_id

                WHERE q.location_id = ?
                AND q.quantity > 0
                AND i.tracking_type = 'QUANTITY'

                ORDER BY i.item_name ASC
            `;

            // Quantity-tracked tools assigned to teams

            const teamToolsQuery = `
                SELECT
                    t.id AS team_id,
                    t.team_name,
                    i.id AS item_id,
                    i.item_name AS name,
                    i.value_category AS category,
                    ttq.quantity,
                    u.abbreviation AS unit

                FROM team_tool_quantities ttq

                INNER JOIN teams t
                    ON t.id = ttq.team_id

                INNER JOIN items i
                    ON i.id = ttq.item_id

                INNER JOIN units u
                    ON u.id = i.unit_id

                WHERE ttq.location_id = ?
                AND ttq.quantity > 0

                ORDER BY
                    t.team_name ASC,
                    i.item_name ASC
            `;

            const overview = [];
            for (const location of locations) {

                const teams =
                    (await tx.execute({ sql: teamsQuery, args: [location.id] })).rows;

                const individualTools =
                    (await tx.execute({ sql: individualToolsQuery, args: [location.id] })).rows as unknown as LocationTool[];

                const quantityTools =
                    (await tx.execute({ sql: quantityToolsQuery, args: [location.id] })).rows as unknown as LocationTool[];

                const teamTools =
                    (await tx.execute({ sql: teamToolsQuery, args: [location.id] })).rows;

                const tools = [
                    ...individualTools,
                    ...quantityTools
                ];

                const totalIndividualTools =
                    individualTools.reduce(
                        (total, tool) =>
                            total + tool.quantity,
                        0
                    );

                const quantityByUnit:
                    Record<string, number> =
                        Object.create(null);

                for (const tool of quantityTools) {

                    quantityByUnit[tool.unit] =
                        (quantityByUnit[tool.unit] || 0)
                        + tool.quantity;
                }

                overview.push({

                    ...location,

                    teams,

                    tools,

                    individualTools,

                    quantityTools,

                    teamTools,

                    totalTeams: teams.length,

                    totalIndividualTools,

                    quantityByUnit

                });
            }
            return overview;
        }, "read");

        res.setHeader("Cache-Control", "no-store");
        res.json(getOverview);

    } catch (error) {

        console.error(error);

        res.status(500).json({
            message: "Failed to retrieve location overview."
        });
    }
});

// ========================================
// ADD LOCATION
// ========================================

router.post("/", async (req, res) => {

    try {

        const name =
            typeof req.body?.name === "string"
                ? req.body.name.trim()
                : "";

        const description =
            typeof req.body?.description === "string"
                ? req.body.description.trim()
                : "";

        const branchId =
            Number(req.body?.branch_id);

        if (
            !name ||
            name.length > 100 ||
            description.length > 500 ||
            !validId(branchId)
        ) {

            return res.status(400).json({
                message:
                    "A valid location name and branch are required."
            });
        }

        const createLocation = await withTransaction(async (tx) => {

            if (!await branchExists(tx, branchId)) {

                return {
                    status: "invalid_branch"
                };
            }

            if (await locationExists(tx, name)) {

                return {
                    status: "duplicate"
                };
            }

            const result = (await tx.execute({ sql: `
                INSERT INTO locations (
                    location_name,
                    description,
                    branch_id
                )
                VALUES (?, ?, ?)
            `, args: [name,
                description,
                branchId] }));

            return {
                status: "success",
                id: Number(result.lastInsertRowid)
            };
        });

        const result = createLocation;

        if (result.status === "invalid_branch") {

            return res.status(400).json({
                message:
                    "Branch does not exist or is inactive."
            });
        }

        if (result.status === "duplicate") {

            return res.status(409).json({
                message: "Location already exists."
            });
        }

        res.status(201).json({

            message: "Location added successfully.",

            location: {
                id: result.id,
                name,
                description,
                branch_id: branchId
            }
        });

    } catch (error) {

        console.error(error);

        res.status(500).json({
            message: "Failed to add location."
        });
    }
});

// ========================================
// UPDATE LOCATION
// ========================================

router.put("/:id", async (req, res) => {

    try {

        const id = Number(req.params.id);

        const name =
            typeof req.body?.name === "string"
                ? req.body.name.trim()
                : "";

        const description =
            typeof req.body?.description === "string"
                ? req.body.description.trim()
                : "";

        const branchId =
            Number(req.body?.branch_id);

        if (
            !validId(id) ||
            !name ||
            name.length > 100 ||
            description.length > 500 ||
            !validId(branchId)
        ) {

            return res.status(400).json({
                message: "Invalid location information."
            });
        }

        const updateLocation = await withTransaction(async (tx) => {

            const location = (await tx.execute({ sql: `
                SELECT id, branch_id
                FROM locations
                WHERE id = ?
            `, args: [id] })).rows[0] as unknown as {
                id: number;
                branch_id: number | null;
            } | undefined;

            if (!location) {
                return "not_found";
            }

            if (await locationExists(tx, name, id)) {
                return "duplicate";
            }

            // Validate new branch assignments.

            if (location.branch_id !== branchId) {

                if (!await branchExists(tx, branchId)) {
                    return "invalid_branch";
                }

                // Prevent unsafe branch reassignment.

                if (await locationInUse(tx, id)) {
                    return "in_use";
                }
            }

            (await tx.execute({ sql: `
                UPDATE locations
                SET
                    location_name = ?,
                    description = ?,
                    branch_id = ?
                WHERE id = ?
            `, args: [name,
                description,
                branchId,
                id] }));

            return "success";
        });

        const result = updateLocation;

        if (result === "not_found") {

            return res.status(404).json({
                message: "Location not found."
            });
        }

        if (result === "duplicate") {

            return res.status(409).json({
                message: "Location already exists."
            });
        }

        if (result === "invalid_branch") {

            return res.status(400).json({
                message:
                    "Branch does not exist or is inactive."
            });
        }

        if (result === "in_use") {

            return res.status(409).json({
                message:
                    "Cannot change the branch of a location with assigned teams, inventory, or transaction records."
            });
        }

        res.json({
            message: "Location updated successfully."
        });

    } catch (error) {

        console.error(error);

        res.status(500).json({
            message: "Failed to update location."
        });
    }
});

// ========================================
// DELETE LOCATION
// ========================================

router.delete("/:id", async (req, res) => {

    try {

        const id = Number(req.params.id);

        if (!validId(id)) {

            return res.status(400).json({
                message: "Invalid location ID."
            });
        }

        const deleteLocation = await withTransaction(async (tx) => {

            const location = (await tx.execute({ sql: `
                SELECT id
                FROM locations
                WHERE id = ?
            `, args: [id] })).rows[0];

            if (!location) {
                return "not_found";
            }

            if (await locationInUse(tx, id)) {
                return "in_use";
            }

            (await tx.execute({ sql: `
                DELETE FROM locations
                WHERE id = ?
            `, args: [id] }));

            return "success";
        });

        const result = deleteLocation;

        if (result === "not_found") {

            return res.status(404).json({
                message: "Location not found."
            });
        }

        if (result === "in_use") {

            return res.status(409).json({
                message:
                    "Cannot delete a location with assigned teams, inventory, or transaction records."
            });
        }

        res.json({
            message: "Location deleted successfully."
        });

    } catch (error) {

        console.error(error);

        res.status(500).json({
            message: "Failed to delete location."
        });
    }
});

export default router;