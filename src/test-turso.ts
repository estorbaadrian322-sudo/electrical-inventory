
import turso, {
    verifyTursoConnection
} from "./database.turso";

async function testConnection(): Promise<void> {

    try {

        await verifyTursoConnection();

        const result = await turso.execute(`
            SELECT name
            FROM sqlite_master
            WHERE type = 'table'
            AND name NOT LIKE 'sqlite_%'
            ORDER BY name
        `);

        console.log("Database tables:");

        console.table(result.rows);

        console.log(
            "Total tables:",
            result.rows.length
        );

    } catch (error) {

        console.error("Database test failed:", error);

        process.exitCode = 1;

    } finally {

        turso.close();

    }

}

void testConnection();
