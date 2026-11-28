import Database from "better-sqlite3";
import path from "node:path";
import fs from "node:fs";

const databaseFolder = path.resolve("database");
const migrationsFolder = path.join(databaseFolder, "migrations");
const schemaPath = path.join(databaseFolder, "schema.sql");

// Create required folders
fs.mkdirSync(databaseFolder, { recursive: true });
fs.mkdirSync(migrationsFolder, { recursive: true });

// Connect to SQLite
const db = new Database(
    path.join(databaseFolder, "inventory.db")
);

// Database configuration
db.pragma("foreign_keys = ON");
db.pragma("journal_mode = WAL");
db.pragma("busy_timeout = 5000");

// Initialize database schema
function initializeSchema(): void {
    const schema = fs.readFileSync(schemaPath, "utf8");

    db.exec(schema);

    console.log("Database tables initialized successfully!");
}

// Create migration history table
function initializeMigrationTable(): void {
    db.exec(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
            id INTEGER PRIMARY KEY,
            filename TEXT NOT NULL UNIQUE,
            applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
    `);
}

// Execute pending migrations
function runMigrations(): void {
    const files = fs.readdirSync(migrationsFolder)
        .filter(file => file.endsWith(".sql"))
        .sort();

    let migrationCount = 0;

    for (const filename of files) {
        const migrationPath = path.join(
            migrationsFolder,
            filename
        );

        const sql = fs.readFileSync(migrationPath, "utf8");

        const applyMigration = db.transaction(() => {
            const existing = db.prepare(`
                SELECT id
                FROM schema_migrations
                WHERE filename = ?
            `).get(filename);

            if (existing) {
                return false;
            }

            if (!sql.trim()) {
                throw new Error(`Empty migration: ${filename}`);
            }

            db.exec(sql);

            const violations = db.pragma(
                "foreign_key_check"
            ) as unknown[];

            if (violations.length > 0) {
                throw new Error(
                    `Foreign key violations in ${filename}`
                );
            }

            db.prepare(`
                INSERT INTO schema_migrations (filename)
                VALUES (?)
            `).run(filename);

            return true;
        });

        if (applyMigration.immediate()) {
            migrationCount++;
            console.log(`Migration applied: ${filename}`);
        }
    }

    if (migrationCount === 0) {
        console.log("No pending database migrations.");
    } else {
        console.log(`${migrationCount} migration(s) completed.`);
    }
}

// Verify database relationships
function verifyDatabase(): void {
    const violations = db.pragma(
        "foreign_key_check"
    ) as unknown[];

    if (violations.length > 0) {
        console.error(violations);

        throw new Error(
            "Database foreign key violations detected."
        );
    }

    console.log("Database integrity verification passed.");
}

// Initialize database
try {
    console.log("SQLite database connected successfully!");

    initializeSchema();
    initializeMigrationTable();
    runMigrations();
    verifyDatabase();

    console.log("Electrical Inventory Database is ready!");

} catch (error) {
    console.error("Database initialization failed:", error);

    if (db.inTransaction) {
        db.exec("ROLLBACK");
    }

    db.close();
    throw error;
}

export default db;