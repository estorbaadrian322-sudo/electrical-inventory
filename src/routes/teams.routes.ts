import { Router } from "express";
import type { Transaction } from "@libsql/client";
import turso from "../database.turso";

async function withTransaction<T>(operation: (tx: Transaction) => Promise<T>, mode: "read" | "write" = "write"): Promise<T> {
    const tx = await turso.transaction(mode);
    try {
        const result = await operation(tx);
        await tx.commit();
        return result;
    } catch (error) {
        if (!tx.closed) {
            try { await tx.rollback(); } catch (rollbackError) {
                console.error("Rollback failed:", rollbackError);
            }
        }
        throw error;
    } finally {
        if (!tx.closed) tx.close();
    }
}

const router = Router();

// ========================================
// VALIDATION
// ========================================

function validId(id: number): boolean {
    return Number.isSafeInteger(id) && id > 0;
}

async function teamExists(
    tx: Transaction,
    name: string,
    excludeId: number = 0
): Promise<boolean> {

    const team = (await tx.execute({ sql: `
        SELECT id
        FROM teams
        WHERE LOWER(team_name) = LOWER(?)
        AND id != ?
    `, args: [name, excludeId] })).rows[0];

    return Boolean(team);
}

async function branchExists(tx: Transaction, id: number): Promise<boolean> {

    const branch = (await tx.execute({ sql: `
        SELECT id
        FROM branches
        WHERE id = ?
        AND is_active = 1
    `, args: [id] })).rows[0];

    return Boolean(branch);
}

// ========================================
// GET ALL TEAMS
// ========================================

router.get("/", async (req, res) => {

    try {

        const teams = (await turso.execute({ sql: `
            SELECT
                t.id,
                t.team_name,
                t.leader_user_id,
                t.branch_id,
                t.created_at,

                b.branch_name,

                l.id AS location_id,
                l.location_name,

                (
                    SELECT COUNT(*)
                    FROM tool_assets ta
                    WHERE ta.assigned_team_id = t.id
                    AND ta.status NOT IN ('LOST', 'RETIRED')
                ) AS individual_tools,

                (
                    SELECT COALESCE(SUM(ttq.quantity), 0)
                    FROM team_tool_quantities ttq
                    WHERE ttq.team_id = t.id
                ) AS quantity_tools

            FROM teams t

            LEFT JOIN branches b
                ON b.id = t.branch_id

            LEFT JOIN team_locations tl
                ON tl.team_id = t.id

            LEFT JOIN locations l
                ON l.id = tl.location_id

            ORDER BY t.team_name ASC

        `, args: [] })).rows;

        res.setHeader("Cache-Control", "no-store");
        res.json(teams);

    } catch (error) {

        console.error(error);

        res.status(500).json({
            message: "Failed to retrieve teams."
        });
    }
});

// ========================================
// GET TEAM DETAILS
// ========================================

router.get("/:id", async (req, res) => {

    try {

        const id = Number(req.params.id);

        if (!validId(id)) {
            return res.status(400).json({
                message: "Invalid team ID."
            });
        }

        const details = await withTransaction(async (tx) => {
        const team = (await tx.execute({ sql: `
            SELECT
                t.*,
                b.branch_name,
                l.id AS location_id,
                l.location_name

            FROM teams t

            LEFT JOIN branches b
                ON b.id = t.branch_id

            LEFT JOIN team_locations tl
                ON tl.team_id = t.id

            LEFT JOIN locations l
                ON l.id = tl.location_id

            WHERE t.id = ?
        `, args: [id] })).rows[0];

        if (!team) {
            return null;
        }

        // Individually tracked tools
        const individualTools = (await tx.execute({ sql: `
            SELECT
                ta.id,
                ta.asset_code,
                ta.barcode,
                i.item_name,
                i.value_category,
                ta.condition,
                ta.status,
                l.location_name

            FROM tool_assets ta

            INNER JOIN items i
                ON i.id = ta.item_id

            LEFT JOIN locations l
                ON l.id = ta.location_id

            WHERE ta.assigned_team_id = ?
            AND ta.status NOT IN ('LOST', 'RETIRED')

            ORDER BY i.item_name ASC
        `, args: [id] })).rows;

        // Quantity-tracked tools
        const quantityTools = (await tx.execute({ sql: `
            SELECT
                i.id AS item_id,
                i.item_name,
                i.value_category,
                ttq.quantity,
                u.abbreviation AS unit,
                l.location_name

            FROM team_tool_quantities ttq

            INNER JOIN items i
                ON i.id = ttq.item_id

            INNER JOIN units u
                ON u.id = i.unit_id

            INNER JOIN locations l
                ON l.id = ttq.location_id

            WHERE ttq.team_id = ?
            AND ttq.quantity > 0

            ORDER BY i.item_name ASC
        `, args: [id] })).rows;

        return {
            team,
            individualTools,
            quantityTools
        };
        }, "read");
        if (!details) return res.status(404).json({ message: "Team not found." });
        res.json(details);

    } catch (error) {

        console.error(error);

        res.status(500).json({
            message: "Failed to retrieve team details."
        });
    }
});

