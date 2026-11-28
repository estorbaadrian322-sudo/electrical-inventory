import turso from "../database.turso";
import type { Transaction, InValue } from "@libsql/client";
import { randomUUID } from "node:crypto";

type Executor = Pick<Transaction, "execute">;
async function one(db: Executor, sql: string, ...args: InValue[]) {
    return (await db.execute({sql, args})).rows[0];
}
async function all(db: Executor, sql: string, ...args: InValue[]) {
    return (await db.execute({sql, args})).rows.map(row => ({...row}));
}
async function run(db: Executor, sql: string, ...args: InValue[]) {
    return db.execute({sql, args});
}
async function withTransaction<T>(mode: "read" | "write", fn: (tx: Transaction) => Promise<T>): Promise<T> {
    const tx = await turso.transaction(mode);
    try {
        const result = await fn(tx);
        await tx.commit();
        return result;
    } catch (error) {
        if (!tx.closed) {
            try { await tx.rollback(); } catch (e) { console.error("Asset rollback failed:", e); }
        }
        throw error;
    } finally { if (!tx.closed) tx.close(); }
}
async function barcodeTaken(tx: Executor, barcode: string): Promise<boolean> {
    return Boolean(await one(tx, `SELECT 1 WHERE EXISTS (SELECT 1 FROM items WHERE barcode = ?) OR EXISTS (SELECT 1 FROM tool_assets WHERE barcode = ?)`, barcode, barcode));
}
async function generateAssetBarcode(tx: Executor): Promise<string> {
    for (let i = 0; i < 10; i++) {
        const barcode = `EIA-${randomUUID().replace(/-/g, "").substring(0,16).toUpperCase()}`;
        if (!(await barcodeTaken(tx, barcode))) return barcode;
    }
    throw new AssetError("Unable to generate a unique barcode.", 500);
}

import {
    normalizeBarcode
} from "./barcode.service";

// ========================================
// TYPES
// ========================================

type AssetCondition =
    | "GOOD"
    | "FAIR"
    | "DAMAGED"
    | "UNDER_REPAIR";

interface RegisterAssetInput {
    item_id: number;
    asset_code: string;
    barcode?: string;
    serial_number?: string;
    location_id: number;
    condition?: AssetCondition;
    remarks?: string;
}

interface InventoryItem {
    id: number;
    item_name: string;
    item_code: string;
    tracking_type: string;
    is_active: number;
}

interface AssetLocation {
    id: number;
    location_name: string;
    branch_id: number | null;
    branch_is_active: number | null;
}

// ========================================
// CUSTOM ERROR
// ========================================

export class AssetError extends Error {

    constructor(
        message: string,
        public readonly statusCode: number = 400
    ) {
        super(message);
        this.name = "AssetError";
    }
}

// ========================================
// VALIDATION HELPERS
// ========================================

function validId(value: unknown): value is number {

    return (
        typeof value === "number" &&
        Number.isSafeInteger(value) &&
        value > 0
    );
}

function cleanText(value: unknown): string {

    return typeof value === "string"
        ? value.trim()
        : "";
}

// ========================================
// GET INVENTORY ITEM
// ========================================

async function getInventoryItem(tx: Executor, itemId: number): Promise<InventoryItem> {

    const item = await one(tx, `
        SELECT
            id,
            item_name,
            item_code,
            tracking_type,
            is_active
        FROM items
        WHERE id = ? AND is_archived = 0
    `, itemId);

    if (!item) {

        throw new AssetError(
            "Inventory item not found.",
            404
        );
    }

    if (Number(item.is_active) !== 1) {

        throw new AssetError(
            "This inventory item is inactive.",
            409
        );
    }

    if (item.tracking_type !== "INDIVIDUAL") {

        throw new AssetError(
            "Only individually tracked items can have physical assets."
        );
    }

    return {id: Number(item.id), item_name: String(item.item_name), item_code: String(item.item_code), tracking_type: String(item.tracking_type), is_active: Number(item.is_active)};
}

// ========================================
// VALIDATE LOCATION
// ========================================

