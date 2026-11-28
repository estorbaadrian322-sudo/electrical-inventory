import { showToast } from "./utils.js";
import { openDeleteItemModal } from "./archive.js";

// ========================================
// INTERFACES
// ========================================

interface InventoryItem {
    id: number;
    item_code: string;
    item_name: string;
    description: string | null;
    barcode: string | null;
    value_category: string;
    tracking_type: string;
    unit_id: number;
    unit_name: string;
    unit: string;
    minimum_stock: number;
    total_quantity: number;
    available_assets: number;
    borrowed_assets: number;
    is_active: number;
}

interface Unit {
    id: number;
    name: string;
    abbreviation: string;
}

interface ApiMessage {
    message: string;
}

interface ItemDetails {
    item: InventoryItem;
    assets: {
        asset_code: string;
        barcode: string;
        condition: string;
        status: string;
        location_name: string | null;
        branch_name: string | null;
        team_name: string | null;
    }[];
    quantities: {
        location_id: number;
        location_name: string;
        branch_name: string | null;
        quantity: number;
    }[];
    teamQuantities: {
        team_name: string;
        location_name: string;
        quantity: number;
    }[];
}

// ========================================
// CONFIGURATION
// ========================================

const API_URL = "/api/items";

let items: InventoryItem[] = [];
let editingId: number | null = null;

// ========================================
// HELPERS
// ========================================

function element<T extends HTMLElement>(
    id: string
): T {

    const target = document.getElementById(id);

    if (!target) {
        throw new Error(`Missing inventory element: ${id}`);
    }

    return target as T;
}

async function request<T>(
    url: string,
    options?: RequestInit
): Promise<T> {

    const response = await fetch(url, { ...options, cache: "no-store" });

    if (
        !response.headers
            .get("content-type")
            ?.includes("application/json")
    ) {
        throw new Error("Invalid server response.");
    }

    const data = await response.json();

    if (!response.ok) {
        throw new Error(
            data.message || "Request failed."
        );
    }

    return data as T;
}

function errorMessage(error: unknown): string {

    return error instanceof Error
        ? error.message
        : "An unexpected error occurred.";
}

function createCell(
    value: string | number
): HTMLTableCellElement {

    const cell = document.createElement("td");

    cell.textContent = String(value);

    return cell;
}

function createButton(
    label: string,
    className: string,
    handler: () => void
): HTMLButtonElement {

    const button = document.createElement("button");

    button.type = "button";
    button.textContent = label;
    button.className = className;

    button.addEventListener("click", handler);

    return button;
}

function emptyTable(
    table: HTMLTableSectionElement,
    columns: number,
    message: string
): void {

    table.replaceChildren();

    const row = document.createElement("tr");
    const cell = createCell(message);

    cell.colSpan = columns;
    cell.className = "empty-state";

    row.appendChild(cell);
    table.appendChild(row);
}

function formatText(value: string): string {

    return value
        .replace(/_/g, " ")
        .toLowerCase()
        .replace(/\b\w/g, character =>
            character.toUpperCase()
        );
}

function setText(
    id: string,
    value: string | number
): void {

    const target = document.getElementById(id);

    if (target) {
        target.textContent = String(value);
    }
}

// ========================================
// INITIALIZE INVENTORY
// ========================================

