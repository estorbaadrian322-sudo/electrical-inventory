import { Router, raw } from "express";
import sharp from "sharp";
import turso from "../database.turso";
import type { Transaction, InValue } from "@libsql/client";

async function withTransaction<T>(operation: (tx: Transaction) => Promise<T>, mode: "read" | "write" = "write"): Promise<T> {
    const tx = await turso.transaction(mode);
    try {
        const result = await operation(tx);
        await tx.commit();
        return result;
    } catch (error) {
        if (!tx.closed) {
            try { await tx.rollback(); } catch (rollbackError) { console.error("Rollback failed:", rollbackError); }
        }
        throw error;
    } finally {
        if (!tx.closed) tx.close();
    }
}

async function query(client: Transaction | typeof turso, sql: string, ...args: InValue[]) {
    return client.execute({ sql, args });
}

const router = Router();

// ========================================
// VALIDATION
// ========================================

function validId(id: number): boolean {
    return Number.isSafeInteger(id) && id > 0;
}

function clean(value: unknown): string {
    return typeof value === "string"
        ? value.trim()
        : "";
}

function validateItem(body: any) {

    const item = {
        item_code: clean(body.item_code).toUpperCase(),
        item_name: clean(body.item_name),
        description: clean(body.description),
        barcode: clean(body.barcode) || null,
        value_category: clean(body.value_category),
        tracking_type: clean(body.tracking_type),
        unit_id: Number(body.unit_id),
        unit_text: clean(body.unit_text).toLowerCase(),
        stock: body.stock,
        stock_location_id: body.stock_location_id,
        expected_stock: body.expected_stock,
        minimum_stock: Number(body.minimum_stock ?? 0)
    };

    if (!item.item_code || !item.item_name) {
        throw new Error(
            "Item code and item name are required."
        );
    }

    if (
        item.item_code.length > 100 ||
        item.item_name.length > 150 ||
        item.description.length > 1000 ||
        (item.barcode && item.barcode.length > 200)
    ) {
        throw new Error("Item information is too long.");
    }

    if (!["HIGH", "LOW"].includes(item.value_category)) {
        throw new Error("Invalid value category.");
    }

    if (
        item.tracking_type !== "QUANTITY"
    ) {
        throw new Error("All tools must use quantity-based tracking.");
    }

    if (item.unit_text.length > 30 || (!item.unit_text && !validId(item.unit_id))) {
        throw new Error("Please select a valid unit.");
    }

    if (
        !Number.isSafeInteger(item.minimum_stock) ||
        item.minimum_stock < 0
    ) {
        throw new Error(
            "Minimum stock must be a non-negative integer."
        );
    }

    return item;
}

type ItemInput = ReturnType<typeof validateItem>;

// ========================================
// DATABASE HELPERS
// ========================================

class InventoryInputError extends Error {}
async function resolveUnit(tx: Transaction, item: ItemInput, existingId?: number): Promise<number> {
    if (!item.unit_text) return item.unit_id;
    const found = (await query(tx, `SELECT id FROM units WHERE LOWER(TRIM(abbreviation)) = ? ORDER BY CASE WHEN id = ? THEN 0 ELSE 1 END, id LIMIT 1`, item.unit_text, existingId ?? 0)).rows[0];
    if (found) return Number(found.id);
    return Number((await query(tx, "INSERT INTO units(unit_name, abbreviation) VALUES (?, ?)", item.unit_text, item.unit_text)).lastInsertRowid);
}
async function saveStock(tx: Transaction, id: number, item: ItemInput): Promise<void> {
    if (item.stock === undefined) return;
    if (!Number.isSafeInteger(item.stock) || item.stock < 0) throw new InventoryInputError("Invalid stock.");
    if (item.stock_location_id == null && item.stock === 0) return;
    const loc = item.stock_location_id;
    if (!validId(loc) || !(await query(tx, "SELECT l.id FROM locations l JOIN branches b ON b.id=l.branch_id WHERE l.id=? AND b.is_active=1", loc)).rows[0]) throw new InventoryInputError("Select a location in an active branch.");
    const current = Number(((await query(tx, "SELECT quantity FROM quantities WHERE item_id=? AND location_id=?", id,loc)).rows[0])?.quantity ?? 0);
    if (current !== item.expected_stock) throw new InventoryInputError("Stock changed. Reopen the form and try again.");
    const assigned = Number(((await query(tx, "SELECT COALESCE(SUM(quantity),0) AS n FROM team_tool_quantities WHERE item_id=? AND location_id=?", id,loc)).rows[0])?.n ?? 0);
    if (item.stock < assigned) throw new InventoryInputError("Stock cannot be lower than team-held quantities.");
    if (current === item.stock) return;
    if (!(await query(tx, "SELECT id FROM items WHERE id=? AND is_active=1 AND is_archived=0", id)).rows[0]) throw new InventoryInputError("Cannot adjust inactive tool stock.");
    (await query(tx, "INSERT INTO quantities(item_id,location_id,quantity) VALUES (?,?,?) ON CONFLICT(item_id,location_id) DO UPDATE SET quantity=excluded.quantity,updated_at=CURRENT_TIMESTAMP", id,loc,item.stock));
    const increase = item.stock > current;
    (await query(tx, "INSERT INTO stock_logs(item_id,transaction_type,quantity,from_location_id,to_location_id,performed_by,remarks) VALUES (?,?,?,?,?,?,?)", id,increase?"ADJUSTMENT_IN":"ADJUSTMENT_OUT",Math.abs(item.stock-current),increase?null:loc,increase?loc:null,"LOCAL_PREVIEW","Tool form stock adjustment"));
}

