// ========================================
// BARCODE RESPONSE TYPES
// ========================================
import { initCameraScanner } from "./camera-scanner.js";
export type BarcodeAction =
    | "BORROW"
    | "ADD_ITEM"
    | "RETURN";

export interface BarcodeOptions {

    endpoint?: string;

    getTeamId?: () => number;

    onToolAction?: (
        action: BarcodeAction,
        result: BarcodeResponse
    ) => void;

}

export interface BarcodeStock {

    location_id: number;
    location_name: string;
    branch_id: number | null;
    branch_name: string | null;
    total_quantity: number;
    assigned_quantity: number;
    my_team_quantity?: number;
    available_quantity: number;
    stock_inconsistent: boolean;
}

export interface BarcodeItem {

    item_id: number;
    item_code: string;
    item_name: string;
    description: string | null;
    barcode: string;
    value_category: string;
    tracking_type: string;
    minimum_stock: number;
    is_active: number;
    unit: string;
}

export interface BarcodeResponse {

    success: boolean;
    message?: string;
    found?: boolean;
    barcode?: string;
    type?: string;
    tracking_type?: string;

    data?: BarcodeItem;

    total_quantity?: number;
    available_quantity?: number;

    my_team_quantity?: number;
    team?: {
        id: number;
        team_name: string;
        branch_id: number;
        branch_name: string;
    };

    stock?: BarcodeStock[];

    availability?: {
        available: boolean;
        reason: string;
    };
}

// ========================================
// BARCODE API REQUEST
// ========================================

export async function scanBarcode(
    barcode: string,
    signal?: AbortSignal,
    options: BarcodeOptions = {}
): Promise<BarcodeResponse> {

    const value = barcode.trim();

    if (!value) {

        throw new Error("Please enter a barcode.");
    }

    if (value.length > 200) {

        throw new Error("Barcode is too long.");
    }

    if (/[\x00-\x1F\x7F]/.test(value)) {
        throw new Error("Invalid barcode.");
    }

    const payload: { barcode: string; team_id?: number } = {
        barcode: value
    };

    if (options.getTeamId) {
        const teamId = options.getTeamId();
        if (!Number.isSafeInteger(teamId) || teamId <= 0) {
            throw new Error("Please select a team first.");
        }
        payload.team_id = teamId;
    }

    const response = await fetch(options.endpoint ?? "/api/barcode/scan", {

        method: "POST",

        headers: {
            "Content-Type": "application/json"
        },

        body: JSON.stringify(payload),

        signal
    });

    const result =
        await response.json() as BarcodeResponse;

    if (!response.ok || !result.success) {

        throw new Error(
            result.message ||
            "Unable to retrieve barcode information."
        );
    }

    return result;
}

// ========================================
// CREATE SAFE TEXT ELEMENT
// ========================================

function createElement(
    tag: string,
    className: string,
    content: string
): HTMLElement {

    const element = document.createElement(tag);

    element.className = className;

    element.textContent = content;

    return element;
}

// ========================================
// DISPLAY SCAN MESSAGE
// ========================================

function showMessage(
    container: HTMLElement,
    message: string,
    type: "loading" | "error" | "info"
) {

    container.hidden = false;

    container.replaceChildren();

    const element = createElement(
        "div",
        `barcode-message barcode-message-${type}`,
        message
    );

    container.appendChild(element);
}


// ========================================
// CREATE SIMPLE TOOL DETAIL
// ========================================

function createDetail(
    label: string,
    value: string
): HTMLElement {

    const row = document.createElement("div");

    row.className = "barcode-detail-row";

    row.appendChild(
        createElement(
            "span",
            "barcode-detail-label",
            label
        )
    );

    row.appendChild(
        createElement(
            "span",
            "barcode-detail-value",
            value
        )
    );

    return row;
}

// ========================================
// DISPLAY SIMPLIFIED BARCODE RESULT
// ========================================