async function getAssetLocation(tx: Executor, locationId: number): Promise<AssetLocation> {

    const location = await one(tx, `
        SELECT
            l.id,
            l.location_name,
            l.branch_id,
            b.is_active AS branch_is_active
        FROM locations l
        LEFT JOIN branches b
            ON b.id = l.branch_id
        WHERE l.id = ?
    `, locationId);

    if (!location) {

        throw new AssetError(
            "Location not found.",
            404
        );
    }

    if (location.branch_id === null) {

        throw new AssetError(
            "The location must belong to a branch."
        );
    }

    if (Number(location.branch_is_active) !== 1) {

        throw new AssetError(
            "The selected branch is inactive.",
            409
        );
    }

    return {id: Number(location.id), location_name: String(location.location_name), branch_id: location.branch_id == null ? null : Number(location.branch_id), branch_is_active: location.branch_is_active == null ? null : Number(location.branch_is_active)};
}

// ========================================
// CHECK ASSET CODE
// ========================================

async function assetCodeExists(tx: Executor, assetCode: string): Promise<boolean> {

    const result = await one(tx, `
        SELECT id
        FROM tool_assets
        WHERE UPPER(asset_code) = UPPER(?)
    `, assetCode);

    return Boolean(result);
}

// ========================================
// GET ALL ASSETS
// ========================================

export async function getAssets() {

    return await all(turso, `
        SELECT
            a.id,
            a.item_id,
            a.asset_code,
            a.barcode,
            a.serial_number,
            a.condition,
            a.status,
            a.location_id,
            a.assigned_team_id,
            a.created_at,
            a.updated_at,

            i.item_code,
            i.item_name,
            i.value_category,
            i.tracking_type,

            l.location_name,
            l.branch_id,

            b.branch_name,

            t.team_name

        FROM tool_assets a

        INNER JOIN items i
            ON i.id = a.item_id

        LEFT JOIN locations l
            ON l.id = a.location_id

        LEFT JOIN branches b
            ON b.id = l.branch_id

        LEFT JOIN teams t
            ON t.id = a.assigned_team_id

        ORDER BY
            i.item_name ASC,
            a.asset_code ASC
    `);
}

// ========================================
// GET SINGLE ASSET
// ========================================

export async function getAssetById(assetId: number, tx: Executor = turso) {

    if (!validId(assetId)) {

        throw new AssetError("Invalid asset ID.");
    }

    const asset = await one(tx, `
        SELECT
            a.*,

            i.item_code,
            i.item_name,
            i.description,
            i.value_category,
            i.tracking_type,

            l.location_name,
            l.branch_id,

            b.branch_name,

            t.team_name

        FROM tool_assets a

        INNER JOIN items i
            ON i.id = a.item_id

        LEFT JOIN locations l
            ON l.id = a.location_id

        LEFT JOIN branches b
            ON b.id = l.branch_id

        LEFT JOIN teams t
            ON t.id = a.assigned_team_id

        WHERE a.id = ?
    `, assetId);

    if (!asset) {

        throw new AssetError(
            "Physical tool asset not found.",
            404
        );
    }

    return {...asset};
}

// ========================================
// REGISTER PHYSICAL TOOL ASSET
// ========================================

