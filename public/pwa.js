/* ========================================
   ELECTRICAL INVENTORY PWA
======================================== */

(() => {
    "use strict";

    let deferredPrompt = null;
    let installedThisPage = false;

    const standaloneMode = window.matchMedia(
        "(display-mode: standalone)"
    );

    function isInstalled() {
        return (
            installedThisPage ||
            standaloneMode.matches ||
            window.navigator.standalone === true ||
            window.matchMedia(
                "(display-mode: fullscreen)"
            ).matches ||
            window.matchMedia(
                "(display-mode: window-controls-overlay)"
            ).matches
        );
    }

    /* Capture browser installation prompt */

    window.addEventListener(
        "beforeinstallprompt",
        (event) => {
            event.preventDefault();
            deferredPrompt = event;
        }
    );

    /* Register service worker */

    if ("serviceWorker" in navigator) {
        window.addEventListener("load", async () => {
            try {
                await navigator.serviceWorker.register(
                    "/sw.js",
                    { scope: "/" }
                );

                console.log(
                    "PWA service worker registered."
                );

            } catch (error) {
                console.error(
                    "Service worker registration failed:",
                    error
                );
            }
        });
    }

    /* Create installation modal */

    function createInstallModal() {

        if (
            isInstalled() ||
            document.getElementById("pwaInstallModal")
        ) {
            return;
        }

        const modal = document.createElement("dialog");

        modal.id = "pwaInstallModal";

        modal.setAttribute(
            "aria-labelledby",
            "pwaInstallTitle"
        );

        modal.innerHTML = `
            <button
                type="button"
                id="pwaCloseButton"
                class="pwa-close-button"
                aria-label="Close installation modal">

                &times;

            </button>

            <div class="pwa-install-header">

                <div class="pwa-app-logo">
                    EI
                </div>

                <h2 id="pwaInstallTitle">
                    Install Application
                </h2>

                <span class="pwa-app-name">
                    Electrical Inventory System
                </span>

            </div>

            <p class="pwa-description">
                Install the application on your device
                for quick access, convenient inventory
                management, and barcode scanning.
            </p>

            <div class="pwa-features">

                <div class="pwa-feature">

                    <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.7"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true">

                        <rect
                            x="6" y="2"
                            width="12" height="20"
                            rx="2"/>

                        <path d="M11 18h2"/>

                    </svg>

                    <span>
                        Quick access from your home screen
                    </span>

                </div>

                <div class="pwa-feature">

                    <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.7"
                        stroke-linecap="round"
                        aria-hidden="true">

                        <path d="
                            M4 7V4h3
                            M17 4h3v3
                            M20 17v3h-3
                            M7 20H4v-3
                            M7 8v8
                            M10 8v8
                            M14 8v8
                            M17 8v8
                        "/>

                    </svg>

                    <span>
                        Convenient barcode scanning
                    </span>

                </div>

                <div class="pwa-feature">

                    <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.7"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true">

                        <rect
                            x="2" y="3"
                            width="20" height="14"
                            rx="2"/>

                        <path d="
                            M12 17v4
                            M8 21h8
                        "/>

                    </svg>

                    <span>
                        Mobile, tablet, and desktop support
                    </span>

                </div>

            </div>

            <div
                id="pwaInstructions"
                class="pwa-instructions"
                aria-live="polite"
                hidden>
            </div>

            <button
                type="button"
                id="pwaInstallButton"
                class="pwa-install-button">

                <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.8"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true">

                    <path d="
                        M12 3v12
                        M7 10l5 5 5-5
                        M4 16v4h16v-4
                    "/>

                </svg>

                Install App

            </button>

            <button
                type="button"
                id="pwaLaterButton"
                class="pwa-later-button">

                Maybe Later

            </button>
        `;

        document.body.appendChild(modal);

        const installButton =
            document.getElementById("pwaInstallButton");

        const closeButton =
            document.getElementById("pwaCloseButton");

        const laterButton =
            document.getElementById("pwaLaterButton");

        function closeModal() {
            if (modal.open) {
                modal.close();
            }
        }

        closeButton.addEventListener(
            "click",
            closeModal
        );

        laterButton.addEventListener(
            "click",
            closeModal
        );

        installButton.addEventListener(
            "click",
            async () => {

                if (isInstalled()) {
                    closeModal();
                    return;
                }

                if (deferredPrompt) {

                    const prompt = deferredPrompt;

                    deferredPrompt = null;

                    installButton.disabled = true;

                    try {

                        await prompt.prompt();

                        const result =
                            await prompt.userChoice;

                        if (
                            result.outcome === "accepted"
                        ) {
                            installedThisPage = true;
                            closeModal();
                        }

                    } catch (error) {

                        console.error(
                            "Installation prompt failed:",
                            error
                        );

                        showInstallInstructions();

                    } finally {

                        installButton.disabled = false;

                    }

                } else {

                    showInstallInstructions();

                }

            }
        );

        /* Automatically display every page load */

        if (!isInstalled()) {
            modal.showModal();
        }
    }

    /* Device-specific installation instructions */

    function showInstallInstructions() {

        const instructions =
            document.getElementById("pwaInstructions");

        if (!instructions) {
            return;
        }

        const userAgent = navigator.userAgent;

        const isIOS =
            /iPhone|iPad|iPod/i.test(userAgent) ||
            (
                navigator.platform === "MacIntel" &&
                navigator.maxTouchPoints > 1
            );

        const isAndroid =
            /Android/i.test(userAgent);

        const isMac =
            /Macintosh|Mac OS X/i.test(userAgent);

        if (isIOS) {

            instructions.innerHTML = `
                <strong>Install on iPhone or iPad</strong>

                <ol>
                    <li>Open this website in Safari.</li>
                    <li>Tap the Share button.</li>
                    <li>Select Add to Home Screen.</li>
                    <li>Tap Add to install the app.</li>
                </ol>
            `;

        } else if (isAndroid) {

            instructions.innerHTML = `
                <strong>Install on Android</strong>

                <ol>
                    <li>Open this website in Chrome.</li>
                    <li>Tap the three-dot menu.</li>
                    <li>
                        Select Install App or
                        Add to Home Screen.
                    </li>
                    <li>Follow the installation prompt.</li>
                </ol>
            `;

        } else if (isMac) {

            instructions.innerHTML = `
                <strong>Install on Mac</strong>

                <ol>
                    <li>Open the website in Safari.</li>
                    <li>Select File from the menu bar.</li>
                    <li>Select Add to Dock if available.</li>
                </ol>

                <p>
                    You may also use Chrome's
                    website installation feature.
                </p>
            `;

        } else {

            instructions.innerHTML = `
                <strong>Install on Desktop</strong>

                <ol>
                    <li>Open Chrome or Microsoft Edge.</li>
                    <li>
                        Look for the installation icon
                        in the address bar.
                    </li>
                    <li>
                        Alternatively, check the browser
                        menu for an installation option.
                    </li>
                    <li>Confirm installation.</li>
                </ol>

                <p>
                    If unavailable, your browser may
                    not support installation or the
                    application may already be installed.
                </p>
            `;
        }

        instructions.hidden = false;
    }

    /* Hide modal after successful installation */

    window.addEventListener("appinstalled", () => {

        installedThisPage = true;
        deferredPrompt = null;

        const modal =
            document.getElementById("pwaInstallModal");

        if (modal && modal.open) {
            modal.close();
        }

        console.log(
            "Electrical Inventory application installed."
        );
    });

    /* Detect standalone display mode */

    standaloneMode.addEventListener("change", () => {

        if (isInstalled()) {

            const modal =
                document.getElementById("pwaInstallModal");

            if (modal && modal.open) {
                modal.close();
            }
        }
    });

    /* Initialize */

    if (document.readyState === "loading") {

        document.addEventListener(
            "DOMContentLoaded",
            createInstallModal,
            { once: true }
        );

    } else {

        createInstallModal();

    }

})();
