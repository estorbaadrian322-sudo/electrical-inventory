"use strict";
// Electrical Inventory System
// Admin frontend functionality
document.addEventListener("DOMContentLoaded", () => {
    const sidebar = document.getElementById("sidebar");
    const menuToggle = document.getElementById("menuToggle");
    const pageTitle = document.getElementById("pageTitle");
    const pages = document.querySelectorAll(".page");
    const navLinks = document.querySelectorAll(".nav-link");
    // Sidebar navigation
    function showPage(pageId) {
        const target = document.getElementById(pageId);
        if (!target)
            return;
        pages.forEach(page => {
            page.classList.remove("active");
        });
        target.classList.add("active");
        navLinks.forEach(link => {
            const active = link.dataset.page === pageId;
            link.classList.toggle("active", active);
            if (active && pageTitle) {
                pageTitle.textContent = link.textContent?.trim() || "";
            }
        });
        sidebar?.classList.remove("open");
        window.scrollTo(0, 0);
    }
    document.querySelectorAll("[data-page]")
        .forEach(button => {
        button.addEventListener("click", () => {
            const page = button.dataset.page;
            if (page)
                showPage(page);
        });
    });
    // Mobile sidebar
    menuToggle?.addEventListener("click", () => {
        sidebar?.classList.toggle("open");
    });
    document.addEventListener("click", (event) => {
        const target = event.target;
        if (sidebar?.classList.contains("open") &&
            !sidebar.contains(target) &&
            !menuToggle?.contains(target)) {
            sidebar.classList.remove("open");
        }
    });
    // Add Item modal
    const itemModal = document.getElementById("addItemModal");
    const addItemButton = document.getElementById("addItemButton");
    const closeItemModal = document.getElementById("closeItemModal");
    const cancelItem = document.getElementById("cancelItem");
    addItemButton?.addEventListener("click", () => {
        itemModal?.showModal();
    });
    closeItemModal?.addEventListener("click", () => {
        itemModal?.close();
    });
    cancelItem?.addEventListener("click", () => {
        itemModal?.close();
    });
    // Close modal when clicking outside
    itemModal?.addEventListener("click", (event) => {
        if (event.target === itemModal) {
            itemModal.close();
        }
    });
    // Generate a provisional barcode identifier
    const generateBarcode = document.getElementById("generateBarcode");
    const itemBarcode = document.getElementById("itemBarcode");
    generateBarcode?.addEventListener("click", () => {
        if (itemBarcode) {
            itemBarcode.value =
                "EI-" + crypto.randomUUID().toUpperCase();
        }
    });
    // Notification message
    function showToast(message) {
        document.querySelector(".toast")?.remove();
        const toast = document.createElement("div");
        toast.className = "toast";
        toast.textContent = message;
        document.body.appendChild(toast);
        setTimeout(() => {
            toast.remove();
        }, 3000);
    }
    // Add Item form preview
    const addItemForm = document.getElementById("addItemForm");
    addItemForm?.addEventListener("submit", (event) => {
        event.preventDefault();
        showToast("Form validated. Database integration is pending.");
    });
    // Barcode scanner preview
    const barcodeForm = document.getElementById("barcodeForm");
    barcodeForm?.addEventListener("submit", (event) => {
        event.preventDefault();
        const input = document.getElementById("barcodeInput");
        const result = document.getElementById("barcodeResult");
        if (result) {
            result.textContent =
                "Barcode received: " + input.value.trim() +
                    ". Database lookup is pending.";
        }
    });
    // Stock transaction preview
    document.getElementById("stockForm")
        ?.addEventListener("submit", (event) => {
        event.preventDefault();
        showToast("Database integration is pending.");
    });
    console.log("Admin frontend initialized successfully.");
});