function renderBarcodeResult(
    container: HTMLElement,
    result: BarcodeResponse
): void {

    container.replaceChildren();
    container.hidden = false;

    const item = result.data;

    if (!item) {

        showMessage(
            container,
            "No item information available.",
            "error"
        );

        return;
    }

    if (
        result.type !== "ITEM" ||
        result.tracking_type !== "QUANTITY"
    ) {

        showMessage(
            container,
            "Invalid tool barcode.",
            "error"
        );

        return;
    }

    // ====================================
    // TOOL IMAGE AND NAME
    // ====================================

    const heading = document.createElement("div");

    heading.className = "barcode-simple-heading";

    const imageContainer =
        document.createElement("div");

    imageContainer.className =
        "barcode-tool-image-container";

    const image = document.createElement("img");

    image.className = "barcode-tool-image";

    image.alt = item.item_name;

    image.hidden = true;

    const placeholder =
        document.createElement("div");

    placeholder.className =
        "barcode-image-placeholder";

    placeholder.innerHTML = `
        <svg width="48"
             height="48"
             viewBox="0 0 24 24"
             fill="none"
             stroke="currentColor"
             stroke-width="1.5"
             stroke-linecap="round"
             stroke-linejoin="round"
             aria-hidden="true">

            <rect x="3" y="3"
                  width="18" height="18"
                  rx="3"/>

            <circle cx="8.5"
                    cy="8.5"
                    r="1.5"/>

            <path d="m21 15-5-5L5 21"/>

        </svg>
        <span>No image available</span>
    `;

    image.addEventListener("load", () => {

        image.hidden = false;
        placeholder.hidden = true;

    });

    image.addEventListener("error", () => {

        image.hidden = true;
        placeholder.hidden = false;

    });

    imageContainer.append(
        image,
        placeholder
    );

    image.src =
        `/api/items/${item.item_id}/image`;

    heading.appendChild(imageContainer);

    heading.appendChild(
        createElement(
            "h2",
            "barcode-tool-name",
            item.item_name
        )
    );

    heading.appendChild(
        createElement(
            "p",
            "barcode-tool-subtitle",
            `${item.item_code} | ${
                item.value_category === "HIGH"
                    ? "High Value"
                    : "Low Value"
            }`
        )
    );

    container.appendChild(heading);

    // ====================================
    // SIMPLE TOOL DETAILS
    // ====================================

    const details = document.createElement("div");

    details.className = "barcode-simple-details";

    const stock = result.stock ?? [];

    const total = result.total_quantity ?? 0;

    const available =
        result.available_quantity ?? 0;

    const assigned = stock.reduce(
        (sum, location) =>
            sum + location.assigned_quantity,
        0
    );

    const status =
        item.is_active !== 1
            ? "Inactive"
            : result.availability?.available
                ? "Available"
                : "Unavailable";

    details.appendChild(
        createDetail(
            "Barcode",
            item.barcode
        )
    );

    if (result.team) {

        details.appendChild(
            createDetail(
                "Team",
                result.team.team_name
            )
        );

        details.appendChild(
            createDetail(
                "Branch",
                result.team.branch_name
            )
        );

    }

    const locations = stock.map(location =>
        result.team
            ? location.location_name
            : `${location.location_name} (${location.branch_name || "Unassigned"})`
    );

    details.appendChild(
        createDetail(
            "Location",
            [...new Set(locations)].join(", ") ||
            "No recorded location"
        )
    );

    details.appendChild(
        createDetail(
            "Status",
            status
        )
    );

    details.appendChild(
        createDetail(
            result.team
                ? "Branch Stock"
                : "Total Stock",
            `${total} ${item.unit}`
        )
    );

    details.appendChild(
        createDetail(
            "Available Stock",
            `${available} ${item.unit}`
        )
    );

    details.appendChild(
        createDetail(
            result.team
                ? "Assigned to My Team"
                : "Assigned to Teams",
            `${
                result.team
                    ? result.my_team_quantity ?? 0
                    : assigned
            } ${item.unit}`
        )
    );

    if (item.description?.trim()) {

        details.appendChild(
            createDetail(
                "Description",
                item.description
            )
        );

    }

    container.appendChild(details);

    // ====================================
    // INVENTORY VALIDATION WARNING
    // ====================================

    if (
        stock.some(
            location => location.stock_inconsistent
        )
    ) {

        container.appendChild(
            createElement(
                "p",
                "barcode-message barcode-message-error",
                "Inventory discrepancy detected. Contact the administrator."
            )
        );

    } else if (
        !result.availability?.available &&
        result.availability?.reason
    ) {

        container.appendChild(
            createElement(
                "p",
                "scanner-help",
                result.availability.reason
            )
        );

    }

}
// ========================================
// BARCODE TOOL ACTION CONTROLLER
// ========================================