async function unitExists(tx: Transaction, id: number): Promise<boolean> {

    return Boolean(
        (await query(tx, `
            SELECT id
            FROM units
            WHERE id = ?
        `, id)).rows[0]
    );
}

async function itemCodeExists(tx: Transaction, 
    code: string,
    excludeId = 0
): Promise<boolean> {

    return Boolean(
        (await query(tx, `
            SELECT id
            FROM items
            WHERE LOWER(item_code) = LOWER(?)
              AND id != ?
        `, code, excludeId)).rows[0]
    );
}

async function barcodeExists(tx: Transaction, 
    barcode: string,
    excludeId = 0
): Promise<boolean> {

    const existingItem = (await query(tx, `
        SELECT id
        FROM items
        WHERE barcode = ?
          AND id != ?
    `, barcode, excludeId)).rows[0];

    const existingAsset = (await query(tx, `
        SELECT id
        FROM tool_assets
        WHERE barcode = ?
    `, barcode)).rows[0];

    return Boolean(existingItem || existingAsset);
}

async function itemHasHistory(tx: Transaction, id: number): Promise<boolean> {

    return Boolean(
        (await query(tx, `
            SELECT 1
            WHERE EXISTS (
                SELECT 1 FROM quantities
                WHERE item_id = ?
            )
            OR EXISTS (
                SELECT 1 FROM tool_assets
                WHERE item_id = ?
            )
            OR EXISTS (
                SELECT 1 FROM stock_logs
                WHERE item_id = ?
            )
            OR EXISTS (
                SELECT 1 FROM team_tool_quantities
                WHERE item_id = ?
            )
        `, id, id, id, id)).rows[0]
    );
}

// ========================================
// INVENTORY QUERY
// ========================================

const inventoryQuery = `
    SELECT
        i.id,
        i.item_code,
        i.item_name,
        i.description,
        i.barcode,
        i.value_category,
        i.tracking_type,
        i.unit_id,
        i.minimum_stock,
        i.is_active,
        i.created_at,
        i.updated_at,
        CASE WHEN EXISTS (
            SELECT 1 FROM item_images im WHERE im.item_id = i.id
        ) THEN '/api/items/' || i.id || '/image' ELSE NULL END AS image_url,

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
        END AS total_quantity,

        (
            SELECT COUNT(*)
            FROM tool_assets a
            WHERE a.item_id = i.id
              AND a.status = 'AVAILABLE'
              AND a.assigned_team_id IS NULL
        ) AS available_assets,

        (
            SELECT COUNT(*)
            FROM tool_assets a
            WHERE a.item_id = i.id
              AND a.status IN (
                  'BORROWED', 'IN_USE'
              )
        ) AS borrowed_assets

    FROM items i

    INNER JOIN units u
        ON u.id = i.unit_id
`;

// ========================================
// GET ALL ITEMS
// GET /api/items
// ========================================

router.get("/", async (req, res) => {

    try {

        const items = (await query(turso, `
            ${inventoryQuery}
            WHERE i.is_archived = 0
            ORDER BY i.item_name ASC
        `)).rows;

        res.json(items);

    } catch (error) {

        console.error(error);

        res.status(500).json({
            message: "Failed to retrieve inventory."
        });
    }
});

// ========================================
// INVENTORY SUMMARY
// GET /api/items/summary
// ========================================

