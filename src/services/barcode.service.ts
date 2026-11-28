import { randomUUID } from "node:crypto";
import turso from "../database.turso";
import type { Transaction } from "@libsql/client";

// ========================================
// BARCODE ERROR
// ========================================

export class BarcodeError extends Error {

    constructor(
        message: string,
        public readonly statusCode: number = 400
    ) {
        super(message);
        this.name = "BarcodeError";
    }
}

// ========================================
// BARCODE VALIDATION
// ========================================

export function normalizeBarcode(
    value: unknown
): string {

    if (typeof value !== "string") {

        throw new BarcodeError(
            "Barcode must be a string."
        );
    }

    const barcode = value.trim();

    if (!barcode) {

        throw new BarcodeError(
            "Barcode is required."
        );
    }

    if (barcode.length > 200) {

        throw new BarcodeError(
            "Barcode cannot exceed 200 characters."
        );
    }

    // Reject control characters.

    if (/[\x00-\x1F\x7F]/.test(barcode)) {

        throw new BarcodeError(
            "Barcode contains invalid characters."
        );
    }

    return barcode;
}

// ========================================
// CHECK EXISTING BARCODE
// ========================================

export async function barcodeExists(
    value: unknown
): Promise<boolean> {

    const barcode = normalizeBarcode(value);

    const result = await turso.execute({ sql: `
        SELECT 1 AS barcode_exists

        WHERE EXISTS (
            SELECT 1
            FROM items
            WHERE barcode = ?
        )

        OR EXISTS (
            SELECT 1
            FROM tool_assets
            WHERE barcode = ?
        )
    `, args: [barcode, barcode] });

    return result.rows.length > 0;
}

// ========================================
// GENERATE UNIQUE BARCODE
// ========================================

export async function generateUniqueBarcode(
    type: "ITEM" | "ASSET"
): Promise<string> {

    if (type !== "ITEM" && type !== "ASSET") {

        throw new BarcodeError(
            "Invalid barcode type."
        );
    }

    const prefix =
        type === "ASSET" ? "EIA" : "EII";

    for (let attempt = 0; attempt < 10; attempt++) {

        const identifier = randomUUID()
            .replace(/-/g, "")
            .substring(0, 16)
            .toUpperCase();

        const barcode =
            `${prefix}-${identifier}`;

        if (!(await barcodeExists(barcode))) {
            return barcode;
        }
    }

    throw new BarcodeError(
        "Unable to generate a unique barcode.",
        500
    );
}

// ========================================
// INDIVIDUAL ASSET LOOKUP
// ========================================

async function findAsset(tx: Transaction, barcode: string) {

    const result = await tx.execute({ sql: `
        SELECT

            a.id AS asset_id,
            a.item_id,
            a.asset_code,
            a.barcode,
            a.serial_number,
            a.condition,
            a.status,

            a.location_id,
            a.assigned_team_id,

            i.item_code,
            i.item_name,
            i.description,
            i.value_category,
            i.tracking_type,
            i.is_active,

            u.unit_name,
            u.abbreviation AS unit,

            l.location_name,
            l.branch_id,

            b.branch_code,
            b.branch_name,
            b.is_active AS branch_is_active,

            t.team_name,
            t.branch_id AS team_branch_id

        FROM tool_assets a

        INNER JOIN items i
            ON i.id = a.item_id

        INNER JOIN units u
            ON u.id = i.unit_id

        LEFT JOIN locations l
            ON l.id = a.location_id

        LEFT JOIN branches b
            ON b.id = l.branch_id

        LEFT JOIN teams t
            ON t.id = a.assigned_team_id

        WHERE a.barcode = ?

    `, args: [barcode] });
    const row = result.rows[0];
    if (!row) return undefined;
    return {
        ...row,
        item_id: Number(row.item_id),
        is_active: Number(row.is_active),
        asset_id: Number(row.asset_id),
        branch_is_active: row.branch_is_active === null ? null : Number(row.branch_is_active),
        branch_id: row.branch_id === null ? null : Number(row.branch_id),
        location_id: row.location_id === null ? null : Number(row.location_id),
        assigned_team_id: row.assigned_team_id === null ? null : Number(row.assigned_team_id),
        tracking_type: String(row.tracking_type),
        item_name: String(row.item_name),
        status: String(row.status),
        condition: String(row.condition),
    };
}