function initBarcodeToolActions(
    options: BarcodeOptions
) {

    const container =
        document.getElementById("barcodeToolActions");

    const borrowButton =
        document.querySelector<HTMLButtonElement>(
            "#barcodeBorrowButton"
        );

    const addItemButton =
        document.querySelector<HTMLButtonElement>(
            "#barcodeAddItemButton"
        );

    const returnButton =
        document.querySelector<HTMLButtonElement>(
            "#barcodeReturnButton"
        );

    const status =
        document.getElementById("barcodeActionStatus");

    let selectedResult: BarcodeResponse | null = null;

    let selectedTeamId: number | null = null;

    // Hide actions and clear previous selection

    function reset(): void {

        selectedResult = null;

        selectedTeamId = null;

        if (container) {
            container.hidden = true;
        }

        if (borrowButton) {
            borrowButton.disabled = true;
        }

        if (addItemButton) {
            addItemButton.disabled = true;
        }

        if (returnButton) {
            returnButton.disabled = true;
        }

        if (status) {
            status.textContent = "";
        }

    }

    // Display actions after successful scanning

    function show(result: BarcodeResponse): void {

        reset();

        // Team Leader only

        if (!options.getTeamId ||
            !options.onToolAction) {
            return;
        }

        if (
            !container ||
            !borrowButton ||
            !addItemButton ||
            !returnButton ||
            !status
        ) {
            return;
        }

        const item = result.data;

        if (
            !result.success ||
            !result.found ||
            !item ||
            !result.team ||
            result.type !== "ITEM" ||
            result.tracking_type !== "QUANTITY"
        ) {
            return;
        }

        const teamId = options.getTeamId();

        if (
            !Number.isSafeInteger(teamId) ||
            teamId <= 0 ||
            result.team.id !== teamId
        ) {
            return;
        }

        selectedResult = result;

        selectedTeamId = teamId;

        container.hidden = false;

        const availableQuantity =
            result.available_quantity ?? 0;

        const teamQuantity =
            result.my_team_quantity ?? 0;

        const inconsistentStock =
            (result.stock ?? []).some(
                location => location.stock_inconsistent
            );

        // Prevent transactions on inconsistent stock

        if (inconsistentStock) {

            status.textContent =
                "Inventory discrepancy detected. Contact the administrator.";

            return;

        }

        const isActive = item.is_active === 1;

        // Borrow Tools

        borrowButton.disabled =
            !isActive ||
            availableQuantity <= 0;

        // Add existing storage items to My Tools

        addItemButton.disabled =
            !isActive ||
            availableQuantity <= 0;

        // Return tools already held by the team

        returnButton.disabled =
            teamQuantity <= 0;

        // Display availability message

        if (!isActive) {

            status.textContent =
                "This item is inactive.";

        } else if (
            availableQuantity <= 0 &&
            teamQuantity <= 0
        ) {

            status.textContent =
                "No available or team-held quantity.";

        } else {

            status.textContent = "";

        }

    }

    // Handle selected action

    function execute(action: BarcodeAction): void {

        if (
            !selectedResult ||
            !options.getTeamId ||
            !options.onToolAction
        ) {
            return;
        }

        // Prevent using results from another team

        if (options.getTeamId() !== selectedTeamId) {

            reset();

            return;

        }

        if (
            action === "BORROW" &&
            borrowButton?.disabled
        ) {
            return;
        }

        if (
            action === "ADD_ITEM" &&
            addItemButton?.disabled
        ) {
            return;
        }

        if (
            action === "RETURN" &&
            returnButton?.disabled
        ) {
            return;
        }

        const data = selectedResult;
        reset();
        document.querySelector<HTMLDialogElement>("#barcodeDetailsModal")?.close();
        options.onToolAction(action, data);

    }

    // Button events

    borrowButton?.addEventListener("click", () => {

        execute("BORROW");

    });

    addItemButton?.addEventListener("click", () => {

        execute("ADD_ITEM");

    });

    returnButton?.addEventListener("click", () => {

        execute("RETURN");

    });

    reset();

    return {
        show,
        reset
    };

}
// ========================================
// INITIALIZE BARCODE SCANNER
// ========================================

