
import { Router } from "express";
import type { Transaction } from "@libsql/client";
import turso from "../database.turso";

const router = Router();

// ========================================
// VALIDATE BRANCH ID
// ========================================

function validId(id: number): boolean {

    return Number.isSafeInteger(id) && id > 0;

}

// ========================================
// DATABASE TRANSACTION HELPER
// ========================================

async function withTransaction<T>(
    operation: (tx: Transaction) => Promise<T>,
    mode: "write" | "read" = "write"
): Promise<T> {

    const tx = await turso.transaction(mode);

    try {

        const result = await operation(tx);

        await tx.commit();

        return result;

    } catch (error) {

        if (!tx.closed) {

            try {
                await tx.rollback();
            } catch (rollbackError) {
                console.error(
                    "Rollback failed:",
                    rollbackError
                );
            }

        }

        throw error;

    } finally {

        if (!tx.closed) {
            tx.close();
        }

    }

}

// ========================================
// CHECK DUPLICATE BRANCH CODE
// ========================================

async function branchExists(
    tx: Transaction,
    code: string,
    excludeId: number = 0
): Promise<boolean> {

    const result = await tx.execute({

        sql: `
            SELECT id
            FROM branches
            WHERE LOWER(branch_code) = LOWER(?)
            AND id != ?
            LIMIT 1
        `,

        args: [code, excludeId]

    });

    return result.rows.length > 0;

}

// ========================================
// GET: RETRIEVE ALL BRANCHES
// ========================================

router.get("/", async (req, res) => {

    try {

        const result = await turso.execute(`
            SELECT
                b.id,
                b.branch_code,
                b.branch_name,
                b.address,
                b.is_active,
                b.created_at,
                b.updated_at,
                ba.external_user_id AS admin_user_id,

                (
                    SELECT COUNT(*)
                    FROM teams
                    WHERE branch_id = b.id
                ) AS total_teams,

                (
                    SELECT COUNT(*)
                    FROM locations
                    WHERE branch_id = b.id
                ) AS total_locations

            FROM branches b

            LEFT JOIN branch_admins ba
                ON ba.branch_id = b.id

            ORDER BY b.branch_name ASC
        `);

        const branches = result.rows.map(row => ({

            id: Number(row.id),

            branch_code: row.branch_code,

            branch_name: row.branch_name,

            address: row.address,

            is_active: Number(row.is_active),

            created_at: row.created_at,

            updated_at: row.updated_at,

            admin_user_id: row.admin_user_id,

            total_teams: Number(row.total_teams),

            total_locations: Number(
                row.total_locations
            )

        }));

        res.setHeader(
            "Cache-Control",
            "no-store"
        );

        res.json(branches);

    } catch (error) {

        console.error(
            "Retrieve branches error:",
            error
        );

        res.status(500).json({
            message: "Failed to retrieve branches."
        });

    }

});

// ========================================
// GET: RETRIEVE BRANCH DETAILS
// ========================================

router.get("/:id", async (req, res) => {

    try {

        const id = Number(req.params.id);

        if (!validId(id)) {

            return res.status(400).json({
                message: "Invalid branch ID."
            });

        }

        const details = await withTransaction(
            async (tx) => {

                const branchResult = await tx.execute({

                    sql: `
                        SELECT
                            b.*,
                            ba.external_user_id
                                AS admin_user_id

                        FROM branches b

                        LEFT JOIN branch_admins ba
                            ON ba.branch_id = b.id

                        WHERE b.id = ?
                    `,

                    args: [id]

                });

                const branch = branchResult.rows[0];

                if (!branch) {
                    return null;
                }

                const teamsResult = await tx.execute({

                    sql: `
                        SELECT *
                        FROM teams
                        WHERE branch_id = ?
                        ORDER BY team_name ASC
                    `,

                    args: [id]

                });

                const locationsResult = await tx.execute({

                    sql: `
                        SELECT *
                        FROM locations
                        WHERE branch_id = ?
                        ORDER BY location_name ASC
                    `,

                    args: [id]

                });

                return {

                    branch: {
                        ...branch
                    },

                    teams: teamsResult.rows.map(
                        row => ({ ...row })
                    ),

                    locations: locationsResult.rows.map(
                        row => ({ ...row })
                    )

                };

            },

            "read"

        );

        if (!details) {

            return res.status(404).json({
                message: "Branch not found."
            });

        }

        res.setHeader(
            "Cache-Control",
            "no-store"
        );

        res.json(details);

    } catch (error) {

        console.error(
            "Retrieve branch details error:",
            error
        );

        res.status(500).json({
            message: "Failed to retrieve branch details."
        });

    }

});