router.get("/summary", async (req, res) => {

    try {

        const summary = (await query(turso, `
            SELECT

                COUNT(*) AS total_items,

                COALESCE(SUM(
                    CASE
                        WHEN value_category = 'HIGH'
                        THEN 1 ELSE 0
                    END
                ), 0) AS high_value,

                COALESCE(SUM(
                    CASE
                        WHEN value_category = 'LOW'
                        THEN 1 ELSE 0
                    END
                ), 0) AS low_value,

                COALESCE(SUM(
                    CASE
                        WHEN tracking_type = 'INDIVIDUAL'
                        THEN 1 ELSE 0
                    END
                ), 0) AS individual_items,

                COALESCE(SUM(
                    CASE
                        WHEN tracking_type = 'QUANTITY'
                        THEN 1 ELSE 0
                    END
                ), 0) AS quantity_items

            FROM items
            WHERE is_active = 1 AND is_archived = 0
        `)).rows[0];

        res.json(summary);

    } catch (error) {

        console.error(error);

        res.status(500).json({
            message: "Failed to retrieve inventory summary."
        });
    }
});

// ========================================
// VIEW ITEM DETAILS
// GET /api/items/:id
// ========================================

router.get("/:id", async (req, res) => {

    const id = Number(req.params.id);

    if (!validId(id)) {
        return res.status(400).json({
            message: "Invalid item ID."
        });
    }

    try {

        const getDetails = () => withTransaction(async (tx) => {

            const item = (await query(tx, `
                ${inventoryQuery}
                WHERE i.id = ? AND i.is_archived = 0
            `, id)).rows[0];

            if (!item) {
                return null;
            }

            const assets = (await query(tx, `
                SELECT
                    a.id,
                    a.asset_code,
                    a.barcode,
                    a.serial_number,
                    a.condition,
                    a.status,
                    a.location_id,
                    a.assigned_team_id,
                    l.location_name,
                    b.branch_name,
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
            `, id)).rows;

            const quantities = (await query(tx, `
                SELECT
                    q.id,
                    q.location_id,
                    q.quantity,
                    q.updated_at,
                    l.location_name,
                    b.id AS branch_id,
                    b.branch_name

                FROM quantities q

                INNER JOIN locations l
                    ON l.id = q.location_id

                LEFT JOIN branches b
                    ON b.id = l.branch_id

                WHERE q.item_id = ?

                ORDER BY l.location_name ASC
            `, id)).rows;

            const teamQuantities = (await query(tx, `
                SELECT
                    tq.team_id,
                    tq.location_id,
                    tq.quantity,
                    t.team_name,
                    l.location_name,
                    b.branch_name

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
            `, id)).rows;

            return {
                item,
                assets,
                quantities,
                teamQuantities
            };
        }, "read");

        const details = await getDetails();

        if (!details) {
            return res.status(404).json({
                message: "Item not found."
            });
        }

        res.json(details);

    } catch (error) {

        console.error(error);

        res.status(500).json({
            message: "Failed to retrieve item details."
        });
    }
});

// ========================================
// ADD INVENTORY ITEM
// POST /api/items
// ========================================

router.post("/", async (req, res) => {

    let item: ItemInput;

    try {

        item = validateItem(req.body ?? {});

    } catch (error) {

        return res.status(400).json({
            message: error instanceof Error
                ? error.message
                : "Invalid item information."
        });
    }

    try {

        const createItem = () => withTransaction(async (tx) => {



            if (await itemCodeExists(tx, item.item_code)) {
                return { status: "DUPLICATE_CODE" } as const;
            }

            if (
                item.barcode &&
                await barcodeExists(tx, item.barcode)
            ) {
                return { status: "DUPLICATE_BARCODE" } as const;
            }

            item.unit_id = await resolveUnit(tx, item);
            if (!await unitExists(tx, item.unit_id)) throw new InventoryInputError("Invalid unit.");
            const result = (await query(tx, `
                INSERT INTO items (
                    item_code,
                    item_name,
                    description,
                    barcode,
                    value_category,
                    tracking_type,
                    unit_id,
                    minimum_stock
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `, item.item_code,
                item.item_name,
                item.description || null,
                item.barcode,
                item.value_category,
                item.tracking_type,
                item.unit_id,
                item.minimum_stock));

            await saveStock(tx, Number(result.lastInsertRowid), item);
            const createdItem = (await query(tx, `
                ${inventoryQuery}
                WHERE i.id = ? AND i.is_archived = 0
            `, Number(result.lastInsertRowid))).rows[0];

            return {
                status: "SUCCESS",
                item: createdItem
            } as const;
        });

        const result = await createItem();


        if (result.status === "DUPLICATE_CODE") {
            return res.status(409).json({
                message: "Item code already exists."
            });
        }

        if (result.status === "DUPLICATE_BARCODE") {
            return res.status(409).json({
                message: "Barcode already exists."
            });
        }

        res.status(201).json({
            message: "Inventory item added successfully.",
            item: result.item
        });

    } catch (error) {

        if (error instanceof InventoryInputError) return res.status(400).json({message:error.message});
        console.error(error);

        res.status(500).json({
            message: "Failed to add inventory item."
        });
    }
});