export async function initBarcode(options: BarcodeOptions = {}): Promise<void> {
    const container = document.getElementById("barcodeContainer");
    if (!container || container.dataset.initialized === "true") return;
    try {
        const response = await fetch("/barcode.html", { cache: "no-store" });
        if (!response.ok) throw new Error("Unable to load barcode interface.");
        container.innerHTML = await response.text();
    } catch (error) {
        container.textContent = "Failed to load barcode scanner.";
        console.error(error);
        return;
    }

    const form = container.querySelector<HTMLFormElement>("#barcodeForm");
    const input = container.querySelector<HTMLInputElement>("#barcodeInput");
    const findButton = container.querySelector<HTMLButtonElement>("#findBarcodeButton");
    const clearButton = container.querySelector<HTMLButtonElement>("#clearBarcodeButton");
    const stopButton = container.querySelector<HTMLButtonElement>("#stopCameraButton");
    const result = container.querySelector<HTMLElement>("#barcodeResult");
    const message = container.querySelector<HTMLElement>("#barcodeScanMessage");
    const modal = container.querySelector<HTMLDialogElement>("#barcodeDetailsModal");
    const closeButton = container.querySelector<HTMLButtonElement>("#closeBarcodeDetailsModal");
    const anotherButton = container.querySelector<HTMLButtonElement>("#scanAnotherBarcodeButton");
    if (!form || !input || !findButton || !clearButton || !result || !message || !modal || !closeButton || !anotherButton) {
        console.error("Barcode scanner or modal elements are missing.");
        return;
    }
    container.dataset.initialized = "true";
    let activeRequest: AbortController | null = null;
    const toolActions = initBarcodeToolActions(options);

    function resetScanner(clearInput = false): void {
        activeRequest?.abort();
        activeRequest = null;
        toolActions.reset();
        if (modal!.open) modal!.close();
        result!.replaceChildren();
        result!.hidden = true;
        message!.replaceChildren();
        message!.hidden = true;
        findButton!.disabled = false;
        findButton!.textContent = "Find Item";
        if (clearInput) input!.value = "";
    }

    input.addEventListener("input", () => resetScanner());
    clearButton.addEventListener("click", () => {
        resetScanner(true);
        input.focus();
    });
    document.getElementById("previewTeam")?.addEventListener("change", () => {
        stopButton?.click();
        resetScanner(true);
    });
    closeButton.addEventListener("click", () => resetScanner(true));
    anotherButton.addEventListener("click", () => {
        resetScanner(true);
        const start = container.querySelector<HTMLButtonElement>("#startCameraButton");
        const teamId = options.getTeamId?.();
        if (options.getTeamId && (!Number.isSafeInteger(teamId) || Number(teamId) <= 0)) {
            input.focus(); return;
        }
        if (start && !start.disabled) start.click();
        else input.focus();
    });
    modal.addEventListener("cancel", event => {
        event.preventDefault();
        resetScanner(true);
    });
    modal.addEventListener("click", event => {
        if (event.target !== modal) return;
        const bounds = modal.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) resetScanner(true);
    });

    form.addEventListener("submit", async event => {
        event.preventDefault();
        if (activeRequest || modal.open) return;
        resetScanner();
        const barcode = input.value.trim();
        if (!barcode) {
            showMessage(message, "Please enter or scan a barcode.", "error");
            input.focus();
            return;
        }
        const controller = new AbortController();
        activeRequest = controller;
        const teamId = options.getTeamId?.();
        findButton.disabled = true;
        findButton.textContent = "Searching...";
        showMessage(message, "Searching inventory...", "loading");
        try {
            const data = await scanBarcode(barcode, controller.signal, options);
            if (controller.signal.aborted || activeRequest !== controller) return;
            if (options.getTeamId && (options.getTeamId() !== teamId || data.team?.id !== teamId)) throw new Error("Team selection changed. Please scan again.");
            if (!data.found || !data.data) throw new Error(data.message || "No item information available.");
            if (data.type !== "ITEM" || data.tracking_type !== "QUANTITY") throw new Error("This barcode does not belong to a quantity-tracked item.");
            if (data.data.barcode !== barcode) throw new Error("Barcode does not match the registered tool. Please scan again.");
            stopButton?.click();
            renderBarcodeResult(result, data);
            toolActions.show(data);
            message.replaceChildren();
            message.hidden = true;
            modal.showModal();
            closeButton.focus();
        } catch (error) {
            if (controller.signal.aborted || activeRequest !== controller) return;
            toolActions.reset();
            result.hidden = true;
            showMessage(message, error instanceof Error ? error.message : "Barcode scanning failed.", "error");
        } finally {
            if (activeRequest === controller) {
                activeRequest = null;
                findButton.disabled = false;
                findButton.textContent = "Find Item";
            }
        }
    });

    document.querySelectorAll<HTMLElement>("[data-page]").forEach(button => {
        button.addEventListener("click", () => {
            if (button.dataset.page === "scanner") {
                requestAnimationFrame(() => { if (!modal.open) input.focus(); });
            } else {
                resetScanner(true);
                stopButton?.click();
            }
        });
    });
    initCameraScanner((detectedBarcode: string) => {
        if (activeRequest || modal.open) return;
        resetScanner();
        input.value = detectedBarcode;
        form.requestSubmit();
    });
}
