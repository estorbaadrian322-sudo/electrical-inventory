import express from "express";
import unitsRoutes from "./routes/units.routes";
import db from "./database";
const app = express();
const PORT = 3000;
app.use(express.json());
app.use(express.static("public"));
app.get("/", (req, res) => {
    res.send("Electrical Inventory System is running!");
});
app.get("/api/health", (req, res) => {
    try {
        db.prepare("SELECT 1").get();
        res.json({
            server: "Running",
            database: "Connected",
            databaseType: "SQLite"
        });
    }
    catch {
        res.status(500).json({
            server: "Running",
            database: "Disconnected"
        });
    }
});
app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
});
