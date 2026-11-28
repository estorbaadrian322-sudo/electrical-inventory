
 // Electrical Inventory System
// Admin Frontend Controller

import { initLocations } from "./locations.js";
import { initBranches } from "./branches.js";
import { initTeams } from "./teams.js";
import { initItems } from "./items.js";
import { initArchive } from "./archive.js";
import { initBarcode } from "./barcode.js";
import { showToast } from "./utils.js";

document.addEventListener("DOMContentLoaded", async () => {

    const sidebar =
        document.getElementById("sidebar");

    const menuToggle =
        document.getElementById("menuToggle");

    const pageTitle =
        document.getElementById("pageTitle");

    const pages =
        document.querySelectorAll<HTMLElement>(".page");

    const navLinks =
        document.querySelectorAll<HTMLElement>(".nav-link");

    // ========================================
    // MOBILE SIDEBAR CONTROL
    // ========================================

    function closeSidebar(): void {

        sidebar?.classList.remove("open");

        menuToggle?.setAttribute(
            "aria-expanded",
            "false"
        );
    }

    function toggleSidebar(): void {

        if (!sidebar) {
            return;
        }

        const isOpen =
            sidebar.classList.toggle("open");

        menuToggle?.setAttribute(
            "aria-expanded",
            String(isOpen)
        );
    }

    // ========================================
    // SIDEBAR NAVIGATION
    // ========================================

    function showPage(pageId: string): void {

        const target =
            document.getElementById(pageId);

        if (
            !target ||
            !target.classList.contains("page")
        ) {

            showToast(
                "This page is not available yet."
            );

            return;
        }

        // Display selected page

        pages.forEach(page => {

            page.classList.toggle(
                "active",
                page.id === pageId
            );
        });

        // Update active navigation

        navLinks.forEach(link => {

            const active =
                link.dataset.page === pageId;

            link.classList.toggle(
                "active",
                active
            );

            if (active) {

                link.setAttribute(
                    "aria-current",
                    "page"
                );

                if (pageTitle) {

                    pageTitle.textContent =
                        link.textContent?.trim() ||
                        "Inventory";
                }

            } else {

                link.removeAttribute(
                    "aria-current"
                );
            }
        });

        // Stop camera when leaving scanner

        if (pageId !== "scanner") {

            document.getElementById(
                "stopCameraButton"
            )?.click();
        }

        // Close mobile sidebar

        closeSidebar();

        // Reset scroll position

        window.scrollTo(0, 0);

        document.querySelector(".main-content")
            ?.scrollTo(0, 0);
    }

    // ========================================
    // NAVIGATION EVENTS
    // ========================================

    document.querySelectorAll<HTMLElement>(
        "[data-page]"
    ).forEach(button => {

        button.addEventListener("click", () => {

            const page =
                button.dataset.page;

            if (page) {

                showPage(page);
            }
        });
    });

    // ========================================
    // MOBILE SIDEBAR EVENTS
    // ========================================

    menuToggle?.setAttribute(
        "aria-expanded",
        "false"
    );

    menuToggle?.setAttribute(
        "aria-controls",
        "sidebar"
    );

    menuToggle?.addEventListener(
        "click",
        toggleSidebar
    );

    // Close sidebar when clicking outside

    document.addEventListener("click", event => {

        const target = event.target;

        if (!(target instanceof Node)) {
            return;
        }

        if (
            sidebar?.classList.contains("open") &&
            !sidebar.contains(target) &&
            !menuToggle?.contains(target)
        ) {

            closeSidebar();
        }
    });

    // Close sidebar using Escape key

    document.addEventListener("keydown", event => {

        if (
            event.key === "Escape" &&
            sidebar?.classList.contains("open")
        ) {

            closeSidebar();

            menuToggle?.focus();
        }
    });

    // ========================================
    // STOCK IN / OUT
    // ========================================

    document.getElementById("stockForm")
        ?.addEventListener("submit", event => {

            event.preventDefault();

            showToast(
                "Stock management integration is pending."
            );
        });

    // ========================================
    // LOAD HTML MODAL
    // ========================================

    async function loadModal(
        filePath: string,
        modalId: string
    ): Promise<void> {

        // Prevent duplicate modal elements

        if (document.getElementById(modalId)) {
            return;
        }

        const response = await fetch(filePath, {

            cache: "no-store"
        });

        if (!response.ok) {

            throw new Error(
                `Failed to load ${filePath}: ${response.status}`
            );
        }

        const html = await response.text();

        if (!html.trim()) {

            throw new Error(
                `${filePath} is empty.`
            );
        }

        // Validate modal before inserting HTML

        const template =
            document.createElement("template");

        template.innerHTML = html;

        const modal =
            template.content.querySelector(
                `#${modalId}`
            );

        if (!modal) {

            throw new Error(
                `Modal #${modalId} was not found in ${filePath}.`
            );
        }

        document.body.appendChild(
            template.content
        );

        console.log(
            `${filePath} loaded successfully.`
        );
    }

    // ========================================
    // LOCATION MANAGEMENT
    // ========================================

    async function initializeLocations(): Promise<void> {

        try {

            await loadModal(
                "/locations.html",
                "addLocationModal"
            );

            await initLocations();

            console.log(
                "Location Management initialized successfully."
            );

        } catch (error) {

            console.error(
                "Location Management initialization error:",
                error
            );

            showToast(
                "Unable to load Location Management."
            );
        }
    }

    // ========================================
    // BRANCH MANAGEMENT
    // ========================================

    async function initializeBranches(): Promise<void> {

        try {

            await loadModal(
                "/branches.html",
                "branchModal"
            );

            await initBranches();

            console.log(
                "Branch Management initialized successfully."
            );

        } catch (error) {

            console.error(
                "Branch Management initialization error:",
                error
            );

            showToast(
                "Unable to load Branch Management."
            );
        }
    }

    // ========================================
    // TEAM MANAGEMENT
    // ========================================

    async function initializeTeams(): Promise<void> {

        try {

            await loadModal(
                "/teams.html",
                "teamModal"
            );

            await initTeams();

            console.log(
                "Team Management initialized successfully."
            );

        } catch (error) {

            console.error(
                "Team Management initialization error:",
                error
            );

            showToast(
                "Unable to load Team Management."
            );
        }
    }

    // ========================================
    // INVENTORY MANAGEMENT
    // ========================================

    async function initializeItems(): Promise<void> {

        try {

            const inventoryPage =
                document.getElementById(
                    "inventory"
                );

            const inventoryGrid =
                document.getElementById(
                    "registeredToolsGrid"
                );

            if (!inventoryPage || !inventoryGrid) {

                throw new Error(
                    "Inventory page or tool card container is missing."
                );
            }

            await loadModal(
                "/items.html",
                "viewItemModal"
            );

            await initItems();

            console.log(
                "Inventory Management initialized successfully."
            );

        } catch (error) {

            console.error(
                "Inventory Management initialization error:",
                error
            );

            const inventoryGrid =
                document.getElementById(
                    "registeredToolsGrid"
                );

            if (inventoryGrid) {

                const message =
                    document.createElement("div");

                message.className =
                    "registered-tools-empty";

               message.textContent =
                    error instanceof Error
                        ? `Unable to initialize inventory: ${error.message}`
                        : "Unable to initialize inventory.";

                inventoryGrid.replaceChildren(
                    message
                );
            }

            const inventoryCount =
                document.getElementById(
                    "registeredToolsCount"
                );

            if (inventoryCount) {

                inventoryCount.textContent =
                    "Inventory unavailable";
            }

            showToast(
                "Unable to load Inventory Management."
            );
        }
    }

    // ========================================
    // BARCODE SCANNER MANAGEMENT
    // ========================================

    async function initializeBarcode(): Promise<void> {

        try {

            await initBarcode();

            const container =
                document.getElementById(
                    "barcodeContainer"
                );

            if (
                container?.dataset.initialized !== "true"
            ) {

                throw new Error(
                    "Barcode scanner initialization failed."
                );
            }

            console.log(
                "Barcode Scanner initialized successfully."
            );

        } catch (error) {

            console.error(
                "Barcode Scanner initialization error:",
                error
            );

            showToast(
                "Unable to load Barcode Scanner."
            );
        }
    }

    // ========================================
    // ARCHIVE MANAGEMENT
    // ========================================

    async function initializeArchive(): Promise<void> {
        try {
            await initArchive();
        } catch (error) {
            console.error("Archive initialization error:", error);
            const count = document.getElementById("archiveCount");
            if (count) count.textContent = "Archive unavailable";
            const table = document.getElementById("archiveTable");
            if (table) {
                const row = document.createElement("tr");
                const cell = document.createElement("td");
                cell.colSpan = 5;
                cell.className = "empty-state";
                cell.textContent = "Unable to initialize Archive Management.";
                row.append(cell);
                table.replaceChildren(row);
            }
            showToast("Unable to load Archive Management.");
        }
    }

    // ========================================
    // DEFAULT ADMIN INTERFACE
    // ========================================

    showPage("inventory");

    // ========================================
    // INITIALIZE ALL MODULES
    // ========================================

    await Promise.all([

        initializeArchive(),

        initializeItems(),

        initializeLocations(),

        initializeBranches(),

        initializeTeams(),

        initializeBarcode()

    ]);

    console.log(
        "Admin frontend initialization completed."
    );

    console.log(
        "Default Admin page: Inventory"
    );

});
