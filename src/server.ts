
import "dotenv/config";
import express from "express";
import path from "node:path";

import turso from "./database.turso";

// ========================================
// ROUTE IMPORTS
// ========================================

import unitsRoutes from "./routes/units.routes";
import locationsRoutes from "./routes/locations.routes";
import branchesRoutes from "./routes/branches.routes";
import teamsRoutes from "./routes/teams.routes";
import itemsRoutes from "./routes/items.routes";
import teamLeaderRoutes from "./routes/team-leader.routes";
import barcodeRoutes from "./routes/barcode.routes";
import assetsRoutes from "./routes/assets.routes";
import archiveRoutes from "./routes/archive.routes";

// ========================================
// SERVER CONFIGURATION
// ========================================

const app = express();

const PORT = Number(process.env.PORT || 3000);
const HOST = "127.0.0.1";

const isVercel = process.env.VERCEL === "1";

// ========================================
// MIDDLEWARE
// ========================================

app.disable("x-powered-by");

app.use(express.json({
    limit: "100kb"
}));

// ========================================
// TEMPORARY DEPLOYMENT PROTECTION
// ========================================

// Block inventory APIs on Vercel until
// production authentication is implemented.

app.use("/api", (req, res, next) => {

    if (isVercel && req.path !== "/health") {

        return res.status(403).json({
            success: false,
            message: "Production authentication is required."
        });

    }

    next();

});

app.use(express.static(
    path.resolve("public")
));

// ========================================
// REGISTER API ROUTES
// ========================================

const routes = [
    {
        name: "Units",
        path: "/api/units",
        router: unitsRoutes
    },
    {
        name: "Locations",
        path: "/api/locations",
        router: locationsRoutes
    },
    {
        name: "Branches",
        path: "/api/branches",
        router: branchesRoutes
    },
    {
        name: "Teams",
        path: "/api/teams",
        router: teamsRoutes
    },
    {
        name: "Items",
        path: "/api/items",
        router: itemsRoutes
    },
    {
        name: "Team Leader",
        path: "/api/team-leader",
        router: teamLeaderRoutes
    },
    {
        name: "Barcode",
        path: "/api/barcode",
        router: barcodeRoutes
    },
    {
        name: "Assets",
        path: "/api/assets",
        router: assetsRoutes
    },
    {
        name: "Archive",
        path: "/api/archive",
        router: archiveRoutes
    }
];

for (const route of routes) {

    if (typeof route.router !== "function") {

        throw new Error(
            `Invalid ${route.name} router export.`
        );

    }

    app.use(route.path, route.router);

    console.log(
        `${route.name} API registered: ${route.path}`
    );

}

// ========================================
// HOME ROUTE
// ========================================

app.get("/", (req, res) => {

    res.send(
        "Electrical Inventory System is running!"
    );

});

// ========================================
// TURSO DATABASE HEALTH CHECK
// ========================================

app.get("/api/health", async (req, res) => {

    res.setHeader("Cache-Control", "no-store");

    try {

        const result = await turso.execute(
            "SELECT 1 AS connected"
        );

        const connected =
            Number(result.rows[0]?.connected) === 1;

        return res.status(connected ? 200 : 503).json({

            server: "Running",

            database: connected
                ? "Connected"
                : "Disconnected",

            databaseType: "Turso",

            cloudDatabase: {
                status: connected
                    ? "Connected"
                    : "Disconnected",
                type: "Turso"
            },

            environment: isVercel
                ? "Vercel"
                : "Local Development"

        });

    } catch (error) {

        console.error(
            "Turso connection failed:",
            error
        );

        return res.status(503).json({

            server: "Running",

            database: "Disconnected",

            databaseType: "Turso"

        });

    }

});

// ========================================
// API NOT FOUND
// ========================================

app.use("/api", (req, res) => {

    res.status(404).json({
        message: "API endpoint not found."
    });

});

// ========================================
// LOCAL DEVELOPMENT SERVER
// ========================================

if (!isVercel) {

    const server = app.listen(PORT, HOST);

    server.on("listening", () => {

        console.log("----------------------------------------");

        console.log(
            "Electrical Inventory Management System"
        );

        console.log(
            `Server running at http://localhost:${PORT}`
        );

        console.log(
            `Administrator: http://localhost:${PORT}/admin.html`
        );

        console.log(
            `Team Leader: http://localhost:${PORT}/team-leader.html`
        );

        console.log("Database: Turso Cloud");

        console.log("Local SQLite: Disabled");

        console.log("----------------------------------------");

    });

    server.on("error", (error) => {

        console.error(
            "Server startup failed:",
            error
        );

        turso.close();

        process.exit(1);

    });

    // ====================================
    // GRACEFUL SHUTDOWN
    // ====================================

    let shuttingDown = false;

    function shutdown(): void {

        if (shuttingDown) {
            return;
        }

        shuttingDown = true;

        console.log("\nStopping server...");

        server.close(() => {

            turso.close();

            console.log(
                "Turso database connection closed."
            );

            process.exit(0);

        });

    }

    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);

}

// ========================================
// EXPORT EXPRESS APPLICATION
// ========================================

export default app;
