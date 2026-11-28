
import { Router } from "express";
import type { Response } from "express";
import type { Transaction } from "@libsql/client";
import turso from "../database.turso";

const router = Router();

// ========================================
// VALIDATION
// ========================================

function validId(id: number): boolean {
    return Number.isSafeInteger(id) && id > 0;
}

class ArchiveError extends Error {

    constructor(
        message: string,
        public readonly statusCode: number = 400
    ) {
        super(message);
        this.name = "ArchiveError";
    }

}

// Local development only.
// Replace with authenticated administrator ID
// when integrating with the existing website.

const ACTOR = "LOCAL_PREVIEW";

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

            try {

                await tx.rollback();

            } catch (rollbackError) {

                console.error(
                    "Archive rollback failed:",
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
// CHECK TEAM-HELD TOOLS
// ========================================

async function hasAssignedTools(
    tx: Transaction,
    id: number
): Promise<boolean> {

    const result = await tx.execute({

        sql: `
            SELECT 1
            WHERE EXISTS (
                SELECT 1
                FROM team_tool_quantities
                WHERE item_id = ?
                  AND quantity > 0
            )
            OR EXISTS (
                SELECT 1
                FROM tool_assets
                WHERE item_id = ?
                  AND (
                      assigned_team_id IS NOT NULL
                      OR status IN ('BORROWED', 'IN_USE')
                  )
            )
        `,

        args: [id, id]

    });

    return result.rows.length > 0;

}

// ========================================
// GET TOOL RECORD
// ========================================

async function getTool(
    tx: Transaction,
    id: number
) {

    const result = await tx.execute({

        sql: `
            SELECT
                id,
                item_name,
                is_archived
            FROM items
            WHERE id = ?
        `,

        args: [id]

    });

    const row = result.rows[0];

    if (!row) {
        return null;
    }

    return {

        id: Number(row.id),

        item_name: String(row.item_name),

        is_archived: Number(row.is_archived)

    };

}

// ========================================
// ERROR HANDLER
// ========================================

function handleError(
    error: unknown,
    res: Response
): void {

    if (error instanceof ArchiveError) {

        res.status(error.statusCode).json({
            message: error.message
        });

        return;

    }

    console.error("Archive operation error:", error);

    res.status(500).json({
        message: "Unable to complete the archive operation."
    });

}

// ========================================
// GET ARCHIVED TOOLS
// GET /api/archive
// ========================================

router.get("/", async (req, res) => {

    try {

        const result = await turso.execute(`
            SELECT
                i.id,
                i.item_code,
                i.item_name,
                i.description,
                i.barcode,
                i.value_category,
                i.tracking_type,
                i.is_archived,
                i.archived_at,
                i.archived_by,

                u.unit_name,
                u.abbreviation AS unit,

                CASE
                    WHEN i.tracking_type = 'INDIVIDUAL'
                    THEN (
                        SELECT COUNT(*)
                        FROM tool_assets a
                        WHERE a.item_id = i.id
                          AND a.status NOT IN (
                              'LOST', 'RETIRED'
                          )
                    )
                    ELSE (
                        SELECT COALESCE(SUM(q.quantity), 0)
                        FROM quantities q
                        WHERE q.item_id = i.id
                    )
                END AS total_quantity

            FROM items i

            INNER JOIN units u
                ON u.id = i.unit_id

            WHERE i.is_archived = 1

            ORDER BY i.archived_at DESC, i.id DESC
        `);

        const items = result.rows.map(row => ({

            id: Number(row.id),

            item_code: row.item_code,

            item_name: row.item_name,

            description: row.description,

            barcode: row.barcode,

            value_category: row.value_category,

            tracking_type: row.tracking_type,

            is_archived: Number(row.is_archived),

            archived_at: row.archived_at,

            archived_by: row.archived_by,

            unit_name: row.unit_name,

            unit: row.unit,

            total_quantity: Number(
                row.total_quantity
            )

        }));

        res.setHeader(
            "Cache-Control",
            "no-store"
        );

        res.json(items);

    } catch (error) {

        handleError(error, res);

    }

});

// ========================================
// ARCHIVE TOOL
// POST /api/archive/:id
// ========================================

router.post("/:id", async (req, res) => {

    const id = Number(req.params.id);

    if (!validId(id)) {

        return res.status(400).json({
            message: "Invalid tool ID."
        });

    }

    try {

        const itemName = await withTransaction(
            async (tx) => {

                const item = await getTool(tx, id);

                // Tool must exist.

                if (!item) {

                    throw new ArchiveError(
                        "Tool not found.",
                        404
                    );

                }

                // Prevent duplicate archiving.

                if (item.is_archived === 1) {

                    throw new ArchiveError(
                        "This tool is already archived.",
                        409
                    );

                }

                // Prevent archiving borrowed tools.

                if (await hasAssignedTools(tx, id)) {

                    throw new ArchiveError(
                        "Cannot delete this tool because it is currently assigned to or borrowed by a team. Return all assigned tools first.",
                        409
                    );

                }

                // Archive without deleting stock or history.

                await tx.execute({

                    sql: `
                        UPDATE items

                        SET
                            is_archived = 1,
                            is_active = 0,
                            archived_at = CURRENT_TIMESTAMP,
                            archived_by = ?,
                            updated_at = CURRENT_TIMESTAMP

                        WHERE id = ?
                    `,

                    args: [
                        ACTOR,
                        id
                    ]

                });

                // Record archive activity.

                await tx.execute({

                    sql: `
                        INSERT INTO item_archive_logs (
                            item_id,
                            action,
                            performed_by,
                            remarks
                        )

                        VALUES (?, 'ARCHIVED', ?, ?)
                    `,

                    args: [
                        id,
                        ACTOR,
                        "Tool moved to archive."
                    ]

                });

                return item.item_name;

            }
        );

        res.json({

            success: true,

            message:
                `${itemName} moved to archive successfully.`

        });

    } catch (error) {

        handleError(error, res);

    }

});

// ========================================
// RESTORE ARCHIVED TOOL
// PATCH /api/archive/:id/restore
// ========================================

router.patch("/:id/restore", async (req, res) => {

    const id = Number(req.params.id);

    if (!validId(id)) {

        return res.status(400).json({
            message: "Invalid tool ID."
        });

    }

    try {

        const itemName = await withTransaction(
            async (tx) => {

                const item = await getTool(tx, id);

                // Tool must exist.

                if (!item) {

                    throw new ArchiveError(
                        "Tool not found.",
                        404
                    );

                }

                // Prevent duplicate restoration.

                if (item.is_archived !== 1) {

                    throw new ArchiveError(
                        "This tool is not archived.",
                        409
                    );

                }

                // Check unexpected team assignments.

                if (await hasAssignedTools(tx, id)) {

                    throw new ArchiveError(
                        "Unexpected team assignments detected. Review the tool records before restoring.",
                        409
                    );

                }

                // Validate stock locations.

                const invalidLocation = await tx.execute({

                    sql: `
                        SELECT 1

                        FROM quantities q

                        LEFT JOIN locations l
                            ON l.id = q.location_id

                        LEFT JOIN branches b
                            ON b.id = l.branch_id

                        WHERE q.item_id = ?
                          AND q.quantity > 0
                          AND (
                              l.id IS NULL
                              OR b.id IS NULL
                              OR b.is_active != 1
                          )

                        LIMIT 1
                    `,

                    args: [id]

                });

                if (invalidLocation.rows.length > 0) {

                    throw new ArchiveError(
                        "Cannot restore this tool because its stock location belongs to an inactive or unassigned branch.",
                        409
                    );

                }

                // Restore the original tool record.

                await tx.execute({

                    sql: `
                        UPDATE items

                        SET
                            is_archived = 0,
                            is_active = 1,
                            archived_at = NULL,
                            archived_by = NULL,
                            updated_at = CURRENT_TIMESTAMP

                        WHERE id = ?
                    `,

                    args: [id]

                });

                // Record restoration activity.

                await tx.execute({

                    sql: `
                        INSERT INTO item_archive_logs (
                            item_id,
                            action,
                            performed_by,
                            remarks
                        )

                        VALUES (?, 'RESTORED', ?, ?)
                    `,

                    args: [
                        id,
                        ACTOR,
                        "Tool restored to inventory."
                    ]

                });

                return item.item_name;

            }
        );

        res.json({

            success: true,

            message:
                `${itemName} restored successfully.`

        });

    } catch (error) {

        handleError(error, res);

    }

});

export default router;