export function initItems(): void {

    const grid = element<HTMLDivElement>("registeredToolsGrid");

    if (grid.dataset.initialized === "true") {
        return;
    }

    const modal =
        element<HTMLDialogElement>("addItemModal");

    const viewModal =
        element<HTMLDialogElement>("viewItemModal");

    const form =
        element<HTMLFormElement>("addItemForm");

    const addButton =
        element<HTMLButtonElement>("addItemButton");

    const modalTitle =
        element<HTMLElement>("itemModalTitle");

    const saveButton =
        element<HTMLButtonElement>("saveItemButton");

    const itemCode =
        element<HTMLInputElement>("itemCode");

    const itemName =
        element<HTMLInputElement>("itemName");

    const valueCategory =
        element<HTMLSelectElement>("valueCategory");

    const trackingType =
        element<HTMLInputElement>("trackingType");

    const itemUnit =
        element<HTMLInputElement>("itemUnit");

    const stock = element<HTMLInputElement>("itemStock");
    const stockLocation = element<HTMLSelectElement>("itemStockLocation");
    let balances = new Map<number, number>();
   stock.disabled = false;
    stockLocation.addEventListener("change", () => {
        const locationId = Number(stockLocation.value);
        stock.disabled = false;
        stock.value = String(balances.get(locationId) ?? 0);
    });

    const itemBarcode =
        element<HTMLInputElement>("itemBarcode");

    const itemDescription =
        element<HTMLTextAreaElement>("itemDescription");

    const search =
        element<HTMLInputElement>("inventorySearch");

    const categoryFilter =
        element<HTMLSelectElement>("categoryFilter");

    const trackingFilter =
        element<HTMLSelectElement>("trackingFilter");

    const statusFilter =
        element<HTMLSelectElement>("itemStatusFilter");

    const filterToggle = element<HTMLButtonElement>("inventoryFilterToggle");
    const filterPanel = element<HTMLDivElement>("inventoryFilterPanel");
    const mobileFilters = window.matchMedia("(max-width: 768px)");
    let appliedCategory = categoryFilter.value;
    let appliedStatus = statusFilter.value;

    function closeFilters(): void {
        filterPanel.classList.remove("is-open");
        filterToggle.setAttribute("aria-expanded", "false");
        categoryFilter.value = appliedCategory;
        statusFilter.value = appliedStatus;
    }
    function applyFilters(): void {
        appliedCategory = categoryFilter.value;
        appliedStatus = statusFilter.value;
        filterToggle.classList.toggle("has-filters", Boolean(appliedCategory || appliedStatus));
        renderItems();
    }
    filterToggle.addEventListener("click", () => {
        if (filterPanel.classList.contains("is-open")) { closeFilters(); return; }
        filterPanel.classList.add("is-open");
        filterToggle.setAttribute("aria-expanded", "true");
    });
    element<HTMLButtonElement>("inventoryFilterApply").addEventListener("click", () => {
        applyFilters(); closeFilters(); filterToggle.focus();
    });
    element<HTMLButtonElement>("inventoryFilterReset").addEventListener("click", () => {
        categoryFilter.value = ""; statusFilter.value = ""; applyFilters();
    });
    document.addEventListener("keydown", event => {
        if (event.key === "Escape" && filterPanel.classList.contains("is-open")) {
            closeFilters(); filterToggle.focus();
        }
    });
    document.addEventListener("click", event => {
        if (event.target instanceof Node && !filterPanel.contains(event.target) && !filterToggle.contains(event.target)) closeFilters();
    });
    mobileFilters.addEventListener("change", closeFilters);

    const barcodeSvg = document.getElementById("viewItemBarcodeSvg") as SVGSVGElement | null;
    const printButton = element<HTMLButtonElement>("printItemBarcode");
    const copyButton = element<HTMLButtonElement>("copyItemBarcode");
    let viewedItem: InventoryItem | null = null;
    let barcodeReady = false;

    function renderItemBarcode(item: InventoryItem): void {
        viewedItem = item;
        barcodeReady = false;
        printButton.disabled = true;
        copyButton.disabled = !item.barcode;
        if (!barcodeSvg) return;
        barcodeSvg.replaceChildren();
        barcodeSvg.removeAttribute("viewBox");
        barcodeSvg.removeAttribute("width");
        barcodeSvg.removeAttribute("height");
        if (!item.barcode) return;
        const jsBarcode = (window as Window & {
            JsBarcode?: (target: SVGSVGElement, value: string, options: Record<string, unknown>) => void;
        }).JsBarcode;
        try {
            if (!jsBarcode) throw new Error("JsBarcode library is not loaded.");
            jsBarcode(barcodeSvg, item.barcode, {
                format: "CODE128", width: 2, height: 90,
                margin: 24, displayValue: false,
                background: "#ffffff", lineColor: "#000000"
            });
            barcodeReady = true;
            printButton.disabled = false;
        } catch (error) {
            barcodeSvg.replaceChildren();
            console.error(error);
            showToast("Unable to render barcode. Check the barcode library or value.");
        }
    }

    copyButton.addEventListener("click", async () => {
        const value = viewedItem?.barcode;
        if (!value) return;
        try {
            await navigator.clipboard.writeText(value);
            showToast("Barcode copied.");
        } catch (error) {
            console.error(error);
            showToast("Unable to copy barcode. Select the barcode text manually.");
        }
    });

    function printBarcode(item: InventoryItem, svg: SVGSVGElement): void {
        if (!item.barcode) return;

        // Preserve the real CODE128 symbol, including its quiet zones.
        const sourceWidth = parseFloat(svg.getAttribute("width") || "");
        const sourceHeight = parseFloat(svg.getAttribute("height") || "");
        if (!Number.isFinite(sourceWidth) || !Number.isFinite(sourceHeight) ||
            sourceWidth <= 0 || sourceHeight <= 0) {
            showToast("Barcode is not ready for printing.");
            return;
        }

        // The original JsBarcode module width is 2 SVG units.
        // Prefer 0.33 mm modules; retain 0.254 mm for long existing codes.
        const scale = sourceWidth * 0.165 + 6.4 <= 185 ? 0.165 : 0.127;
        const widthMm = sourceWidth * scale;
        const heightMm = sourceHeight * scale;
        const labelWidth = Math.max(60, widthMm + 6.4);
        if (labelWidth > 185) {
            showToast("Barcode is too long for this print layout. Use a larger label format.");
            return;
        }

        const printWindow = window.open("", "_blank", "width=700,height=450");
        if (!printWindow) {
            showToast("Please allow pop-ups to print the barcode.");
            return;
        }

        const doc = printWindow.document;
        doc.title = "Print Tool Barcode";
        const style = doc.createElement("style");
        style.textContent = `
            @page { margin: 10mm; }
            * { box-sizing: border-box; }
            body { margin: 0; background: white; color: black; font-family: Arial, sans-serif; }
            .label { width: ${labelWidth}mm; padding: 3mm; border: 0.2mm solid #888;
                text-align: center; break-inside: avoid; }
            .heading { font-size: 7pt; letter-spacing: 0.5pt; margin: 0 0 1.5mm; }
            h1 { font-size: 11pt; margin: 0 0 1mm; overflow-wrap: anywhere; }
            .meta { font-size: 8pt; margin: 0; overflow-wrap: anywhere; }
            svg { display: block; margin: 0 auto; width: ${widthMm}mm; height: ${heightMm}mm; }
            .code { font: 7pt monospace; margin: 0; overflow-wrap: anywhere; }
            @media screen { body { padding: 16px; } }
        `;
        doc.head.appendChild(style);

        const label = doc.createElement("section");
        label.className = "label";
        const heading = doc.createElement("p");
        heading.className = "heading";
        heading.textContent = "ELECTRICAL INVENTORY";
        const name = doc.createElement("h1");
        name.textContent = item.item_name;
        const meta = doc.createElement("p");
        meta.className = "meta";
        meta.textContent = `${item.item_code} | ${formatText(item.value_category)} Value`;
        const printedSvg = doc.importNode(svg, true);
        printedSvg.setAttribute("viewBox", `0 0 ${sourceWidth} ${sourceHeight}`);
        printedSvg.setAttribute("width", `${widthMm}mm`);
        printedSvg.setAttribute("height", `${heightMm}mm`);
        const code = doc.createElement("p");
        code.className = "code";
        code.textContent = item.barcode;
        label.append(heading, name, meta, printedSvg, code);
        doc.body.replaceChildren(label);
        printWindow.opener = null;
        printWindow.focus();
        printWindow.requestAnimationFrame(() => printWindow.print());
    }

    printButton.addEventListener("click", () => {
        if (barcodeReady && barcodeSvg && viewedItem) printBarcode(viewedItem, barcodeSvg);
    });

    let saving = false;
    let opening = false;
    let refreshVersion = 0;


    // ========================================
    // LOAD UNITS
    // ========================================

    async function loadStockLocations(item?: InventoryItem): Promise<void> {
        const locations = await request<{id:number; name:string; branch_id:number|null; branch_name:string|null}[]>("/api/locations");
        balances = new Map();
        if (item) {
            const details = await request<ItemDetails>(`${API_URL}/${item.id}`);
            for (const q of details.quantities) balances.set(q.location_id, q.quantity);
        }
        stockLocation.replaceChildren(new Option("Select location", ""));
        for (const loc of locations.filter(l => l.branch_id !== null)) {
            stockLocation.add(new Option(`${loc.name} (${loc.branch_name ?? "Branch"})`, String(loc.id)));
        }
       const availableLocations = Array.from(stockLocation.options)
    .filter(option => option.value !== "");

        if (availableLocations.length === 1) {
            stockLocation.value = availableLocations[0].value;

            stock.value = String(
                balances.get(Number(stockLocation.value)) ?? 0
            );

            stock.disabled = false;
        } else {
            stock.value = "0";
            stock.disabled = true;
        }
    }

    // ========================================
    // LOAD INVENTORY
    // ========================================

    async function loadItems(): Promise<void> {

        const version = ++refreshVersion;

        try {

            const data =
                await request<InventoryItem[]>(API_URL);

            if (version !== refreshVersion) {
                return;
            }

            items = data;

            renderItems();
            updateStockDropdown();

        } catch (error) {

            if (version !== refreshVersion) {
                return;
            }

            console.error(error);

            items = [];

            showGridMessage("Unable to load inventory.");
            setText("registeredToolsCount", "Inventory unavailable");
            updateStockDropdown();

            showToast(errorMessage(error));
        }
    }

    // ========================================
    // RENDER INVENTORY CARDS
    // ========================================

    function renderItems(): void {

        const keyword =
            search.value.trim().toLowerCase();

        const filtered = items.filter(item => {

            const searchable = [
                item.item_code,
                item.item_name,
                item.barcode || "",
                item.description || ""
            ].join(" ").toLowerCase();

            return (

                searchable.includes(keyword) &&

                (
                    !appliedCategory ||
                    item.value_category ===
                        appliedCategory
                ) &&

                (
                    !trackingFilter.value ||
                    item.tracking_type ===
                        trackingFilter.value
                ) &&

                (
                    !appliedStatus ||
                    String(item.is_active) ===
                        appliedStatus
                )
            );
        });

        grid.replaceChildren();
        setText("registeredToolsCount", `${filtered.length} of ${items.length} registered tools`);

        if (!filtered.length) {
            showGridMessage("No inventory items found.");
            return;
        }

        filtered.forEach(item => {
            const card = document.createElement("article");
            card.className = "registered-tool-card";

            const picture = document.createElement("div");
            picture.className = "registered-tool-picture";
            const placeholder = document.createElement("div");
            placeholder.className = "tool-image-placeholder";
            const symbol = document.createElementNS("http://www.w3.org/2000/svg", "svg");
            symbol.setAttribute("viewBox", "0 0 24 24");
            symbol.setAttribute("width", "48");
            symbol.setAttribute("height", "48");
            symbol.setAttribute("fill", "none");
            symbol.setAttribute("stroke", "currentColor");
            symbol.setAttribute("aria-hidden", "true");
            const path = document.createElementNS(symbol.namespaceURI, "path");
            path.setAttribute("d", "M3 3h18v18H3z M3 17l5-5 4 4 4-6 5 7");
            symbol.append(path);
            placeholder.append(symbol, "No picture available");
            picture.append(placeholder);

            const barcode = document.createElement("div");
            barcode.className = "registered-tool-barcode";
            const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
            const barcodeText = document.createElement("p");
            barcodeText.className = "registered-tool-barcode-value";
            barcodeText.textContent = item.barcode || "No barcode assigned";
            if (item.barcode) {
                try {
                    const jsBarcode = (window as Window & {
                        JsBarcode?: (target: SVGSVGElement, value: string, options: Record<string, unknown>) => void;
                    }).JsBarcode;
                    if (!jsBarcode) throw new Error("JsBarcode library is not loaded.");
                    jsBarcode(svg, item.barcode, {
                        format: "CODE128", width: 2, height: 65,
                        margin: 24, displayValue: false,
                        background: "#ffffff", lineColor: "#000000"
                    });
                    svg.setAttribute("role", "img");
                    svg.setAttribute("aria-label", `Barcode for ${item.item_name}`);
                    barcode.append(svg);
                } catch (error) {
                    console.error(error);
                    barcode.append("Barcode unavailable");
                }
            }
            barcode.append(barcodeText);

            const details = document.createElement("div");
            details.className = "registered-tool-details";
            const name = document.createElement("h3");
            name.className = "registered-tool-name";
            name.textContent = item.item_name;
            const code = document.createElement("p");
            code.className = "registered-tool-code";
            code.textContent = item.item_code;
            details.append(name, code);
            const fields = [
                ["Category", item.value_category === "HIGH" ? "High Value" : "Low Value"],
                ["Stock", `${item.total_quantity} ${item.unit}`],
                ["Status", item.is_active === 1 ? "Active" : "Inactive"]
            ];
            fields.forEach(([label, value]) => {
                const row = document.createElement("div");
                row.className = "registered-tool-info-row";
                const caption = document.createElement("span");
                caption.textContent = label;
                const text = document.createElement("strong");
                text.textContent = value;
                row.append(caption, text);
                details.append(row);
            });

            const actions = document.createElement("div");
            actions.className = "registered-tool-overlay-actions";

            function iconButton(label: string, paths: string, handler: () => void): HTMLButtonElement {
                const button = createButton("", "tool-overlay-button", handler);
                button.title = label;
                button.setAttribute("aria-label", label);
                button.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
                return button;
            }

            const view = iconButton("View Tool", '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>', () => { void viewItem(item.id); });
            const edit = iconButton("Edit Tool", '<path d="m16 3 5 5L8 21H3v-5L16 3Z"/><path d="m13 6 5 5"/>', () => { void openItemForm(item); });
            const deleteButton = iconButton(
                "Delete Tool",
                '<path d="M3 6h18M19 6v14H5V6M9 6V3h6v3M10 10v6M14 10v6"/>',
                () => openDeleteItemModal(item)
            );
            actions.append(view, edit, deleteButton);
            picture.append(actions);
            card.append(picture, barcode, details);
            grid.append(card);
        });
    }

    function showGridMessage(message: string): void {
        const empty = document.createElement("div");
        empty.className = "registered-tools-empty";
        empty.textContent = message;
        grid.replaceChildren(empty);
    }

    // ========================================
    // ADD / EDIT ITEM
    // ========================================

    async function openItemForm(
        item?: InventoryItem
    ): Promise<void> {

        if (saving || opening || modal.open) {
            return;
        }

        opening = true;
        addButton.disabled = true;

        try {

            form.reset();

            editingId = item?.id ?? null;

            await loadStockLocations(item);

            if (item) {

                modalTitle.textContent =
                    "Edit Tool";

                saveButton.textContent =
                    "Save Changes";

                itemCode.value = item.item_code;
                itemName.value = item.item_name;

                valueCategory.value =
                    item.value_category;

                trackingType.value =
                    item.tracking_type;

                itemUnit.value = item.unit;

                itemBarcode.value =
                    item.barcode || "";

                itemDescription.value =
                    item.description || "";

            } else {

                modalTitle.textContent =
                    "Add Tool";

                saveButton.textContent =
                    "Save Tool";

                itemUnit.value = "";
            }

            modal.showModal();

            itemCode.focus();

        } catch (error) {

            console.error(error);

            showToast(errorMessage(error));

        } finally {

            opening = false;
            addButton.disabled = false;
        }
    }

    // ========================================
    // GENERATE BARCODE CODE
    // ========================================

    element<HTMLButtonElement>(
        "generateBarcode"
    ).addEventListener("click", () => {

        itemBarcode.value =
            "EI-" + crypto.randomUUID()
                .replace(/-/g, "")
                .substring(0, 12)
                .toUpperCase();
    });

    // ========================================
    // SAVE ITEM
    // ========================================

    form.addEventListener("submit", async event => {

        event.preventDefault();

        if (saving) {
            return;
        }

        const payload = {

            item_code:
                itemCode.value.trim().toUpperCase(),

            item_name:
                itemName.value.trim(),

            description:
                itemDescription.value.trim(),

            barcode:
                itemBarcode.value.trim(),

            value_category:
                valueCategory.value,

            tracking_type:
                trackingType.value,

            unit_text: itemUnit.value.trim(),
            stock: Number(stock.value),
            stock_location_id: Number(stockLocation.value) || null,
            expected_stock: balances.get(Number(stockLocation.value)) ?? 0
        };

        if (!payload.item_code || !payload.item_name) {

            showToast(
                "Item code and item name are required."
            );

            return;
        }

        if (
            !["HIGH", "LOW"].includes(
                payload.value_category
            )
        ) {

            showToast("Please select a value category.");

            return;
        }

        if (
            payload.tracking_type !== "QUANTITY"
        ) {

            showToast("All tools must use quantity tracking.");

            return;
        }

        if (!payload.unit_text || payload.unit_text.length > 30) {
            showToast("Enter a valid measurement unit."); return;
        }
        if (!Number.isSafeInteger(payload.stock) || payload.stock < 0 || (payload.stock > 0 && !payload.stock_location_id)) {
            showToast("Enter valid stock and select a location."); return;
        }

        const isEditing = editingId !== null;

        const url = isEditing
            ? `${API_URL}/${editingId}`
            : API_URL;

        saving = true;
        saveButton.disabled = true;
        saveButton.textContent = "Saving...";

        try {

            const data = await request<ApiMessage>(
                url,
                {
                    method: isEditing
                        ? "PUT"
                        : "POST",

                    headers: {
                        "Content-Type": "application/json"
                    },

                    body: JSON.stringify(payload)
                }
            );

            modal.close();
            form.reset();

            editingId = null;

            await loadItems();

            document.dispatchEvent(
                new Event("locations:refresh")
            );

            document.dispatchEvent(
                new Event("teams:refresh")
            );

            showToast(data.message);

        } catch (error) {

            console.error(error);

            showToast(errorMessage(error));

        } finally {

            saving = false;
            saveButton.disabled = false;

            saveButton.textContent = isEditing
                ? "Save Changes"
                : "Save Tool";
        }
    });

    // ========================================
    // VIEW ITEM DETAILS
    // ========================================

    async function viewItem(id: number): Promise<void> {

        try {

            const details = await request<ItemDetails>(
                `${API_URL}/${id}`
            );

            const item = details.item;

            setText("viewItemCode", item.item_code);
            setText("viewItemName", item.item_name);

            setText(
                "viewItemCategory",
                item.value_category === "HIGH"
                    ? "High Value"
                    : "Low Value"
            );

            setText(
                "viewItemTracking",
                formatText(item.tracking_type)
            );

            setText("viewItemUnit", item.unit_name);

            setText(
                "viewItemBarcode",
                item.barcode || "Not assigned"
            );

            setText(
                "viewItemMinimumStock",
                item.minimum_stock
            );

            setText(
                "viewItemQuantity",
                `${item.total_quantity} ${item.unit}`
            );

            setText(
                "viewItemStatus",
                item.is_active === 1
                    ? "Active"
                    : "Inactive"
            );

            setText(
                "viewItemDescription",
                item.description || "No description"
            );

            renderItemBarcode(item);

            const assetsTable =
                element<HTMLTableSectionElement>(
                    "itemAssetsTable"
                );

            const quantitiesTable =
                element<HTMLTableSectionElement>(
                    "itemQuantitiesTable"
                );

            const teamTable =
                element<HTMLTableSectionElement>(
                    "itemTeamQuantitiesTable"
                );

            // Individual Assets

            assetsTable.replaceChildren();

            if (details.assets.length === 0) {

                emptyTable(
                    assetsTable,
                    7,
                    "No individual assets registered."
                );

            } else {

                details.assets.forEach(asset => {

                    const row =
                        document.createElement("tr");

                    row.append(

                        createCell(asset.asset_code),

                        createCell(asset.barcode),

                        createCell(
                            formatText(asset.condition)
                        ),

                        createCell(
                            formatText(asset.status)
                        ),

                        createCell(
                            asset.branch_name || "Unassigned"
                        ),

                        createCell(
                            asset.location_name || "Unassigned"
                        ),

                        createCell(
                            asset.team_name || "Unassigned"
                        )
                    );

                    assetsTable.appendChild(row);
                });
            }

            // Quantity Inventory

            quantitiesTable.replaceChildren();

            if (details.quantities.length === 0) {

                emptyTable(
                    quantitiesTable,
                    4,
                    "No quantity stock recorded."
                );

            } else {

                details.quantities.forEach(stock => {

                    const row =
                        document.createElement("tr");

                    row.append(

                        createCell(
                            stock.branch_name || "Unassigned"
                        ),

                        createCell(stock.location_name),

                        createCell(stock.quantity),

                        createCell(item.unit)
                    );

                    quantitiesTable.appendChild(row);
                });
            }

            // Team-Held Quantities

            teamTable.replaceChildren();

            if (details.teamQuantities.length === 0) {

                emptyTable(
                    teamTable,
                    4,
                    "No quantities assigned to teams."
                );

            } else {

                details.teamQuantities.forEach(stock => {

                    const row =
                        document.createElement("tr");

                    row.append(

                        createCell(stock.team_name),

                        createCell(stock.location_name),

                        createCell(stock.quantity),

                        createCell(item.unit)
                    );

                    teamTable.appendChild(row);
                });
            }

            if (!viewModal.open) {
                viewModal.showModal();
            }

        } catch (error) {

            console.error(error);

            showToast(errorMessage(error));
        }
    }

    // ========================================
    // STOCK ITEM DROPDOWN
    // ========================================

    function updateStockDropdown(): void {

        const dropdown =
            document.getElementById(
                "stockItem"
            ) as HTMLSelectElement | null;

        if (!dropdown) {
            return;
        }

        const previousValue = dropdown.value;

        dropdown.replaceChildren();

        dropdown.add(
            new Option("Select Item", "")
        );

        items
            .filter(item => item.is_active === 1)
            .forEach(item => {

                dropdown.add(
                    new Option(
                        `${item.item_code} - ${item.item_name}`,
                        String(item.id)
                    )
                );
            });

        if (
            Array.from(dropdown.options).some(
                option =>
                    option.value === previousValue
            )
        ) {

            dropdown.value = previousValue;
        }
    }

    // ========================================
    // MODAL EVENTS
    // ========================================

    addButton.addEventListener("click", () => {

        void openItemForm();
    });

    function closeForm(): void {

        if (saving) {
            return;
        }

        modal.close();
        form.reset();

        editingId = null;
    }

    element<HTMLButtonElement>(
        "closeItemModal"
    ).addEventListener("click", closeForm);

    element<HTMLButtonElement>(
        "cancelItem"
    ).addEventListener("click", closeForm);

    element<HTMLButtonElement>(
        "closeViewItem"
    ).addEventListener("click", () => {

        viewModal.close();
    });

    element<HTMLButtonElement>(
        "closeItemDetails"
    ).addEventListener("click", () => {

        viewModal.close();
    });

    modal.addEventListener("cancel", event => {

        if (saving) {
            event.preventDefault();
        }
    });

    // ========================================
    // SEARCH AND FILTERS
    // ========================================

    search.addEventListener(
        "input",
        renderItems
    );

    categoryFilter.addEventListener("change", () => {
        if (!mobileFilters.matches) applyFilters();
    });

    trackingFilter.addEventListener(
        "change",
        renderItems
    );

    statusFilter.addEventListener("change", () => {
        if (!mobileFilters.matches) applyFilters();
    });

    // ========================================
    // REFRESH EVENTS
    // ========================================

    document.addEventListener(
        "items:refresh",
        () => {
            void loadItems();
        }
    );

    document.querySelectorAll<HTMLElement>(
        '[data-page="inventory"]'
    ).forEach(button => {

        button.addEventListener("click", () => {

            void loadItems();
        });
    });

    // ========================================
    // INITIALIZATION
    // ========================================

    grid.dataset.initialized = "true";

    void loadItems();

    console.log(
        "Inventory Management initialized successfully."
    );
}