// ========================================
// INVENTORY ITEM LOOKUP
// ========================================

async function findItem(tx: Transaction, barcode: string) {

    const result = await tx.execute({ sql: `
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

    `, args: [barcode] });
    const row = result.rows[0];
    if (!row) return undefined;
    return {
        ...row,
        item_id: Number(row.item_id),
        is_active: Number(row.is_active),
        minimum_stock: Number(row.minimum_stock),
        tracking_type: String(row.tracking_type),
        item_name: String(row.item_name),
    };
}

// ========================================
// QUANTITY STOCK BY LOCATION
// ========================================

async function getQuantityStock(tx: Transaction, itemId: number) {

    const result = await tx.execute({ sql: `
        SELECT

            q.location_id,
            l.location_name,

            b.id AS branch_id,
            b.branch_name,
            b.is_active AS branch_is_active,

            q.quantity AS total_quantity,

            COALESCE((
                SELECT SUM(tq.quantity)

                FROM team_tool_quantities tq

                WHERE tq.item_id = q.item_id

                  AND tq.location_id = q.location_id

            ), 0) AS assigned_quantity

        FROM quantities q

        INNER JOIN locations l
            ON l.id = q.location_id

        LEFT JOIN branches b
            ON b.id = l.branch_id

        WHERE q.item_id = ?

        ORDER BY l.location_name ASC

    `, args: [itemId] });
    return result.rows.map(row => ({
        ...row,
        total_quantity: Number(row.total_quantity),
        assigned_quantity: Number(row.assigned_quantity),
        branch_is_active: row.branch_is_active === null ? null : Number(row.branch_is_active)
    }));
}

// ========================================
// TEAM QUANTITY ASSIGNMENTS
// ========================================

async function getTeamQuantities(tx: Transaction, itemId: number) {

    const result = await tx.execute({ sql: `
        SELECT

            tq.team_id,
            t.team_name,

            tq.location_id,
            l.location_name,

            b.id AS branch_id,
            b.branch_name,

            tq.quantity

        FROM team_tool_quantities tq

        INNER JOIN teams t
            ON t.id = tq.team_id

        INNER JOIN locations l
            ON l.id = tq.location_id

        LEFT JOIN branches b
            ON b.id = l.branch_id

        WHERE tq.item_id = ?

          AND tq.quantity > 0

        ORDER BY t.team_name ASC

    `, args: [itemId] });
    return result.rows.map(row => ({ ...row }));
}

// ========================================
// INDIVIDUAL ASSETS UNDER AN ITEM
// ========================================

async function getItemAssets(tx: Transaction, itemId: number) {

    const result = await tx.execute({ sql: `
        SELECT

            a.id AS asset_id,
            a.asset_code,
            a.barcode,
            a.serial_number,
            a.condition,
            a.status,

            a.location_id,
            l.location_name,

            b.id AS branch_id,
            b.branch_name,

            a.assigned_team_id,
            t.team_name

        FROM tool_assets a

        LEFT JOIN locations l
            ON l.id = a.location_id

        LEFT JOIN branches b
            ON b.id = l.branch_id

        LEFT JOIN teams t
            ON t.id = a.assigned_team_id

        WHERE a.item_id = ?

        ORDER BY a.asset_code ASC

    `, args: [itemId] });
    return result.rows.map(row => ({ ...row }));
}

// ========================================
// CHECK INDIVIDUAL ASSET AVAILABILITY
// ========================================

function getAssetAvailability(
    asset: NonNullable<Awaited<ReturnType<typeof findAsset>>>
) {

    if (asset.is_active !== 1) {

        return {
            available: false,
            reason: "Inventory item is inactive."
        };
    }

    if (asset.tracking_type !== "INDIVIDUAL") {

        return {
            available: false,
            reason: "Invalid asset tracking type."
        };
    }

    if (
        asset.location_id === null ||
        asset.branch_id === null
    ) {

        return {
            available: false,
            reason: "Tool location or branch is not assigned."
        };
    }

    if (asset.branch_is_active !== 1) {

        return {
            available: false,
            reason: "Tool branch is inactive."
        };
    }

    if (asset.status !== "AVAILABLE") {

        return {
            available: false,
            reason: `Tool status is ${asset.status}.`
        };
    }

    if (asset.assigned_team_id !== null) {

        return {
            available: false,
            reason: "Tool is already assigned to a team."
        };
    }

    if (!["GOOD", "FAIR"].includes(asset.condition)) {

        return {
            available: false,
            reason: "Tool requires maintenance or repair."
        };
    }

    return {
        available: true,
        reason: "Tool is available."
    };
}

