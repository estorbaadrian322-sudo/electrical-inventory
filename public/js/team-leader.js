// Electrical Inventory System
// Team Leader frontend controller
import { showToast } from "./utils.js";
import { initBarcode } from "./barcode.js";
document.addEventListener("DOMContentLoaded", async () => {
    const sidebar = document.getElementById("sidebar");
    const menuToggle = document.getElementById("menuToggle");
    const pageTitle = document.getElementById("pageTitle");
    const pages = document.querySelectorAll(".page");
    const navLinks = document.querySelectorAll(".nav-link");
    const teamSelect = document.querySelector("#previewTeam");
    let previewTeams = [];
    const dashboardScanButton = document.querySelector("#dashboardScanButton");
    const teamModal = document.querySelector("#selectTeamModal");
    const changeTeamButton = document.querySelector("#changeScannerTeam");
    const teamStatus = document.getElementById("selectTeamStatus");
    let previousTeamValue = "";
    let selectionPending = false;
    let ready = false;
    if (dashboardScanButton)
        dashboardScanButton.disabled = true;
    if (changeTeamButton)
        changeTeamButton.disabled = true;
    function startDashboardCamera() {
        if (!document.getElementById("scanner")?.classList.contains("active") || !getSelectedTeam())
            return;
        const start = document.querySelector("#startCameraButton");
        if (start && !start.disabled) {
            start.click();
        }
        else {
            showToast("Camera unavailable. You can enter the barcode manually.");
            document.getElementById("barcodeInput")?.focus();
        }
    }
    function openTeamModal() {
        if (!ready || !teamModal || !teamSelect || teamModal.open)
            return;
        document.querySelector("#stopCameraButton")?.click();
        document.querySelector("#clearBarcodeButton")?.click();
        previousTeamValue = teamSelect.value;
        selectionPending = true;
        teamSelect.value = "";
        if (teamStatus) {
            teamStatus.hidden = previewTeams.length > 0;
            teamStatus.textContent = previewTeams.length ? "" : "No teams available. Refresh the dashboard to try again.";
        }
        teamModal.showModal();
        teamSelect.focus();
    }
    function cancelTeamSelection() {
        if (!selectionPending)
            return;
        selectionPending = false;
        if (teamSelect)
            teamSelect.value = previousTeamValue;
        if (teamModal?.open)
            teamModal.close();
    }
    dashboardScanButton?.addEventListener("click", openTeamModal);
    changeTeamButton?.addEventListener("click", openTeamModal);
    document.getElementById("closeSelectTeamModal")?.addEventListener("click", cancelTeamSelection);
    document.getElementById("cancelSelectTeam")?.addEventListener("click", cancelTeamSelection);
    teamModal?.addEventListener("cancel", event => {
        event.preventDefault();
        cancelTeamSelection();
    });
    teamModal?.addEventListener("close", cancelTeamSelection);
    // ========================================
    // GET SELECTED TEAM
    // ========================================
    function getSelectedTeam() {
        const teamId = Number(teamSelect?.value || 0);
        return previewTeams.find(team => team.id === teamId);
    }
    // ========================================
    // PAGE NAVIGATION
    // ========================================
    function showPage(pageId) {
        const target = document.getElementById(pageId);
        if (!target) {
            return;
        }
        if (pageId !== "scanner") {
            document.querySelector("#barcodeDetailsModal")?.close();
            document.querySelector("#stopCameraButton")?.click();
        }
        pages.forEach(page => {
            page.classList.remove("active");
        });
        target.classList.add("active");
        navLinks.forEach(link => {
            const active = link.dataset.page === pageId;
            link.classList.toggle("active", active);
            if (active && pageTitle) {
                pageTitle.textContent =
                    link.textContent?.trim() || "";
            }
        });
        const actionTitles = {
            borrow: "Borrow Tools",
            addItems: "Add Items",
            return: "Return Tools"
        };
        if (pageTitle && actionTitles[pageId]) {
            pageTitle.textContent = actionTitles[pageId];
        }
        sidebar?.classList.remove("open");
        window.scrollTo(0, 0);
    }
    document.querySelectorAll("[data-page]").forEach(button => {
        button.addEventListener("click", () => {
            const page = button.dataset.page;
            if (button.id === "dashboardScanButton")
                return;
            if (page === "scanner" && !getSelectedTeam()) {
                openTeamModal();
                return;
            }
            if (page)
                showPage(page);
        });
    });
    // ========================================
    // MOBILE SIDEBAR
    // ========================================
    menuToggle?.addEventListener("click", () => {
        sidebar?.classList.toggle("open");
    });
    document.addEventListener("click", event => {
        const target = event.target;
        if (sidebar?.classList.contains("open") &&
            !sidebar.contains(target) &&
            !menuToggle?.contains(target)) {
            sidebar.classList.remove("open");
        }
    });
    // ========================================
    // LOAD PREVIEW TEAMS
    // ========================================
    async function loadTeams() {
        if (!teamSelect) {
            console.error("Preview team selector was not found.");
            return;
        }
        teamSelect.disabled = true;
        try {
            const response = await fetch("/api/team-leader/teams", {
                cache: "no-store"
            });
            if (!response.ok) {
                throw new Error("Unable to retrieve teams.");
            }
            previewTeams =
                await response.json();
            teamSelect.replaceChildren(new Option("Select Team", ""));
            for (const team of previewTeams) {
                const option = new Option(`${team.team_name} - ${team.branch_name}`, String(team.id));
                teamSelect.appendChild(option);
            }
            if (previewTeams.length === 0) {
                showToast("No active teams are available.");
            }
        }
        catch (error) {
            previewTeams = [];
            teamSelect.replaceChildren(new Option("Select Team", ""));
            console.error("Team loading error:", error);
            showToast("Unable to load preview teams.");
        }
        finally {
            teamSelect.disabled = false;
        }
    }
    // ========================================
    // TEAM SELECTION
    // ========================================
    teamSelect?.addEventListener("change", () => {
        document.querySelector("#stopCameraButton")?.click();
        document.querySelector("#clearBarcodeButton")?.click();
        for (const prefix of ["borrow", "addItems", "return"]) {
            document.querySelector(`#${prefix}Form`)?.reset();
            document.querySelector(`#${prefix}Item`)
                ?.replaceChildren(new Option("Scan a tool first", ""));
            document.querySelector(`#${prefix}Location`)
                ?.replaceChildren(new Option("Select Location", ""));
            const quantity = document.querySelector(`#${prefix}Quantity`);
            if (quantity) {
                quantity.value = "";
                quantity.max = "0";
            }
            setText(`${prefix}AvailableQuantity`, "-");
        }
        const team = getSelectedTeam();
        if (!team)
            return;
        setText("scannerSelectedTeam", `${team.team_name} | ${team.branch_name}`);
        setText("headerTeamName", team.team_name);
        setText("headerLeaderName", team.leader_name || "Team Leader");
        setText("dashboardTeamName", team.team_name);
        setText("dashboardBranchName", team.branch_name);
        setText("dashboardLocationName", team.location_name || "Not assigned");
        setText("locationTeam", team.team_name);
        setText("locationBranch", team.branch_name);
        setText("locationName", team.location_name || "Not assigned");
        setText("profileTeam", team.team_name);
        setText("profileBranch", team.branch_name);
        setText("profileLocation", team.location_name || "Not assigned");
        setText("profileName", team.leader_name || "Team Leader");
        setText("profileUserId", team.leader_user_id || "-");
        if (selectionPending) {
            selectionPending = false;
            teamModal?.close();
            showPage("scanner");
            // Wait for the shared scanner's synchronous change handler.
            queueMicrotask(startDashboardCamera);
        }
    });
    // ========================================
    // HANDLE BARCODE TOOL ACTIONS
    // ========================================
    function handleToolAction(action, result) {
        const item = result.data;
        const team = getSelectedTeam();
        if (!team) {
            showToast("Please select a team first.");
            return;
        }
        if (!item ||
            !result.team ||
            result.team.id !== team.id) {
            showToast("Invalid tool information. Please scan again.");
            return;
        }
        if ((result.stock ?? []).some(stock => stock.stock_inconsistent)) {
            showToast("Inventory discrepancy detected.");
            return;
        }
        document.querySelector("#stopCameraButton")?.click();
        document.querySelector("#barcodeDetailsModal")?.close();
        switch (action) {
            case "BORROW":
                openBorrowForm(result, team);
                break;
            case "ADD_ITEM":
                openAddItemForm(result, team);
                break;
            case "RETURN":
                openReturnForm(result, team);
                break;
        }
    }
    // ========================================
    // SET INPUT VALUE
    // ========================================
    function setInputValue(id, value) {
        const element = document.querySelector(`#${id}`);
        if (element) {
            element.value = value;
        }
    }
    // ========================================
    // SET TEXT CONTENT
    // ========================================
    function setText(id, value) {
        const element = document.getElementById(id);
        if (element) {
            element.textContent = value;
        }
    }
    // ========================================
    // POPULATE TOOL DROPDOWN
    // ========================================
    function populateTool(selectId, result) {
        const select = document.querySelector(`#${selectId}`);
        const item = result.data;
        if (!select || !item) {
            return;
        }
        select.replaceChildren(new Option(`${item.item_name} - ${item.item_code}`, String(item.item_id), true, true));
    }
    // ========================================
    // POPULATE STORAGE LOCATIONS
    // ========================================
    function populateStorageLocations(selectId, result) {
        const select = document.querySelector(`#${selectId}`);
        if (!select) {
            return;
        }
        select.replaceChildren(new Option("Select Storage Location", ""));
        for (const stock of result.stock ?? []) {
            if (stock.branch_id !== result.team?.branch_id ||
                stock.stock_inconsistent ||
                stock.available_quantity <= 0) {
                continue;
            }
            const option = new Option(`${stock.location_name} (${stock.available_quantity} available)`, String(stock.location_id));
            option.dataset.available =
                String(stock.available_quantity);
            option.dataset.unit = result.data?.unit ?? "";
            select.appendChild(option);
        }
    }
    // ========================================
    // BORROW TOOLS
    // ========================================
    function openBorrowForm(result, team) {
        const item = result.data;
        if (!item ||
            item.is_active !== 1 ||
            (result.available_quantity ?? 0) <= 0) {
            showToast("No available quantity to borrow.");
            return;
        }
        document.querySelector("#borrowForm")?.reset();
        setInputValue("borrowBarcode", item.barcode);
        populateTool("borrowItem", result);
        populateStorageLocations("borrowLocation", result);
        setInputValue("borrowQuantity", "1");
        setInputValue("borrowTeamName", team.team_name);
        setInputValue("borrowTeamLeader", team.leader_name || "Not available");
        setInputValue("borrowTeamLocation", team.location_name || "Not assigned");
        setText("borrowAvailableQuantity", `${result.available_quantity ?? 0} ${item.unit}`);
        const quantity = document.querySelector("#borrowQuantity");
        if (quantity) {
            quantity.min = "1";
            quantity.step = "1";
            quantity.max =
                String(result.available_quantity ?? 0);
        }
        const storage = document.querySelector("#borrowLocation");
        if (storage && storage.options.length === 2)
            storage.selectedIndex = 1;
        storage?.dispatchEvent(new Event("change"));
        showPage("borrow");
    }
    // ========================================
    // ADD ITEMS TO MY TOOLS
    // ========================================
    function openAddItemForm(result, team) {
        const item = result.data;
        if (!item ||
            item.is_active !== 1 ||
            (result.available_quantity ?? 0) <= 0) {
            showToast("No available storage items.");
            return;
        }
        const page = document.getElementById("addItems");
        if (!page) {
            showToast("Add Items form is not yet installed.");
            return;
        }
        document.querySelector("#addItemsForm")?.reset();
        setInputValue("addItemsBarcode", item.barcode);
        populateTool("addItemsItem", result);
        populateStorageLocations("addItemsLocation", result);
        setInputValue("addItemsQuantity", "1");
        setInputValue("addItemsTeam", team.team_name);
        setInputValue("addItemsTeamLeader", team.leader_name || "Not available");
        setInputValue("addItemsTeamLocation", team.location_name || "Not assigned");
        setText("addItemsAvailableQuantity", `${result.available_quantity ?? 0} ${item.unit}`);
        const quantity = document.querySelector("#addItemsQuantity");
        if (quantity) {
            quantity.min = "1";
            quantity.step = "1";
            quantity.max =
                String(result.available_quantity ?? 0);
        }
        const storage = document.querySelector("#addItemsLocation");
        if (storage && storage.options.length === 2)
            storage.selectedIndex = 1;
        storage?.dispatchEvent(new Event("change"));
        showPage("addItems");
        if (pageTitle) {
            pageTitle.textContent = "Add Items";
        }
    }
    // ========================================
    // RETURN TOOLS
    // ========================================
    function openReturnForm(result, team) {
        const item = result.data;
        const teamQuantity = result.my_team_quantity ?? 0;
        if (!item || teamQuantity <= 0) {
            showToast("Your team has no quantity of this tool to return.");
            return;
        }
        document.querySelector("#returnForm")?.reset();
        setInputValue("returnBarcode", item.barcode);
        populateTool("returnItem", result);
        setInputValue("returnQuantity", "1");
        setInputValue("returnTeamName", team.team_name);
        setInputValue("returnTeamLeader", team.leader_name || "Not available");
        setInputValue("returnTeamLocation", team.location_name || "Not assigned");
        setText("returnAvailableQuantity", `${teamQuantity} ${item.unit}`);
        const quantity = document.querySelector("#returnQuantity");
        if (quantity) {
            quantity.min = "1";
            quantity.step = "1";
            quantity.max = String(teamQuantity);
        }
        const returnLocation = document.querySelector("#returnLocation");
        // Return destinations require the branch
        // storage location API.
        returnLocation?.replaceChildren(new Option("Select Return Location", ""));
        showPage("return");
    }
    // ========================================
    // VALIDATE QUANTITY BY STORAGE LOCATION
    // ========================================
    function bindLocationQuantity(locationId, quantityId) {
        const location = document.querySelector(`#${locationId}`);
        const quantity = document.querySelector(`#${quantityId}`);
        location?.addEventListener("change", () => {
            if (!quantity) {
                return;
            }
            const selected = location.selectedOptions[0];
            const available = Number(selected?.dataset.available || 0);
            quantity.max = String(available);
            const prefix = quantityId.replace(/Quantity$/, "");
            setText(`${prefix}AvailableQuantity`, available > 0
                ? `${available} ${selected?.dataset.unit ?? ""}`.trim()
                : "Select a storage location");
            if (available <= 0) {
                quantity.value = "";
            }
            else {
                const current = Number(quantity.value || 1);
                quantity.value = String(Math.min(Math.max(1, current), available));
            }
        });
    }
    bindLocationQuantity("borrowLocation", "borrowQuantity");
    bindLocationQuantity("addItemsLocation", "addItemsQuantity");
    // ========================================
    // INITIALIZE BARCODE SCANNER
    // ========================================
    async function initializeBarcode() {
        try {
            await initBarcode({
                endpoint: "/api/team-leader/barcode/scan",
                getTeamId: () => {
                    return Number(teamSelect?.value || 0);
                },
                onToolAction: handleToolAction
            });
            const container = document.getElementById("barcodeContainer");
            if (container?.dataset.initialized !== "true") {
                throw new Error("Barcode scanner initialization failed.");
            }
            console.log("Team Leader barcode scanner initialized.");
        }
        catch (error) {
            console.error("Barcode initialization error:", error);
            showToast("Unable to initialize barcode scanner.");
        }
    }
    // ========================================
    // TRANSACTION FORMS
    // ========================================
    [
        "borrowForm",
        "addItemsForm",
        "returnForm"
    ].forEach(id => {
        document.getElementById(id)
            ?.addEventListener("submit", event => {
            event.preventDefault();
            showToast("Database integration is pending.");
        });
    });
    // ========================================
    // REFRESH DASHBOARD
    // ========================================
    document.getElementById("refreshDashboard")
        ?.addEventListener("click", () => {
        window.location.reload();
    });
    // ========================================
    // INITIALIZE TEAM LEADER MODULES
    // ========================================
    await Promise.all([
        loadTeams(),
        initializeBarcode()
    ]);
    ready = true;
    if (dashboardScanButton)
        dashboardScanButton.disabled = false;
    if (changeTeamButton)
        changeTeamButton.disabled = false;
    console.log("Team Leader frontend initialized successfully.");
});
