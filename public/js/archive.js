import { showToast } from "./utils.js";
// ========================================
// HELPER FUNCTIONS
// ========================================
function element(id) {
    const target = document.getElementById(id);
    if (!target) {
        throw new Error(`Missing archive element: ${id}`);
    }
    return target;
}
// ========================================
// API REQUEST
// ========================================
async function request(url, options = {}) {
    const response = await fetch(url, {
        ...options,
        cache: "no-store"
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
        throw new Error(data?.message ||
            `Request failed (${response.status}).`);
    }
    if (data === null) {
        throw new Error("Invalid server response.");
    }
    return data;
}
// ========================================
// CATEGORY LABEL
// ========================================
function categoryLabel(category) {
    if (category === "HIGH") {
        return "High Value";
    }
    if (category === "LOW") {
        return "Low Value";
    }
    return category;
}
// ========================================
// FORMAT ARCHIVE DATE
// ========================================
function formatDate(value) {
    if (!value) {
        return "Not available";
    }
    // SQLite CURRENT_TIMESTAMP uses UTC.
    const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)
        ? value.replace(" ", "T") + "Z"
        : value;
    const date = new Date(normalized);
    if (Number.isNaN(date.getTime())) {
        return value;
    }
    return date.toLocaleString("en-PH", {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        hour12: true
    });
}
// ========================================
// RESTORE ICON
// ========================================
const restoreIcon = `
    <svg width="16"
         height="16"
         viewBox="0 0 24 24"
         fill="none"
         stroke="currentColor"
         stroke-width="1.8"
         stroke-linecap="round"
         stroke-linejoin="round"
         aria-hidden="true">

        <rect x="3" y="3"
              width="18"
              height="5"
              rx="1"/>

        <path d="M5 8v12h14V8"/>

        <path d="M12 17v-6"/>

        <path d="m9 14 3-3 3 3"/>

    </svg>
`;
// ========================================
// ARCHIVE STATE
// ========================================
let archivedItems = [];
let selectedItem = null;
let selectedAction = null;
let processing = false;
let loading = false;
let reloadPending = false;
let initialized = false;
// ========================================
// GET MODAL ELEMENTS
// ========================================
function getModalElements(action) {
    const prefix = action === "delete"
        ? "deleteItem"
        : "restoreItem";
    const capitalized = action === "delete"
        ? "DeleteItem"
        : "RestoreItem";
    return {
        modal: element(`${prefix}Modal`),
        name: element(`${prefix}Name`),
        code: element(`${prefix}Code`),
        category: element(`${prefix}Category`),
        stock: element(`${prefix}Stock`),
        error: element(`${prefix}Error`),
        close: element(`close${capitalized}Modal`),
        cancel: element(`cancel${capitalized}`),
        confirm: element(`confirm${capitalized}`)
    };
}
// ========================================
// CLEAR VALIDATION MESSAGE
// ========================================
function clearError(action) {
    const { error } = getModalElements(action);
    error.textContent = "";
    error.hidden = true;
}
// ========================================
// SHOW VALIDATION MESSAGE
// ========================================
function showError(action, message) {
    const { error } = getModalElements(action);
    error.textContent = message;
    error.hidden = false;
}
// ========================================
// MODAL LOADING STATE
// ========================================
function setProcessing(action, state) {
    const { modal, close, cancel, confirm } = getModalElements(action);
    close.disabled = state;
    cancel.disabled = state;
    confirm.disabled = state;
    modal.setAttribute("aria-busy", String(state));
    if (state) {
        const spinner = document.createElement("span");
        spinner.className =
            "archive-loading-spinner";
        spinner.setAttribute("aria-hidden", "true");
        const label = document.createTextNode(action === "delete"
            ? "Deleting..."
            : "Restoring...");
        confirm.replaceChildren(spinner, label);
    }
    else {
        confirm.textContent =
            action === "delete"
                ? "Delete Tool"
                : "Restore Tool";
    }
}
// ========================================
// OPEN CONFIRMATION MODAL
// ========================================
function openConfirmation(item, action) {
    if (processing) {
        return;
    }
    const elements = getModalElements(action);
    if (elements.modal.open) {
        return;
    }
    if (document.querySelector("dialog.archive-confirm-modal[open]")) {
        return;
    }
    selectedItem = item;
    selectedAction = action;
    elements.name.textContent =
        item.item_name;
    elements.code.textContent =
        item.item_code;
    elements.category.textContent =
        categoryLabel(item.value_category);
    elements.stock.textContent =
        `${item.total_quantity} ${item.unit}`;
    clearError(action);
    setProcessing(action, false);
    elements.modal.showModal();
    elements.cancel.focus();
}
// ========================================
// OPEN DELETE TOOL MODAL
// Used by items.ts
// ========================================
export function openDeleteItemModal(item) {
    if (!initialized) {
        showToast("Archive management is unavailable.");
        return;
    }
    openConfirmation(item, "delete");
}
// ========================================
// OPEN RESTORE TOOL MODAL
// ========================================
function openRestoreItemModal(item) {
    openConfirmation(item, "restore");
}
// ========================================
// CLOSE CONFIRMATION MODAL
// ========================================
function closeConfirmation(action) {
    if (processing) {
        return;
    }
    const { modal } = getModalElements(action);
    if (modal.open) {
        modal.close();
    }
    clearError(action);
    selectedItem = null;
    selectedAction = null;
}
// ========================================
// REFRESH RELATED MODULES
// ========================================
function refreshRelatedModules() {
    document.dispatchEvent(new CustomEvent("items:refresh"));
    document.dispatchEvent(new CustomEvent("locations:refresh"));
    document.dispatchEvent(new CustomEvent("teams:refresh"));
    // Clear potentially outdated scanner results.
    document.getElementById("stopCameraButton")?.click();
    document.getElementById("clearBarcodeButton")?.click();
}
// ========================================
// CONFIRM DELETE OR RESTORE
// ========================================
async function confirmAction(action) {
    if (processing ||
        !selectedItem ||
        selectedAction !== action) {
        return;
    }
    const item = selectedItem;
    if (!Number.isSafeInteger(item.id) ||
        item.id <= 0) {
        showError(action, "Invalid tool ID.");
        return;
    }
    processing = true;
    clearError(action);
    setProcessing(action, true);
    let result;
    try {
        const endpoint = action === "delete"
            ? `/api/archive/${item.id}`
            : `/api/archive/${item.id}/restore`;
        const method = action === "delete"
            ? "POST"
            : "PATCH";
        result = await request(endpoint, {
            method
        });
        if (result.success !== true) {
            throw new Error(result.message ||
                "Unable to complete the operation.");
        }
    }
    catch (error) {
        const message = error instanceof Error
            ? error.message
            : "An unexpected error occurred.";
        showError(action, message);
        return;
    }
    finally {
        processing = false;
        setProcessing(action, false);
    }
    closeConfirmation(action);
    showToast(result.message);
    refreshRelatedModules();
    await loadArchive();
}
// ========================================
// CREATE TABLE CELL
// ========================================
function createCell(text, className = "") {
    const cell = document.createElement("td");
    cell.textContent = text;
    if (className) {
        cell.className = className;
    }
    return cell;
}
// ========================================
// EMPTY ARCHIVE STATE
// ========================================
function renderEmpty(title, description) {
    const table = element("archiveTable");
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 5;
    const container = document.createElement("div");
    container.className =
        "archive-empty";
    const icon = document.createElement("div");
    icon.className =
        "archive-empty-icon";
    icon.innerHTML = `
        <svg viewBox="0 0 24 24"
             fill="none"
             stroke="currentColor"
             stroke-width="1.6"
             stroke-linecap="round"
             stroke-linejoin="round"
             aria-hidden="true">

            <rect x="3" y="3"
                  width="18"
                  height="5"
                  rx="1"/>

            <path d="M5 8v12h14V8"/>

            <path d="M10 12h4"/>

        </svg>
    `;
    const heading = document.createElement("h3");
    heading.textContent = title;
    const paragraph = document.createElement("p");
    paragraph.textContent =
        description;
    container.append(icon, heading, paragraph);
    cell.appendChild(container);
    row.appendChild(cell);
    table.replaceChildren(row);
}
// ========================================
// RENDER ARCHIVED TOOLS
// ========================================
function renderArchive() {
    const table = element("archiveTable");
    const search = element("archiveSearch");
    const categoryFilter = element("archiveCategoryFilter");
    const count = element("archiveCount");
    const keyword = search.value.trim().toLowerCase();
    const category = categoryFilter.value;
    // Search and category filtering.
    const filteredItems = archivedItems.filter(item => {
        const matchesSearch = [
            item.item_name,
            item.item_code,
            item.barcode ?? ""
        ].some(value => value.toLowerCase()
            .includes(keyword));
        const matchesCategory = !category ||
            item.value_category === category;
        return (matchesSearch &&
            matchesCategory);
    });
    count.textContent =
        `${filteredItems.length} of ` +
            `${archivedItems.length} archived tools`;
    if (filteredItems.length === 0) {
        if (archivedItems.length === 0) {
            renderEmpty("Archive is empty", "Deleted tools will appear here.");
        }
        else {
            renderEmpty("No matching tools", "Try another search or category.");
        }
        return;
    }
    const fragment = document.createDocumentFragment();
    filteredItems.forEach(item => {
        const row = document.createElement("tr");
        // ====================================
        // TOOL INFORMATION
        // ====================================
        const toolCell = document.createElement("td");
        const toolInfo = document.createElement("div");
        toolInfo.className =
            "archive-tool-name";
        const name = document.createElement("strong");
        name.textContent =
            item.item_name;
        const code = document.createElement("small");
        code.textContent =
            item.item_code;
        toolInfo.append(name, code);
        toolCell.appendChild(toolInfo);
        // ====================================
        // CATEGORY
        // ====================================
        const categoryCell = document.createElement("td");
        const categoryBadge = document.createElement("span");
        categoryBadge.className =
            item.value_category === "HIGH"
                ? "archive-category high"
                : "archive-category low";
        categoryBadge.textContent =
            categoryLabel(item.value_category);
        categoryCell.appendChild(categoryBadge);
        // ====================================
        // STOCK
        // ====================================
        const stockCell = createCell(`${item.total_quantity} ${item.unit}`, "archive-stock");
        // ====================================
        // DATE DELETED
        // ====================================
        const dateCell = createCell(formatDate(item.archived_at), "archive-date");
        // ====================================
        // RESTORE ACTION
        // ====================================
        const actionCell = document.createElement("td");
        const restoreButton = document.createElement("button");
        restoreButton.type = "button";
        restoreButton.className =
            "archive-restore-action";
        restoreButton.innerHTML =
            `${restoreIcon}<span>Restore</span>`;
        restoreButton.setAttribute("aria-label", `Restore ${item.item_name}`);
        restoreButton.disabled =
            processing;
        restoreButton.addEventListener("click", () => openRestoreItemModal(item));
        actionCell.appendChild(restoreButton);
        row.append(toolCell, categoryCell, stockCell, dateCell, actionCell);
        fragment.appendChild(row);
    });
    table.replaceChildren(fragment);
}
// ========================================
// LOAD ARCHIVED TOOLS
// ========================================
export async function loadArchive() {
    if (!initialized) {
        return;
    }
    if (loading) {
        reloadPending = true;
        return;
    }
    loading = true;
    const refreshButton = element("refreshArchiveButton");
    const count = element("archiveCount");
    const table = element("archiveTable");
    refreshButton.disabled = true;
    table.setAttribute("aria-busy", "true");
    count.textContent =
        "Loading archived tools...";
    try {
        const items = await request("/api/archive");
        if (!Array.isArray(items)) {
            throw new Error("Invalid archive data.");
        }
        archivedItems = items;
        renderArchive();
    }
    catch (error) {
        archivedItems = [];
        count.textContent =
            "Archive unavailable";
        renderEmpty("Unable to load archive", error instanceof Error
            ? error.message
            : "Please try again.");
    }
    finally {
        loading = false;
        refreshButton.disabled = false;
        table.setAttribute("aria-busy", "false");
        if (reloadPending) {
            reloadPending = false;
            void loadArchive();
        }
    }
}
// ========================================
// INITIALIZE CONFIRMATION MODAL
// ========================================
function initializeModal(action) {
    const { modal, close, cancel, confirm } = getModalElements(action);
    close.addEventListener("click", () => closeConfirmation(action));
    cancel.addEventListener("click", () => closeConfirmation(action));
    confirm.addEventListener("click", () => void confirmAction(action));
    // Escape key protection.
    modal.addEventListener("cancel", event => {
        event.preventDefault();
        if (!processing) {
            closeConfirmation(action);
        }
    });
    // Close when clicking outside the modal.
    modal.addEventListener("click", event => {
        if (processing ||
            event.target !== modal) {
            return;
        }
        const bounds = modal.getBoundingClientRect();
        const outside = event.clientX < bounds.left ||
            event.clientX > bounds.right ||
            event.clientY < bounds.top ||
            event.clientY > bounds.bottom;
        if (outside) {
            closeConfirmation(action);
        }
    });
}
// ========================================
// INITIALIZE ARCHIVE MANAGEMENT
// ========================================
export async function initArchive() {
    if (initialized) {
        return;
    }
    const page = element("archive");
    const search = element("archiveSearch");
    const category = element("archiveCategoryFilter");
    const refreshButton = element("refreshArchiveButton");
    // Validate required archive elements.
    element("archiveTable");
    element("archiveCount");
    getModalElements("delete");
    getModalElements("restore");
    // Initialize both confirmation modals.
    initializeModal("delete");
    initializeModal("restore");
    // Search event.
    search.addEventListener("input", renderArchive);
    // Category filter event.
    category.addEventListener("change", renderArchive);
    // Refresh button.
    refreshButton.addEventListener("click", () => void loadArchive());
    // Refresh when opening Archive navigation.
    document.querySelectorAll('[data-page="archive"]').forEach(button => {
        button.addEventListener("click", () => void loadArchive());
    });
    // External refresh event.
    document.addEventListener("archive:refresh", () => void loadArchive());
    initialized = true;
    page.dataset.initialized = "true";
    await loadArchive();
    console.log("Archive Management initialized successfully.");
}
