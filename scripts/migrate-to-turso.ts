
// Electrical Inventory System
// SQLite to Turso Migration

import Database from "better-sqlite3";
import path from "node:path";
import fs from "node:fs";
import turso from "../src/database.turso";

interface SchemaObject {
    name: string;
    type: string;
    sql: string;
}

type SqlValue =
    | string
    | number
    | bigint
    | Buffer
    | null;

const backupPath = path.resolve(
    "../electrical-inventory-backup/inventory-turso.db"
);

function quoteIdentifier(name: string): string {
    return '"' + name.replace(/"/g, '""') + '"';
}

const tableOrder = [
    "branches",
    "units",
    "locations",
    "teams",
    "branch_admins",
    "items",
    "quantities",
    "tool_assets",
    "team_locations",
    "team_tool_quantities",
    "stock_logs",
    "item_images",
    "item_archive_logs",
    "schema_migrations"
];

async function migrate(): Promise<void> {

    let localDb: Database.Database | undefined;
    let transaction:
        Awaited<ReturnType<typeof turso.transaction>>
        | undefined;

    try {

        console.log("Starting SQLite to Turso migration...");

        if (!fs.existsSync(backupPath)) {
            throw new Error("SQLite backup was not found.");
        }

        localDb = new Database(backupPath, {
            readonly: true,
            fileMustExist: true
        });

        // Verify local database

        const integrity = localDb.pragma(
            "integrity_check",
            { simple: true }
        );

        if (integrity !== "ok") {
            throw new Error("SQLite integrity check failed.");
        }

        const violations = localDb.pragma(
            "foreign_key_check"
        ) as unknown[];

        if (violations.length > 0) {
            throw new Error("Foreign key violations detected.");
        }

        console.log("Local database verification passed.");

        // Read actual database schema

        const objects = localDb.prepare(`
            SELECT name, type, sql
            FROM sqlite_master
            WHERE sql IS NOT NULL
            AND name NOT LIKE 'sqlite_%'
            ORDER BY name
        `).all() as SchemaObject[];

        const tables = objects.filter(
            object => object.type === "table"
        );

        const indexes = objects.filter(
            object => object.type === "index"
        );

        const triggers = objects.filter(
            object => object.type === "trigger"
        );

        const unsupported = objects.filter(
            object =>
                !["table", "index", "trigger"].includes(
                    object.type
                )
        );

        if (unsupported.length > 0) {
            throw new Error(
                "Unexpected database object types detected."
            );
        }

        if (
            tables.length !== tableOrder.length ||
            tables.some(
                table => !tableOrder.includes(table.name)
            )
        ) {
            throw new Error(
                "Database structure differs from expected tables."
            );
        }

        // Prepare migration transaction

        transaction = await turso.transaction("write");

        const existing = await transaction.execute(`
            SELECT name
            FROM sqlite_master
            WHERE name NOT LIKE 'sqlite_%'
            AND type IN ('table', 'view', 'trigger', 'index')
        `);

        if (existing.rows.length > 0) {
            throw new Error(
                "Turso database is not empty. Migration cancelled."
            );
        }

        // Create tables

        console.log("\nCreating database tables...");

        for (const tableName of tableOrder) {

            const table = tables.find(
                object => object.name === tableName
            );

            if (!table) {
                throw new Error(
                    `Missing table: ${tableName}`
                );
            }

            await transaction.execute(table.sql);

            console.log(`Created table: ${tableName}`);

        }

        // Transfer database records

        console.log("\nMigrating database records...");

        let totalRecords = 0;

        const summary: {
            table: string;
            records: number;
        }[] = [];

        for (const tableName of tableOrder) {

            const quotedTable =
                quoteIdentifier(tableName);

            const rows = localDb.prepare(
                `SELECT * FROM ${quotedTable}`
            ).safeIntegers(true).all() as
                Record<string, SqlValue>[];

            for (const row of rows) {

                const columns = Object.keys(row);

                const columnNames = columns
                    .map(quoteIdentifier)
                    .join(", ");

                const placeholders = columns
                    .map(() => "?")
                    .join(", ");

                const values = columns.map(column => {

                    const value = row[column];

                    if (Buffer.isBuffer(value)) {
                        return Uint8Array.from(value);
                    }

                    return value;

                });

                await transaction.execute({
                    sql: `
                        INSERT INTO ${quotedTable}
                        (${columnNames})
                        VALUES (${placeholders})
                    `,
                    args: values
                });

            }

            totalRecords += rows.length;

            summary.push({
                table: tableName,
                records: rows.length
            });

            console.log(
                `${tableName}: ${rows.length} records migrated`
            );

        }

        // Recreate custom indexes

        console.log("\nCreating database indexes...");

        for (const index of indexes) {

            await transaction.execute(index.sql);

            console.log(`Created index: ${index.name}`);

        }

        // Recreate triggers after importing records

        console.log("\nCreating database triggers...");

        for (const trigger of triggers) {

            await transaction.execute(trigger.sql);

            console.log(`Created trigger: ${trigger.name}`);

        }

        // Verify record counts

        console.log("\nVerifying migrated records...");

        for (const entry of summary) {

            const result = await transaction.execute(
                `SELECT COUNT(*) AS total
                 FROM ${quoteIdentifier(entry.table)}`
            );

            const remoteCount = Number(
                result.rows[0]?.total
            );

            if (remoteCount !== entry.records) {
                throw new Error(
                    `Record count mismatch: ${entry.table}`
                );
            }

        }

        // Verify foreign keys

        const foreignKeys = await transaction.execute(
            "PRAGMA foreign_key_check"
        );

        if (foreignKeys.rows.length > 0) {
            throw new Error(
                "Cloud database foreign key check failed."
            );
        }

        // Commit migration

        await transaction.commit();

        console.log("\nMigration completed successfully!");

        console.table(summary);

        console.log(`Total tables: ${tables.length}`);
        console.log(`Total indexes: ${indexes.length}`);
        console.log(`Total triggers: ${triggers.length}`);
        console.log(`Total records: ${totalRecords}`);

        console.log(
            "SQLite database successfully migrated to Turso!"
        );

    } catch (error) {

        if (transaction && !transaction.closed) {

            try {
                await transaction.rollback();
                console.log("Migration rolled back.");
            } catch (rollbackError) {
                console.error(
                    "Rollback error:",
                    rollbackError
                );
            }

        }

        console.error("\nMigration failed:", error);

        process.exitCode = 1;

    } finally {

        if (transaction && !transaction.closed) {
            transaction.close();
        }

        localDb?.close();
        turso.close();

    }

}

void migrate();
