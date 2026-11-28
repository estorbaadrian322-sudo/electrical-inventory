
// Electrical Inventory System
// Turso Cloud Database Connection

import "dotenv/config";
import { createClient } from "@libsql/client";

// Environment variables
const databaseUrl = process.env.TURSO_DATABASE_URL;
const authToken = process.env.TURSO_AUTH_TOKEN;

// Validate database configuration
if (!databaseUrl || !authToken) {
    throw new Error(
        "Missing Turso database credentials in .env"
    );
}

// Initialize Turso client
const turso = createClient({
    url: databaseUrl,
    authToken: authToken
});

// Verify database connection
export async function verifyTursoConnection(): Promise<void> {

    try {

        const result = await turso.execute(
            "SELECT 1 AS connected"
        );

        if (Number(result.rows[0]?.connected) !== 1) {
            throw new Error("Invalid database response.");
        }

        console.log(
            "Turso database connected successfully!"
        );

        console.log(
            "Electrical Inventory Cloud Database is ready!"
        );

    } catch (error) {

        console.error(
            "Turso database connection failed:",
            error
        );

        throw error;

    }

}

export default turso;