// ========================================
// ADD TEAM
// ========================================

router.post("/", async (req, res) => {

    try {

        const name =
            typeof req.body?.team_name === "string"
                ? req.body.team_name.trim()
                : "";

        const branchId = Number(req.body?.branch_id);

        if (!name || name.length > 100 || !validId(branchId)) {

            return res.status(400).json({
                message: "A valid team name and branch are required."
            });
        }

        const result = await withTransaction(async (tx) => {

            if (!(await branchExists(tx, branchId))) {
                return { status: "invalid_branch" };
            }

            if (await teamExists(tx, name)) {
                return { status: "duplicate" };
            }

            const result = await tx.execute({ sql: `
                INSERT INTO teams (
                    team_name,
                    branch_id
                )
                VALUES (?, ?)
            `, args: [name, branchId] });

            return {
                status: "success",
                id: Number(result.lastInsertRowid)
            };
        });


        if (result.status === "invalid_branch") {

            return res.status(400).json({
                message: "Branch does not exist or is inactive."
            });
        }

        if (result.status === "duplicate") {

            return res.status(409).json({
                message: "Team name already exists."
            });
        }

        res.status(201).json({
            message: "Team added successfully.",
            team: {
                id: result.id,
                team_name: name,
                branch_id: branchId,
                leader_user_id: null
            }
        });

    } catch (error) {

        console.error(error);

        res.status(500).json({
            message: "Failed to add team."
        });
    }
});

// ========================================
// EDIT TEAM
// ========================================

router.put("/:id", async (req, res) => {

    try {

        const id = Number(req.params.id);

        const name =
            typeof req.body?.team_name === "string"
                ? req.body.team_name.trim()
                : "";

        if (!validId(id) || !name || name.length > 100) {

            return res.status(400).json({
                message: "Invalid team information."
            });
        }

        const result = await withTransaction(async (tx) => {

            const team = (await tx.execute({ sql: `
                SELECT id
                FROM teams
                WHERE id = ?
            `, args: [id] })).rows[0];

            if (!team) {
                return "not_found";
            }

            if (await teamExists(tx, name, id)) {
                return "duplicate";
            }

            await tx.execute({ sql: `
                UPDATE teams
                SET team_name = ?
                WHERE id = ?
            `, args: [name, id] });

            return "success";
        });


        if (result === "not_found") {

            return res.status(404).json({
                message: "Team not found."
            });
        }

        if (result === "duplicate") {

            return res.status(409).json({
                message: "Team name already exists."
            });
        }

        res.json({
            message: "Team updated successfully."
        });

    } catch (error) {

        console.error(error);

        res.status(500).json({
            message: "Failed to update team."
        });
    }
});

// ========================================
// ASSIGN TEAM LOCATION
// ========================================

