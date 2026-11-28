
import { Router } from "express";
import type { Response } from "express";

import {
    BarcodeError,
    normalizeBarcode,
    barcodeExists,
    generateUniqueBarcode,
    lookupBarcode
} from "../services/barcode.service";

const router = Router();

// ========================================
// LOCAL DEVELOPMENT ACCESS
// ========================================

router.use((req, res, next) => {

    const previewEnabled =
        process.env.BARCODE_PREVIEW === "true";

    const isLocal =
        req.socket.remoteAddress === "127.0.0.1" ||
        req.socket.remoteAddress === "::1" ||
        req.socket.remoteAddress === "::ffff:127.0.0.1";

    if (!previewEnabled || !isLocal) {

        return res.status(403).json({
            message: "Barcode access requires authorization."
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

    if (error instanceof BarcodeError) {

        return res.status(error.statusCode).json({

            success: false,

            message: error.message

        });

    }

    console.error("Barcode API error:", error);

    return res.status(500).json({

        success: false,

        message: "An unexpected barcode error occurred."

    });

}

// ========================================
// GENERATE BARCODE
// POST /api/barcode/generate
// ========================================

router.post("/generate", async (req, res) => {

    try {

        const type = req.body?.type;

        if (type !== "ITEM" && type !== "ASSET") {

            throw new BarcodeError(
                "Barcode type must be ITEM or ASSET."
            );

        }

        const barcode = await generateUniqueBarcode(type);

        res.json({

            success: true,

            barcode,

            type,

            format: "CODE128",

            reserved: false,

            message: "Barcode generated successfully."

        });

    } catch (error) {

        return handleError(error, res);

    }

});

// ========================================
// CHECK BARCODE
// POST /api/barcode/check
// ========================================

router.post("/check", async (req, res) => {

    try {

        const barcode = normalizeBarcode(
            req.body?.barcode
        );

        const exists = await barcodeExists(barcode);

        res.json({

            success: true,

            barcode,

            exists,

            available: !exists,

            message: exists

                ? "Barcode is already registered."

                : "Barcode is available."

        });

    } catch (error) {

        return handleError(error, res);

    }

});

// ========================================
// SCAN BARCODE
// POST /api/barcode/scan
// ========================================

router.post("/scan", async (req, res) => {

    try {

        const result = await lookupBarcode(
            req.body?.barcode
        );

        res.json({

            success: true,

            ...result

        });

    } catch (error) {

        return handleError(error, res);

    }

});

// ========================================
// BARCODE API HEALTH CHECK
// GET /api/barcode/health
// ========================================

router.get("/health", (req, res) => {

    res.json({

        success: true,

        module: "Barcode Management",

        status: "Running",

        supported_inputs: [

            "MANUAL",

            "USB_SCANNER",

            "BLUETOOTH_SCANNER",

            "CAMERA"

        ],

        generated_format: "CODE128"

    });

});

export default router;
