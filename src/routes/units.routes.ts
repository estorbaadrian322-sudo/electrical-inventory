
import { Router } from "express";
import type { Transaction } from "@libsql/client";
import turso from "../database.turso";

const router = Router();

// ========================================
// DATABASE TRANSACTION HELPER
// ========================================

async function withTransaction<T>(
    operation: (tx: Transaction) => Promise<T>
): Promise<T> {

    const tx = await turso.transaction("write");

    try {

        const result = await operation(tx);

        await tx.commit();

        return result;

    } catch (error) {

        if (!tx.closed) {
            await tx.rollback();
        }

        throw error;

    } finally {

        if (!tx.closed) {
            tx.close();
        }

    }
}

// ========================================
// CHECK DUPLICATE UNITS
// ========================================

async function unitExists(
    tx: Transaction,
    name: string,
    abbreviation: string,
    excludeId: number = 0
): Promise<boolean> {

    const result = await tx.execute({

        sql: `
            SELECT id
            FROM units
            WHERE (
                LOWER(unit_name) = LOWER(?)
                OR LOWER(abbreviation) = LOWER(?)
            )
            AND id != ?
            LIMIT 1
        `,

        args: [
            name,
            abbreviation,
            excludeId
        ]

    });

    return result.rows.length > 0;
}

// ========================================
// GET: RETRIEVE ALL UNITS
// ========================================

router.get("/", async (req, res) => {

    try {

        const result = await turso.execute(`
            SELECT
                id,
                unit_name AS name,
                abbreviation
            FROM units
            ORDER BY unit_name ASC
        `);

        const units = result.rows.map(row => ({
            id: Number(row.id),
            name: String(row.name),
            abbreviation: String(row.abbreviation)
        }));

        res.setHeader("Cache-Control", "no-store");

        res.json(units);

    } catch (error) {

        console.error("Retrieve units error:", error);

        res.status(500).json({
            message: "Failed to retrieve units."
        });

    }

});

// ========================================
// POST: ADD A NEW UNIT
// ========================================

router.post("/", async (req, res) => {

    try {

        const name =
            typeof req.body?.name === "string"
                ? req.body.name.trim()
                : "";

        const abbreviation =
            typeof req.body?.abbreviation === "string"
                ? req.body.abbreviation.trim()
                : "";

        if (!name || !abbreviation) {

            return res.status(400).json({
                message: "Please complete all fields."
            });

        }

        const result = await withTransaction(
            async (tx) => {

                if (
                    await unitExists(
                        tx,
                        name,
                        abbreviation
                    )
                ) {
                    return null;
                }

                const inserted = await tx.execute({

                    sql: `
                        INSERT INTO units (
                            unit_name,
                            abbreviation
                        )
                        VALUES (?, ?)
                    `,

                    args: [
                        name,
                        abbreviation
                    ]

                });

                return inserted;

            }
        );

        if (!result) {

            return res.status(409).json({
                message: "This unit already exists."
            });

        }

        res.status(201).json({

            message: "Unit added successfully.",

            unit: {
                id: Number(result.lastInsertRowid),
                name,
                abbreviation
            }

        });

    } catch (error) {

        console.error("Add unit error:", error);

        res.status(500).json({
            message: "Failed to add unit."
        });

    }

});

// ========================================
// PUT: UPDATE AN EXISTING UNIT
// ========================================

router.put("/:id", async (req, res) => {

    try {

        const id = Number(req.params.id);

        const name =
            typeof req.body?.name === "string"
                ? req.body.name.trim()
                : "";

        const abbreviation =
            typeof req.body?.abbreviation === "string"
                ? req.body.abbreviation.trim()
                : "";

        if (
            !Number.isSafeInteger(id) ||
            id <= 0 ||
            !name ||
            !abbreviation
        ) {

            return res.status(400).json({
                message: "Invalid unit information."
            });

        }

        const result = await withTransaction(
            async (tx) => {

                const unit = await tx.execute({

                    sql: `
                        SELECT id
                        FROM units
                        WHERE id = ?
                    `,

                    args: [id]

                });

                if (unit.rows.length === 0) {
                    return "not_found";
                }

                if (
                    await unitExists(
                        tx,
                        name,
                        abbreviation,
                        id
                    )
                ) {
                    return "duplicate";
                }

                await tx.execute({

                    sql: `
                        UPDATE units
                        SET unit_name = ?,
                            abbreviation = ?
                        WHERE id = ?
                    `,

                    args: [
                        name,
                        abbreviation,
                        id
                    ]

                });

                return "success";

            }
        );

        if (result === "not_found") {

            return res.status(404).json({
                message: "Unit not found."
            });

        }

        if (result === "duplicate") {

            return res.status(409).json({
                message: "This unit already exists."
            });

        }

        res.json({
            message: "Unit updated successfully."
        });

    } catch (error) {

        console.error("Update unit error:", error);

        res.status(500).json({
            message: "Failed to update unit."
        });

    }

});

// ========================================
// DELETE: DELETE AN EXISTING UNIT
// ========================================

router.delete("/:id", async (req, res) => {

    try {

        const id = Number(req.params.id);

        if (
            !Number.isSafeInteger(id) ||
            id <= 0
        ) {

            return res.status(400).json({
                message: "Invalid unit ID."
            });

        }

        const result = await withTransaction(
            async (tx) => {

                const used = await tx.execute({

                    sql: `
                        SELECT id
                        FROM items
                        WHERE unit_id = ?
                        LIMIT 1
                    `,

                    args: [id]

                });

                if (used.rows.length > 0) {
                    return "in_use";
                }

                const deleted = await tx.execute({

                    sql: `
                        DELETE FROM units
                        WHERE id = ?
                    `,

                    args: [id]

                });

                return deleted.rowsAffected === 0
                    ? "not_found"
                    : "success";

            }
        );

        if (result === "in_use") {

            return res.status(409).json({

                message:
                    "Cannot delete a unit assigned to an inventory item."

            });

        }

        if (result === "not_found") {

            return res.status(404).json({
                message: "Unit not found."
            });

        }

        res.json({
            message: "Unit deleted successfully."
        });

    } catch (error) {

        console.error("Delete unit error:", error);

        res.status(500).json({
            message: "Failed to delete unit."
        });

    }

});

export default router;