// ========================================
// EDIT INVENTORY ITEM
// PUT /api/items/:id
// ========================================

router.put("/:id", async (req, res) => {

    const id = Number(req.params.id);

    if (!validId(id)) {
        return res.status(400).json({
            message: "Invalid item ID."
        });
    }

    let item: ItemInput;

    try {

        item = validateItem(req.body ?? {});

    } catch (error) {

        return res.status(400).json({
            message: error instanceof Error
                ? error.message
                : "Invalid item information."
        });
    }

    try {

        const updateItem = () => withTransaction(async (tx) => {

            const existing = (await query(tx, `
                SELECT tracking_type, unit_id, minimum_stock
                FROM items
                WHERE id = ? AND is_archived = 0
            `, id)).rows[0];

            if (!existing) {
                return "NOT_FOUND";
            }



            if (await itemCodeExists(tx, item.item_code, id)) {
                return "DUPLICATE_CODE";
            }

            if (
                item.barcode &&
                await barcodeExists(tx, item.barcode, id)
            ) {
                return "DUPLICATE_BARCODE";
            }

            item.unit_id = await resolveUnit(tx, item, Number(existing.unit_id));
            if (!await unitExists(tx, item.unit_id)) throw new InventoryInputError("Invalid unit.");
            if (item.unit_text) item.minimum_stock = Number(existing.minimum_stock);
            const trackingChanged =
                existing.tracking_type !== item.tracking_type;

            const unitChanged =
                Number(existing.unit_id) !== item.unit_id;

            if (
                (trackingChanged || unitChanged) &&
                await itemHasHistory(tx, id)
            ) {
                throw new InventoryInputError("Unit or tracking cannot change after inventory history exists.");
            }

            (await query(tx, `
                UPDATE items
                SET
                    item_code = ?,
                    item_name = ?,
                    description = ?,
                    barcode = ?,
                    value_category = ?,
                    tracking_type = ?,
                    unit_id = ?,
                    minimum_stock = ?,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `, item.item_code,
                item.item_name,
                item.description || null,
                item.barcode,
                item.value_category,
                item.tracking_type,
                item.unit_id,
                item.minimum_stock,
                id));

            await saveStock(tx, id, item);
            return "SUCCESS";
        });

        const result = await updateItem();

        switch (result) {

            case "NOT_FOUND":
                return res.status(404).json({
                    message: "Item not found."
                });


            case "DUPLICATE_CODE":
                return res.status(409).json({
                    message: "Item code already exists."
                });

            case "DUPLICATE_BARCODE":
                return res.status(409).json({
                    message: "Barcode already exists."
                });

        }

        res.json({
            message: "Inventory item updated successfully."
        });

    } catch (error) {

        if (error instanceof InventoryInputError) return res.status(400).json({message:error.message});
        console.error(error);

        res.status(500).json({
            message: "Failed to update inventory item."
        });
    }
});

// ========================================
// ACTIVATE / DEACTIVATE ITEM
// PATCH /api/items/:id/status
// ========================================

router.patch("/:id/status", async (req, res) => {

    const id = Number(req.params.id);
    const isActive = req.body?.is_active;

    if (!validId(id)) {
        return res.status(400).json({
            message: "Invalid item ID."
        });
    }

    if (isActive !== 0 && isActive !== 1) {
        return res.status(400).json({
            message: "Invalid item status."
        });
    }

    try {

        const updateStatus = () => withTransaction(async (tx) => {

            const item = (await query(tx, `
                SELECT id
                FROM items
                WHERE id = ? AND is_archived = 0
            `, id)).rows[0];

            if (!item) {
                return "NOT_FOUND";
            }

            if (isActive === 0) {

                const hasStock = (await query(tx, `
                    SELECT 1

                    WHERE EXISTS (
                        SELECT 1
                        FROM quantities
                        WHERE item_id = ?
                          AND quantity > 0
                    )

                    OR EXISTS (
                        SELECT 1
                        FROM tool_assets
                        WHERE item_id = ?
                          AND status NOT IN (
                              'LOST', 'RETIRED'
                          )
                    )

                    OR EXISTS (
                        SELECT 1
                        FROM team_tool_quantities
                        WHERE item_id = ?
                          AND quantity > 0
                    )
                `, id, id, id)).rows[0];

                if (hasStock) {
                    return "HAS_STOCK";
                }
            }

            (await query(tx, `
                UPDATE items
                SET
                    is_active = ?,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `, isActive, id));

            return "SUCCESS";
        });

        const result = await updateStatus();

        if (result === "NOT_FOUND") {
            return res.status(404).json({
                message: "Item not found."
            });
        }

        if (result === "HAS_STOCK") {
            return res.status(409).json({
                message:
                    "Cannot deactivate an item with existing stock or active tools."
            });
        }

        res.json({
            message: isActive === 1
                ? "Item activated successfully."
                : "Item deactivated successfully."
        });

    } catch (error) {

        console.error(error);

        res.status(500).json({
            message: "Failed to update item status."
        });
    }
});

