/* ========================================
   ELECTRICAL INVENTORY SERVICE WORKER
======================================== */

"use strict";

const CACHE_NAME = "electrical-inventory-pwa-v1";

/* Only public application icons are cached */

const STATIC_FILES = [
    "/icons/icon.svg"
];

/* Install service worker */

self.addEventListener("install", (event) => {

    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => {
                return cache.addAll(STATIC_FILES);
            })
            .then(() => {
                return self.skipWaiting();
            })
    );

});

/* Remove outdated application caches */

self.addEventListener("activate", (event) => {

    event.waitUntil(
        caches.keys()
            .then((cacheNames) => {

                return Promise.all(
                    cacheNames
                        .filter((name) => {

                            return (
                                name.startsWith(
                                    "electrical-inventory-pwa-"
                                ) &&
                                name !== CACHE_NAME
                            );

                        })
                        .map((name) => {
                            return caches.delete(name);
                        })
                );

            })
            .then(() => {
                return self.clients.claim();
            })
    );

});

/* Fetch requests */

self.addEventListener("fetch", (event) => {

    const request = event.request;
    const url = new URL(request.url);

    /* Ignore external requests */

    if (url.origin !== self.location.origin) {
        return;
    }

    /* Never cache database API requests */

    if (
        url.pathname === "/api" ||
        url.pathname.startsWith("/api/")
    ) {
        return;
    }

    /* Never cache POST, PUT, PATCH or DELETE */

    if (request.method !== "GET") {
        return;
    }

    /* Always load updated website pages */

    if (request.mode === "navigate") {

        event.respondWith(
            fetch(request, { cache: "no-store" })
                .catch(() => {

                    return new Response(
                        `<!DOCTYPE html>
                        <html lang="en">
                        <head>
                            <meta charset="UTF-8">
                            <meta name="viewport"
                                content="width=device-width,
                                initial-scale=1.0">
                            <title>No Internet Connection</title>
                            <style>
                                body {
                                    font-family: Arial, sans-serif;
                                    background: #f5f5f5;
                                    color: #171717;
                                    text-align: center;
                                    padding: 50px 20px;
                                }

                                h1 {
                                    font-size: 24px;
                                }

                                p {
                                    color: #737373;
                                    line-height: 1.6;
                                }

                                a {
                                    display: inline-block;
                                    background: #171717;
                                    color: #ffffff;
                                    padding: 12px 24px;
                                    border-radius: 8px;
                                    text-decoration: none;
                                }
                            </style>
                        </head>
                        <body>
                            <h1>No Internet Connection</h1>
                            <p>
                                Electrical Inventory requires
                                an internet connection to
                                access updated inventory records.
                            </p>
                            <a href="/index.html">
                                Try Again
                            </a>
                        </body>
                        </html>`,
                        {
                            status: 503,
                            headers: {
                                "Content-Type":
                                    "text/html; charset=UTF-8",
                                "Cache-Control": "no-store"
                            }
                        }
                    );

                })
        );

        return;
    }

    /* Only cache approved public icons */

    if (STATIC_FILES.includes(url.pathname)) {

        event.respondWith(
            caches.open(CACHE_NAME)
                .then(async (cache) => {

                    try {

                        const response = await fetch(request);

                        if (response.ok) {
                            await cache.put(
                                request,
                                response.clone()
                            );
                        }

                        return response;

                    } catch (error) {

                        const cached =
                            await cache.match(request);

                        return cached || Response.error();

                    }

                })
        );
    }

});