router.patch("/:id/location", async (req, res) => {

    try {

        const teamId = Number(req.params.id);
        const locationId = Number(req.body?.location_id);

        if (!validId(teamId) || !validId(locationId)) {

            return res.status(400).json({
                message: "Invalid team or location."
            });
        }

        const result = await withTransaction(async (tx) => {

            const teamResult = await tx.execute({ sql: `
                SELECT id, branch_id
                FROM teams
                WHERE id = ?
            `, args: [teamId] });
            const teamRow = teamResult.rows[0];
            const team = teamRow ? {
                id: Number(teamRow.id),
                branch_id: teamRow.branch_id === null
                    ? null
                    : Number(teamRow.branch_id)
            } : undefined;

            if (!team) {
                return "team_not_found";
            }

            const locationResult = await tx.execute({ sql: `
                SELECT id, branch_id
                FROM locations
                WHERE id = ?
            `, args: [locationId] });
            const locationRow = locationResult.rows[0];
            const location = locationRow ? {
                id: Number(locationRow.id),
                branch_id: locationRow.branch_id === null
                    ? null
                    : Number(locationRow.branch_id)
            } : undefined;

            if (!location) {
                return "location_not_found";
            }

            // Prevent assignment to another branch
            if (
                team.branch_id === null ||
                location.branch_id !== team.branch_id
            ) {
                return "branch_mismatch";
            }

            if (!(await branchExists(tx, team.branch_id))) {
                return "inactive_branch";
            }

            const currentResult = await tx.execute({ sql: `
                SELECT location_id
                FROM team_locations
                WHERE team_id = ?
            `, args: [teamId] });
            const currentRow = currentResult.rows[0];
            const current = currentRow ? {
                location_id: Number(currentRow.location_id)
            } : undefined;

            if (current?.location_id === locationId) {
                return "success";
            }

            // Prevent location changes while holding tools
            const assets = (await tx.execute({ sql: `
                SELECT id
                FROM tool_assets
                WHERE assigned_team_id = ?
                LIMIT 1
            `, args: [teamId] })).rows[0];

            const quantities = (await tx.execute({ sql: `
                SELECT id
                FROM team_tool_quantities
                WHERE team_id = ?
                AND quantity > 0
                LIMIT 1
            `, args: [teamId] })).rows[0];

            if (assets || quantities) {
                return "tools_assigned";
            }

            await tx.execute({ sql: `
                INSERT INTO team_locations (
                    team_id,
                    location_id
                )
                VALUES (?, ?)

                ON CONFLICT(team_id)
                DO UPDATE SET
                    location_id = excluded.location_id,
                    assigned_at = CURRENT_TIMESTAMP
            `, args: [teamId, locationId] });

            return "success";
        });


        if (result === "team_not_found") {

            return res.status(404).json({
                message: "Team not found."
            });
        }

        if (result === "location_not_found") {

            return res.status(404).json({
                message: "Location not found."
            });
        }

        if (result === "branch_mismatch") {

            return res.status(400).json({
                message: "Team and location must belong to the same branch."
            });
        }

        if (result === "inactive_branch") {

            return res.status(409).json({
                message: "The branch is inactive."
            });
        }

        if (result === "tools_assigned") {

            return res.status(409).json({
                message: "Return or transfer assigned tools before changing location."
            });
        }

        res.json({
            message: "Team location assigned successfully."
        });

    } catch (error) {

        console.error(error);

        res.status(500).json({
            message: "Failed to assign team location."
        });
    }
});

// ========================================
// DELETE TEAM
// ========================================

router.delete("/:id", async (req, res) => {

    try {

        const id = Number(req.params.id);

        if (!validId(id)) {

            return res.status(400).json({
                message: "Invalid team ID."
            });
        }

        const result = await withTransaction(async (tx) => {

            const team = (await tx.execute({ sql: `
                SELECT id
                FROM teams
                WHERE id = ?
            `, args: [id] })).rows[0];

            if (!team) {
                return "not_found";
            }

            // Check individually tracked tools
            const assets = (await tx.execute({ sql: `
                SELECT id
                FROM tool_assets
                WHERE assigned_team_id = ?
                LIMIT 1
            `, args: [id] })).rows[0];

            // Check quantity-tracked tools
            const quantities = (await tx.execute({ sql: `
                SELECT id
                FROM team_tool_quantities
                WHERE team_id = ?
                AND quantity > 0
                LIMIT 1
            `, args: [id] })).rows[0];

            // Preserve transaction history
            const transactions = (await tx.execute({ sql: `
                SELECT id
                FROM stock_logs
                WHERE team_id = ?
                OR from_team_id = ?
                LIMIT 1
            `, args: [id, id] })).rows[0];

            if (assets || quantities || transactions) {
                return "in_use";
            }

            await tx.execute({ sql: `
                DELETE FROM team_tool_quantities
                WHERE team_id = ?
                AND quantity = 0
            `, args: [id] });

            await tx.execute({ sql: `
                DELETE FROM team_locations
                WHERE team_id = ?
            `, args: [id] });

            await tx.execute({ sql: `
                DELETE FROM teams
                WHERE id = ?
            `, args: [id] });

            return "success";
        });


        if (result === "not_found") {

            return res.status(404).json({
                message: "Team not found."
            });
        }

        if (result === "in_use") {

            return res.status(409).json({
                message: "Cannot delete a team with assigned tools or transaction history."
            });
        }

        res.json({
            message: "Team deleted successfully."
        });

    } catch (error) {

        console.error(error);

        res.status(500).json({
            message: "Failed to delete team."
        });
    }
});

export default router;