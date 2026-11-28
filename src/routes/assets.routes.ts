
import { Router } from "express";
import type { Response } from "express";

import {
    AssetError,
    getAssets,
    getAssetById,
    registerAsset,
    getAssetHistory,
    getAssetStatistics
} from "../services/assets.service";

import {
    BarcodeError
} from "../services/barcode.service";

const router = Router();

// ========================================
// DEVELOPMENT ACCESS CONTROL
// ========================================

router.use((req, res, next) => {

    const previewEnabled =
        process.env.ASSET_PREVIEW === "true";

    const address = req.socket.remoteAddress;

    const isLocal =
        address === "127.0.0.1" ||
        address === "::1" ||
        address === "::ffff:127.0.0.1";

    if (!previewEnabled || !isLocal) {

        return res.status(403).json({
            success: false,
            message: "Asset management requires authorization."
        });

    }

    res.setHeader("Cache-Control", "no-store");

    next();

});

// ========================================
// ERROR HANDLER
// ========================================

function handleError(
    error: unknown,
    res: Response
) {

    if (
        error instanceof AssetError ||
        error instanceof BarcodeError
    ) {

        return res.status(error.statusCode).json({

            success: false,

            message: error.message

        });

    }

    console.error("Asset API error:", error);

    return res.status(500).json({

        success: false,

        message: "An unexpected asset management error occurred."

    });

}

// ========================================
// VALIDATE ASSET ID
// ========================================

function parseAssetId(value: string): number {

    if (!/^[1-9]\d*$/.test(value)) {

        throw new AssetError("Invalid asset ID.");

    }

    const id = Number(value);

    if (!Number.isSafeInteger(id)) {

        throw new AssetError("Invalid asset ID.");

    }

    return id;

}

// ========================================
// API HEALTH CHECK
// ========================================

router.get("/health", (req, res) => {

    res.json({

        success: true,

        module: "Asset Management",

        status: "Running"

    });

});

// ========================================
// GET ASSET STATISTICS
// ========================================

router.get("/statistics", async (req, res) => {

    try {

        const statistics =
            await getAssetStatistics();

        return res.json({

            success: true,

            statistics

        });

    } catch (error) {

        return handleError(error, res);

    }

});

// ========================================
// GET ALL PHYSICAL ASSETS
// ========================================

router.get("/", async (req, res) => {

    try {

        const assets = await getAssets();

        return res.json({

            success: true,

            total: assets.length,

            assets

        });

    } catch (error) {

        return handleError(error, res);

    }

});

// ========================================
// GET SINGLE PHYSICAL ASSET
// ========================================

router.get("/:id", async (req, res) => {

    try {

        const assetId =
            parseAssetId(req.params.id);

        const asset =
            await getAssetById(assetId);

        return res.json({

            success: true,

            asset

        });

    } catch (error) {

        return handleError(error, res);

    }

});

// ========================================
// REGISTER NEW PHYSICAL ASSET
// ========================================

router.post("/", async (req, res) => {

    try {

        const body = req.body;

        if (
            !body ||
            typeof body !== "object" ||
            Array.isArray(body)
        ) {

            throw new AssetError(
                "Invalid asset registration data."
            );

        }

        const optionalTextFields = [

            "barcode",

            "serial_number",

            "remarks"

        ];

        for (const field of optionalTextFields) {

            if (
                body[field] !== undefined &&
                typeof body[field] !== "string"
            ) {

                throw new AssetError(
                    `Invalid ${field} value.`
                );

            }

        }

        // Temporary development operator.
        // Replace with authenticated user ID
        // during existing website integration.

        const performedBy =
            "LOCAL_PREVIEW_ADMIN";

        const asset = await registerAsset(

            {

                item_id: body.item_id,

                asset_code: body.asset_code,

                barcode: body.barcode,

                serial_number: body.serial_number,

                location_id: body.location_id,

                condition: body.condition,

                remarks: body.remarks

            },

            performedBy

        );

        return res.status(201).json({

            success: true,

            message:
                "Physical tool asset registered successfully.",

            asset

        });

    } catch (error) {

        return handleError(error, res);

    }

});

// ========================================
// GET ASSET TRANSACTION HISTORY
// ========================================

router.get("/:id/history", async (req, res) => {

    try {

        const assetId =
            parseAssetId(req.params.id);

        const history =
            await getAssetHistory(assetId);

        return res.json({

            success: true,

            total: history.length,

            history

        });

    } catch (error) {

        return handleError(error, res);

    }

});

export default router;