// ========================================
// POST: CREATE BRANCH
// ========================================

router.post("/", async (req, res) => {

    try {

        const code =
            typeof req.body?.branch_code === "string"
                ? req.body.branch_code
                    .trim()
                    .toUpperCase()
                : "";

        const name =
            typeof req.body?.branch_name === "string"
                ? req.body.branch_name.trim()
                : "";

        const address =
            typeof req.body?.address === "string"
                ? req.body.address.trim()
                : "";

        if (!code || !name) {

            return res.status(400).json({
                message:
                    "Branch code and name are required."
            });

        }

        const result = await withTransaction(
            async (tx) => {

                if (await branchExists(tx, code)) {
                    return null;
                }

                return await tx.execute({

                    sql: `
                        INSERT INTO branches (
                            branch_code,
                            branch_name,
                            address
                        )
                        VALUES (?, ?, ?)
                    `,

                    args: [
                        code,
                        name,
                        address
                    ]

                });

            }
        );

        if (!result) {

            return res.status(409).json({
                message: "Branch code already exists."
            });

        }

        res.status(201).json({

            message: "Branch added successfully.",

            branch: {

                id: Number(result.lastInsertRowid),

                branch_code: code,

                branch_name: name,

                address,

                is_active: 1

            }

        });

    } catch (error) {

        console.error(
            "Create branch error:",
            error
        );

        res.status(500).json({
            message: "Failed to add branch."
        });

    }

});

// ========================================
// PUT: UPDATE BRANCH INFORMATION
// ========================================

router.put("/:id", async (req, res) => {

    try {

        const id = Number(req.params.id);

        const code =
            typeof req.body?.branch_code === "string"
                ? req.body.branch_code
                    .trim()
                    .toUpperCase()
                : "";

        const name =
            typeof req.body?.branch_name === "string"
                ? req.body.branch_name.trim()
                : "";

        const address =
            typeof req.body?.address === "string"
                ? req.body.address.trim()
                : "";

        if (!validId(id) || !code || !name) {

            return res.status(400).json({
                message: "Invalid branch information."
            });

        }

        const result = await withTransaction(
            async (tx) => {

                const branch = await tx.execute({

                    sql: `
                        SELECT id
                        FROM branches
                        WHERE id = ?
                    `,

                    args: [id]

                });

                if (branch.rows.length === 0) {
                    return "not_found";
                }

                if (
                    await branchExists(
                        tx,
                        code,
                        id
                    )
                ) {
                    return "duplicate";
                }

                await tx.execute({

                    sql: `
                        UPDATE branches
                        SET
                            branch_code = ?,
                            branch_name = ?,
                            address = ?,
                            updated_at = CURRENT_TIMESTAMP
                        WHERE id = ?
                    `,

                    args: [
                        code,
                        name,
                        address,
                        id
                    ]

                });

                return "success";

            }
        );

        if (result === "not_found") {

            return res.status(404).json({
                message: "Branch not found."
            });

        }

        if (result === "duplicate") {

            return res.status(409).json({
                message: "Branch code already exists."
            });

        }

        res.json({
            message: "Branch updated successfully."
        });

    } catch (error) {

        console.error(
            "Update branch error:",
            error
        );

        res.status(500).json({
            message: "Failed to update branch."
        });

    }

});

// ========================================
// PATCH: ACTIVATE OR DEACTIVATE BRANCH
// ========================================

router.patch("/:id/status", async (req, res) => {

    try {

        const id = Number(req.params.id);

        const { is_active } = req.body ?? {};

        if (
            !validId(id) ||
            (is_active !== 0 && is_active !== 1)
        ) {

            return res.status(400).json({
                message: "Invalid branch status."
            });

        }

        const result = await turso.execute({

            sql: `
                UPDATE branches
                SET
                    is_active = ?,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `,

            args: [
                is_active,
                id
            ]

        });

        if (result.rowsAffected === 0) {

            return res.status(404).json({
                message: "Branch not found."
            });

        }

        res.json({

            message: is_active === 1

                ? "Branch activated successfully."

                : "Branch deactivated successfully."

        });

    } catch (error) {

        console.error(
            "Update branch status error:",
            error
        );

        res.status(500).json({
            message: "Failed to update branch status."
        });

    }

});

export default router;