// Image endpoints: local preview only until production authorization is integrated.
const IMAGE_LIMIT = 5 * 1024 * 1024;
const imageTypes = ["image/jpeg", "image/png", "image/webp"];

router.get("/:id/image", async (req, res) => {
    const id = Number(req.params.id);
    if (!validId(id)) return res.status(400).json({ message: "Invalid item ID." });
    try {
        const image = (await query(turso, `SELECT im.image_data, im.mime_type FROM item_images im JOIN items i ON i.id = im.item_id WHERE im.item_id = ? AND i.is_archived = 0`, id)).rows[0];
        if (!image) return res.status(404).json({ message: "Picture not found." });
        res.set("X-Content-Type-Options", "nosniff");
        res.set("Cache-Control", "no-store");
        if (!(image.image_data instanceof ArrayBuffer) && !Buffer.isBuffer(image.image_data)) throw new Error("Invalid image data.");
        const bytes = Buffer.isBuffer(image.image_data) ? image.image_data : Buffer.from(image.image_data);
        res.type(String(image.mime_type)).send(bytes);
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: "Unable to retrieve picture." });
    }
});

router.put("/:id/image", raw({ type: imageTypes, limit: IMAGE_LIMIT, inflate: false }), async (req, res) => {
    const id = Number(req.params.id);
    if (!validId(id)) return res.status(400).json({ message: "Invalid item ID." });
    if (!Buffer.isBuffer(req.body) || !req.body.length || req.body.length > IMAGE_LIMIT) {
        return res.status(400).json({ message: "Send a JPG, PNG or WEBP picture up to 5 MB." });
    }
    let data: Buffer;
    try {
        const image = sharp(req.body, { limitInputPixels: 16000000, failOn: "error" });
        const metadata = await image.metadata();
        const formats: Record<string, string> = { jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
        if (!metadata.format || formats[metadata.format] !== req.get("content-type")?.split(";")[0].trim().toLowerCase()) {
            return res.status(415).json({ message: "Unsupported or mismatched picture format." });
        }
        data = await image.rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).webp({ quality: 85 }).toBuffer();
        if (data.length > IMAGE_LIMIT) return res.status(413).json({ message: "Picture is too large." });
    } catch {
        return res.status(400).json({ message: "Invalid or unreadable picture." });
    }
    try {
        const save = () => withTransaction(async (tx) => {
            if (!(await query(tx, "SELECT id FROM items WHERE id = ? AND is_archived = 0", id)).rows[0]) return false;
            (await query(tx, `INSERT INTO item_images (item_id, image_data, mime_type, file_size)
                VALUES (?, ?, 'image/webp', ?)
                ON CONFLICT(item_id) DO UPDATE SET image_data = excluded.image_data,
                mime_type = excluded.mime_type, file_size = excluded.file_size,
                updated_at = CURRENT_TIMESTAMP`, id, new Uint8Array(data).buffer, data.length));
            return true;
        });
        if (!await save()) return res.status(404).json({ message: "Item not found." });
        res.json({ message: "Picture saved successfully.", image_url: `/api/items/${id}/image` });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: "Unable to save picture." });
    }
});

router.delete("/:id/image", async (req, res) => {
    const id = Number(req.params.id);
    if (!validId(id)) return res.status(400).json({ message: "Invalid item ID." });
    try {
        const remove = () => withTransaction(async (tx) => {
            if (!(await query(tx, "SELECT id FROM items WHERE id = ? AND is_archived = 0", id)).rows[0]) return false;
            (await query(tx, "DELETE FROM item_images WHERE item_id = ?", id));
            return true;
        });
        if (!await remove()) return res.status(404).json({ message: "Item not found." });
        res.json({ message: "Picture removed successfully.", image_url: null });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: "Unable to remove picture." });
    }
});

export default router;