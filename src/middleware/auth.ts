import type {
    Request,
    Response,
    NextFunction
} from "express";

import {
    createHash,
    timingSafeEqual
} from "node:crypto";

function secureCompare(
    actual: string,
    expected: string
): boolean {

    const actualHash = createHash("sha256")
        .update(actual)
        .digest();

    const expectedHash = createHash("sha256")
        .update(expected)
        .digest();

    return timingSafeEqual(
        actualHash,
        expectedHash
    );
}

export function demoAuth(
    req: Request,
    res: Response,
    next: NextFunction
): void {

    const isVercel = process.env.VERCEL === "1";

    if (!isVercel) {
        next();
        return;
    }

    res.setHeader("Cache-Control", "no-store");

    if (
        req.method === "GET" &&
        req.path === "/health"
    ) {
        next();
        return;
    }

    const enabled =
        process.env.DEMO_AUTH_ENABLED === "true";

    const username = process.env.DEMO_USERNAME;
    const password = process.env.DEMO_PASSWORD;

    if (!enabled || !username || !password) {

        res.status(403).json({
            success: false,
            message: "Demo access is disabled."
        });

        return;
    }

    const authorization =
        req.headers.authorization;

    if (authorization?.startsWith("Basic ")) {

        const encoded = authorization.slice(6);

        const decoded = Buffer
            .from(encoded, "base64")
            .toString("utf8");

        const separator = decoded.indexOf(":");

        if (separator !== -1) {

            const suppliedUsername =
                decoded.slice(0, separator);

            const suppliedPassword =
                decoded.slice(separator + 1);

            const validUsername = secureCompare(
                suppliedUsername,
                username
            );

            const validPassword = secureCompare(
                suppliedPassword,
                password
            );

            if (validUsername && validPassword) {
                next();
                return;
            }
        }
    }

    res.setHeader(
        "WWW-Authenticate",
        'Basic realm="Electrical Inventory Demo", charset="UTF-8"'
    );

    res.status(401).json({
        success: false,
        message: "Authentication required."
    });
}