// ========================================
// MAIN BARCODE LOOKUP SERVICE
// ========================================

export async function lookupBarcode(value: unknown) {

    const barcode = normalizeBarcode(value);

    const tx = await turso.transaction("read");
    try {
        const lookup = async () => {

        const asset = await findAsset(tx, barcode);
        const item = await findItem(tx, barcode);

        // Archived barcodes remain reserved but cannot be used.
        const archivedItem = await tx.execute({ sql: `
            SELECT i.id FROM items i
            WHERE i.is_archived = 1
              AND (i.barcode = ? OR EXISTS (
                  SELECT 1 FROM tool_assets a
                  WHERE a.item_id = i.id AND a.barcode = ?
              ))
            LIMIT 1
        `, args: [barcode, barcode] });

        if (archivedItem.rows.length > 0) {
            throw new BarcodeError(
                "This tool is archived. Restore it before using it.", 409
            );
        }


        // Protect against conflicting legacy records.

        if (asset && item) {

            throw new BarcodeError(
                "Barcode conflict detected. Contact the administrator.",
                409
            );
        }

        // ====================================
        // INDIVIDUAL PHYSICAL ASSET
        // ====================================

        if (asset) {

            const availability =
                getAssetAvailability(asset);

            return {

                found: true,

                barcode,

                type: "ASSET" as const,

                tracking_type: "INDIVIDUAL",

                data: asset,

                availability
            };
        }

        // ====================================
        // BARCODE NOT FOUND
        // ====================================

        if (!item) {

            throw new BarcodeError(
                "No registered tool or item matches this barcode.",
                404
            );
        }

        // ====================================
        // INDIVIDUAL ITEM CATALOG BARCODE
        // ====================================

        if (item.tracking_type === "INDIVIDUAL") {

            return {

                found: true,

                barcode,

                type: "ITEM" as const,

                tracking_type: "INDIVIDUAL",

                data: item,

                assets: await getItemAssets(tx, item.item_id),

                availability: {

                    available: false,

                    reason:
                        "Scan the unique physical asset barcode."
                }
            };
        }

        // ====================================
        // QUANTITY-BASED INVENTORY
        // ====================================

        if (item.tracking_type !== "QUANTITY") {

            throw new BarcodeError(
                "Invalid inventory tracking type.",
                409
            );
        }

        const stock = (await getQuantityStock(tx, item.item_id))
            .map(location => {

                const inconsistent =
                    location.assigned_quantity >
                    location.total_quantity;

                const availableQuantity =
                    item.is_active === 1 &&
                    location.branch_is_active === 1 &&
                    !inconsistent

                        ? location.total_quantity -
                          location.assigned_quantity

                        : 0;

                return {

                    ...location,

                    available_quantity:
                        availableQuantity,

                    stock_inconsistent:
                        inconsistent
                };
            });

        const totalQuantity = stock.reduce(
            (total, location) =>
                total + location.total_quantity,
            0
        );

        const availableQuantity = stock.reduce(
            (total, location) =>
                total + location.available_quantity,
            0
        );

        return {

            found: true,

            barcode,

            type: "ITEM" as const,

            tracking_type: "QUANTITY",

            data: item,

            stock,

            team_quantities:
                await getTeamQuantities(tx, item.item_id),

            total_quantity:
                totalQuantity,

            available_quantity:
                availableQuantity,

            availability: {

                available:
                    availableQuantity > 0,

                reason:

                    item.is_active !== 1

                        ? "Inventory item is inactive."

                        : availableQuantity > 0

                            ? "Stock is available."

                            : "No available stock."
            }
        };
        };
        const result = await lookup();
        await tx.commit();
        return result;
    } catch (error) {
        if (!tx.closed) {
            try { await tx.rollback(); } catch (rollbackError) {
                console.error("Barcode rollback failed:", rollbackError);
            }
        }
        throw error;
    } finally {
        if (!tx.closed) tx.close();
    }
}