export async function registerAsset(
    input: RegisterAssetInput,
    performedBy: string
) {

    if (!input || typeof input !== "object") {

        throw new AssetError(
            "Invalid asset registration data."
        );
    }

    const itemId = input.item_id;
    const locationId = input.location_id;

    const assetCode = cleanText(
        input.asset_code
    ).toUpperCase();

    const serialNumber = cleanText(
        input.serial_number
    );

    const remarks = cleanText(
        input.remarks
    );

    const condition = input.condition ?? "GOOD";

    const actor = cleanText(performedBy);

    // ====================================
    // VALIDATE REQUIRED FIELDS
    // ====================================

    if (!validId(itemId)) {

        throw new AssetError(
            "Please select a valid inventory item."
        );
    }

    if (!validId(locationId)) {

        throw new AssetError(
            "Please select a valid location."
        );
    }

    if (!assetCode || assetCode.length > 100) {

        throw new AssetError(
            "Asset code is required and must not exceed 100 characters."
        );
    }

    if (serialNumber.length > 200) {

        throw new AssetError(
            "Serial number is too long."
        );
    }

    if (remarks.length > 1000) {

        throw new AssetError(
            "Remarks must not exceed 1000 characters."
        );
    }

    if (!actor) {

        throw new AssetError(
            "An authorized operator is required.",
            401
        );
    }

    const allowedConditions = [
        "GOOD",
        "FAIR",
        "DAMAGED",
        "UNDER_REPAIR"
    ];

    if (!allowedConditions.includes(condition)) {

        throw new AssetError(
            "Invalid tool condition."
        );
    }

    // ====================================
    // DATABASE TRANSACTION
    // ====================================

    return withTransaction("write", async (tx) => {

        const item = await getInventoryItem(tx, itemId);

        const location = await getAssetLocation(tx, locationId);

        if (await assetCodeExists(tx, assetCode)) {

            throw new AssetError(
                "Asset code is already registered.",
                409
            );
        }

        // ================================
        // BARCODE VALIDATION
        // ================================

        let barcode: string;

        if (
            input.barcode === undefined ||
            input.barcode === ""
        ) {

            barcode = await generateAssetBarcode(tx);

        } else {

            barcode = normalizeBarcode(
                input.barcode
            );
        }

        if (await barcodeTaken(tx, barcode)) {

            throw new AssetError(
                "Barcode is already registered.",
                409
            );
        }

        // ================================
        // DETERMINE INITIAL STATUS
        // ================================

        const status =
            condition === "DAMAGED" ||
            condition === "UNDER_REPAIR"
                ? "MAINTENANCE"
                : "AVAILABLE";

        // ================================
        // INSERT PHYSICAL ASSET
        // ================================

        const result = await run(tx, `
            INSERT INTO tool_assets (
                item_id,
                asset_code,
                barcode,
                serial_number,
                location_id,
                assigned_team_id,
                condition,
                status
            )
            VALUES (?, ?, ?, ?, ?, NULL, ?, ?)
        `, item.id,
            assetCode,
            barcode,
            serialNumber || null,
            location.id,
            condition,
            status);

        const assetId = Number(result.lastInsertRowid);
        if (!validId(assetId)) throw new AssetError("Invalid generated asset ID.", 500);

        // ================================
        // RECORD STOCK-IN TRANSACTION
        // ================================

        await run(tx, `
            INSERT INTO stock_logs (
                item_id,
                asset_id,
                transaction_type,
                quantity,
                to_location_id,
                performed_by,
                reference_number,
                remarks
            )
            VALUES (?, ?, 'STOCK_IN', 1, ?, ?, ?, ?)
        `, item.id,
            assetId,
            location.id,
            actor,
            assetCode,
            remarks || "Initial physical asset registration.");

        return getAssetById(assetId, tx);
    });


}

// ========================================
// GET ASSET TRANSACTION HISTORY
// ========================================

export async function getAssetHistory(assetId: number) {

    return withTransaction("read", async (tx) => {
    await getAssetById(assetId, tx);

    return await all(tx, `
        SELECT
            s.id,
            s.transaction_type,
            s.quantity,
            s.performed_by,
            s.reference_number,
            s.remarks,
            s.created_at,

            t.team_name,

            fl.location_name AS from_location,

            tl.location_name AS to_location

        FROM stock_logs s

        LEFT JOIN teams t
            ON t.id = s.team_id

        LEFT JOIN locations fl
            ON fl.id = s.from_location_id

        LEFT JOIN locations tl
            ON tl.id = s.to_location_id

        WHERE s.asset_id = ?

        ORDER BY
            s.created_at DESC,
            s.id DESC
    `, assetId);
    });
}

// ========================================
// GET ASSET STATISTICS
// ========================================

export async function getAssetStatistics() {

    return await one(turso, `
        SELECT

            COUNT(*) AS total_assets,

            COUNT(
                CASE
                    WHEN status = 'AVAILABLE'
                    AND assigned_team_id IS NULL
                    AND condition IN ('GOOD', 'FAIR')
                    THEN 1
                END
            ) AS available_assets,

            COUNT(
                CASE
                    WHEN status = 'BORROWED'
                    THEN 1
                END
            ) AS borrowed_assets,

            COUNT(
                CASE
                    WHEN status = 'IN_USE'
                    THEN 1
                END
            ) AS assets_in_use,

            COUNT(
                CASE
                    WHEN status = 'MAINTENANCE'
                    THEN 1
                END
            ) AS maintenance_assets,

            COUNT(
                CASE
                    WHEN status = 'LOST'
                    THEN 1
                END
            ) AS lost_assets,

            COUNT(
                CASE
                    WHEN status = 'RETIRED'
                    THEN 1
                END
            ) AS retired_assets

        FROM tool_assets
    `);
}