// Electrical Inventory System
// Location Management Module
// Branch Integration
import { showToast } from "./utils.js";
// ========================================
// CONFIGURATION
// ========================================
const API_URL = "/api/locations";
const BRANCH_API = "/api/branches";
let locations = [];
let branches = [];
let editingId = null;
// ========================================
// HELPER FUNCTIONS
// ========================================
function element(id) {
    const target = document.getElementById(id);
    if (!target) {
        throw new Error(`Missing location element: ${id}`);
    }
    return target;
}
async function request(url, options) {
    const response = await fetch(url, options);
    if (!response.headers
        .get("content-type")
        ?.includes("application/json")) {
        throw new Error("Invalid server response.");
    }
    const data = await response.json();
    if (!response.ok) {
        throw new Error(data.message || "Request failed.");
    }
    return data;
}
function errorMessage(error) {
    return error instanceof Error
        ? error.message
        : "An unexpected error occurred.";
}
function createCell(value) {
    const cell = document.createElement("td");
    cell.textContent = String(value);
    return cell;
}
function createButton(label, className, handler) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.className = className;
    button.addEventListener("click", handler);
    return button;
}
function emptyTable(table, columns, message) {
    table.replaceChildren();
    const row = document.createElement("tr");
    const cell = createCell(message);
    cell.colSpan = columns;
    cell.className = "empty-state";
    row.appendChild(cell);
    table.appendChild(row);
}
function setText(id, value) {
    element(id).textContent = value;
}
function formatCategory(category) {
    if (category === "HIGH") {
        return "High Value";
    }
    if (category === "LOW") {
        return "Low Value";
    }
    return category;
}
function formatStatus(status) {
    return status
        .replace(/_/g, " ")
        .toLowerCase()
        .replace(/\b\w/g, character => character.toUpperCase());
}
function formatDate(value) {
    if (!value) {
        return "—";
    }
    const normalized = value.includes("T")
        ? value
        : value.replace(" ", "T") + "Z";
    const date = new Date(normalized);
    if (Number.isNaN(date.getTime())) {
        return value;
    }
    return date.toLocaleDateString("en-PH", {
        year: "numeric",
        month: "short",
        day: "numeric"
    });
}
// ========================================
// INITIALIZE LOCATION MANAGEMENT
// ========================================
export function initLocations() {
    const table = element("locationsTable");
    if (table.dataset.initialized === "true") {
        return;
    }
    const addButton = element("addLocationButton");
    const modal = element("addLocationModal");
    const viewModal = element("viewLocationModal");
    const form = element("addLocationForm");
    const nameInput = element("locationName");
    const branchSelect = element("locationBranch");
    const descriptionInput = element("locationDescription");
    const search = element("locationSearch");
    const branchFilter = element("locationBranchFilter");
    const modalTitle = element("locationModalTitle");
    const saveButton = element("saveLocationButton");
    const teamsTable = element("locationTeamsTable");
    const individualToolsTable = element("locationIndividualToolsTable");
    const quantityToolsTable = element("locationQuantityToolsTable");
    const teamToolsTable = element("locationTeamToolsTable");
    let saving = false;
    let opening = false;
    let refreshVersion = 0;
    const deletingIds = new Set();
    // ========================================
    // LOAD BRANCHES
    // ========================================
    async function loadBranches() {
        branches = await request(BRANCH_API);
        const previousValue = branchFilter.value;
        branchFilter.replaceChildren();
        branchFilter.add(new Option("All Branches", ""));
        branchFilter.add(new Option("Unassigned", "unassigned"));
        branches.forEach(branch => {
            const label = branch.is_active === 1
                ? branch.branch_name
                : `${branch.branch_name} (Inactive)`;
            branchFilter.add(new Option(label, String(branch.id)));
        });
        const exists = Array.from(branchFilter.options).some(option => option.value === previousValue);
        if (exists) {
            branchFilter.value = previousValue;
        }
    }
    // ========================================
    // POPULATE BRANCH DROPDOWN
    // ========================================
    function populateBranchDropdown(selectedBranchId = null) {
        branchSelect.replaceChildren();
        branchSelect.add(new Option("Select Branch", ""));
        branches.forEach(branch => {
            const isCurrent = branch.id === selectedBranchId;
            if (branch.is_active !== 1 && !isCurrent) {
                return;
            }
            const label = branch.is_active === 1
                ? branch.branch_name
                : `${branch.branch_name} (Inactive)`;
            branchSelect.add(new Option(label, String(branch.id)));
        });
        branchSelect.value =
            selectedBranchId === null
                ? ""
                : String(selectedBranchId);
    }
    // ========================================
    // LOAD LOCATIONS
    // ========================================
    async function loadLocations() {
        const version = ++refreshVersion;
        try {
            const data = await request(`${API_URL}/overview`);
            if (version !== refreshVersion) {
                return;
            }
            locations = data;
            renderLocations();
            updateLocationDropdowns();
        }
        catch (error) {
            if (version !== refreshVersion) {
                return;
            }
            console.error(error);
            locations = [];
            emptyTable(table, 6, "Unable to load locations.");
            updateLocationDropdowns();
            showToast(errorMessage(error));
        }
    }
    // ========================================
    // REFRESH LOCATION MANAGEMENT
    // ========================================
    async function refreshLocations() {
        try {
            await loadBranches();
        }
        catch (error) {
            console.error(error);
            showToast("Unable to load branches.");
        }
        await loadLocations();
    }
    // ========================================
    // NOTIFY OTHER MODULES
    // ========================================
    function notifyChanges() {
        document.dispatchEvent(new Event("teams:refresh"));
        document.dispatchEvent(new Event("branches:refresh"));
    }
    // ========================================
    // RENDER LOCATION TABLE
    // ========================================
    function renderLocations() {
        const keyword = search.value.trim().toLowerCase();
        const selectedBranch = branchFilter.value;
        const filtered = locations.filter(location => {
            const searchable = [
                location.name,
                location.description || "",
                location.branch_name || "Unassigned",
                ...location.teams.map(team => team.name),
                ...location.teams.map(team => team.leader || "Unassigned"),
                ...location.tools.map(tool => tool.name),
                ...location.teamTools.map(tool => tool.name)
            ].join(" ").toLowerCase();
            const matchesSearch = searchable.includes(keyword);
            let matchesBranch = true;
            if (selectedBranch === "unassigned") {
                matchesBranch =
                    location.branch_id === null;
            }
            else if (selectedBranch !== "") {
                matchesBranch =
                    String(location.branch_id) ===
                        selectedBranch;
            }
            return matchesSearch && matchesBranch;
        });
        table.replaceChildren();
        if (filtered.length === 0) {
            emptyTable(table, 6, keyword || selectedBranch
                ? "No matching locations found."
                : "No locations available.");
            return;
        }
        filtered.forEach(location => {
            const row = document.createElement("tr");
            const teamNames = location.teams
                .map(team => team.name)
                .join(", ");
            const leaders = location.teams
                .map(team => team.leader || "Unassigned")
                .join(", ");
            // Location Name
            row.appendChild(createCell(location.name));
            // Branch
            row.appendChild(createCell(location.branch_name || "Unassigned"));
            // Assigned Teams
            row.appendChild(createCell(teamNames || "Unassigned"));
            // Team Leaders
            row.appendChild(createCell(leaders || "Unassigned"));
            // Tool Summary
            const toolCell = document.createElement("td");
            const individualCount = document.createElement("div");
            individualCount.textContent =
                `${location.totalIndividualTools} individual`;
            toolCell.appendChild(individualCount);
            const quantitySummary = Object.entries(location.quantityByUnit);
            if (quantitySummary.length > 0) {
                quantitySummary.forEach(([unit, quantity]) => {
                    const detail = document.createElement("small");
                    detail.textContent =
                        `${quantity} ${unit}`;
                    toolCell.appendChild(detail);
                });
            }
            else {
                const detail = document.createElement("small");
                detail.textContent =
                    "No quantity stock";
                toolCell.appendChild(detail);
            }
            row.appendChild(toolCell);
            // Action Buttons
            const actionCell = document.createElement("td");
            const actions = document.createElement("div");
            actions.className = "location-actions";
            const viewButton = createButton("View", "location-action-button", () => viewLocation(location));
            const editButton = createButton("Edit", "location-action-button", () => {
                void openLocationForm(location);
            });
            const deleteButton = createButton("Delete", "location-delete-button", () => {
                void deleteLocation(location);
            });
            deleteButton.disabled =
                deletingIds.has(location.id);
            actions.append(viewButton, editButton, deleteButton);
            actionCell.appendChild(actions);
            row.appendChild(actionCell);
            table.appendChild(row);
        });
    }
    // ========================================
    // ADD / EDIT LOCATION
    // ========================================
    async function openLocationForm(location) {
        if (opening || saving || modal.open) {
            return;
        }
        opening = true;
        addButton.disabled = true;
        try {
            await loadBranches();
            const activeBranches = branches.filter(branch => branch.is_active === 1);
            if (activeBranches.length === 0 &&
                (!location || location.branch_id === null)) {
                showToast("Please create an active branch first.");
                return;
            }
            form.reset();
            editingId = location?.id ?? null;
            populateBranchDropdown(location?.branch_id ?? null);
            if (location) {
                modalTitle.textContent =
                    "Edit Location";
                saveButton.textContent =
                    "Save Changes";
                nameInput.value = location.name;
                descriptionInput.value =
                    location.description || "";
            }
            else {
                modalTitle.textContent =
                    "Add Location";
                saveButton.textContent =
                    "Save Location";
            }
            modal.showModal();
            nameInput.focus();
        }
        catch (error) {
            console.error(error);
            showToast(errorMessage(error));
        }
        finally {
            opening = false;
            addButton.disabled = false;
        }
    }
    // ========================================
    // VIEW LOCATION DETAILS
    // ========================================
    function viewLocation(location) {
        setText("viewLocationName", location.name);
        setText("viewLocationBranch", location.branch_name || "Unassigned");
        setText("viewLocationDescription", location.description || "No description");
        setText("viewLocationTeam", location.teams
            .map(team => team.name)
            .join(", ") || "Unassigned");
        setText("viewLocationLeader", location.teams
            .map(team => team.leader || "Unassigned")
            .join(", ") || "Unassigned");
        renderAssignedTeams(location.teams);
        renderIndividualTools(location.individualTools);
        renderQuantityTools(location.quantityTools);
        renderTeamTools(location.teamTools);
        if (!viewModal.open) {
            viewModal.showModal();
        }
    }
    // ========================================
    // ASSIGNED TEAMS TABLE
    // ========================================
    function renderAssignedTeams(teams) {
        teamsTable.replaceChildren();
        if (teams.length === 0) {
            emptyTable(teamsTable, 3, "No teams assigned.");
            return;
        }
        teams.forEach(team => {
            const row = document.createElement("tr");
            row.append(createCell(team.name), createCell(team.leader || "Unassigned"), createCell(formatDate(team.assigned_at)));
            teamsTable.appendChild(row);
        });
    }
    // ========================================
    // INDIVIDUALLY TRACKED TOOLS
    // ========================================
    function renderIndividualTools(tools) {
        individualToolsTable.replaceChildren();
        if (tools.length === 0) {
            emptyTable(individualToolsTable, 5, "No individual tools available.");
            return;
        }
        tools.forEach(tool => {
            const row = document.createElement("tr");
            row.append(createCell(tool.name), createCell(formatCategory(tool.category)), createCell(tool.quantity), createCell(tool.unit), createCell(formatStatus(tool.status)));
            individualToolsTable.appendChild(row);
        });
    }
    // ========================================
    // QUANTITY-TRACKED TOOLS
    // ========================================
    function renderQuantityTools(tools) {
        quantityToolsTable.replaceChildren();
        if (tools.length === 0) {
            emptyTable(quantityToolsTable, 4, "No quantity-tracked tools available.");
            return;
        }
        tools.forEach(tool => {
            const row = document.createElement("tr");
            row.append(createCell(tool.name), createCell(formatCategory(tool.category)), createCell(tool.quantity), createCell(tool.unit));
            quantityToolsTable.appendChild(row);
        });
    }
    // ========================================
    // TEAM-HELD QUANTITY TOOLS
    // ========================================
    function renderTeamTools(tools) {
        teamToolsTable.replaceChildren();
        if (tools.length === 0) {
            emptyTable(teamToolsTable, 5, "No team-held quantity tools.");
            return;
        }
        tools.forEach(tool => {
            const row = document.createElement("tr");
            row.append(createCell(tool.team_name), createCell(tool.name), createCell(formatCategory(tool.category)), createCell(tool.quantity), createCell(tool.unit));
            teamToolsTable.appendChild(row);
        });
    }
    // ========================================
    // SAVE LOCATION
    // ========================================
    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (saving) {
            return;
        }
        const name = nameInput.value.trim();
        const description = descriptionInput.value.trim();
        const branchId = Number(branchSelect.value);
        if (!name) {
            showToast("Please enter a location name.");
            return;
        }
        if (!Number.isSafeInteger(branchId) ||
            branchId <= 0) {
            showToast("Please select a branch.");
            return;
        }
        const isEditing = editingId !== null;
        const url = isEditing
            ? `${API_URL}/${editingId}`
            : API_URL;
        saving = true;
        saveButton.disabled = true;
        saveButton.textContent = "Saving...";
        try {
            const data = await request(url, {
                method: isEditing
                    ? "PUT"
                    : "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    name,
                    description,
                    branch_id: branchId
                })
            });
            modal.close();
            form.reset();
            editingId = null;
            await refreshLocations();
            notifyChanges();
            showToast(data.message ||
                "Location saved successfully.");
        }
        catch (error) {
            console.error(error);
            showToast(errorMessage(error));
        }
        finally {
            saving = false;
            saveButton.disabled = false;
            saveButton.textContent = isEditing
                ? "Save Changes"
                : "Save Location";
        }
    });
    // ========================================
    // DELETE LOCATION
    // ========================================
    async function deleteLocation(location) {
        if (deletingIds.has(location.id)) {
            return;
        }
        const confirmed = window.confirm(`Are you sure you want to delete "${location.name}"?`);
        if (!confirmed) {
            return;
        }
        deletingIds.add(location.id);
        renderLocations();
        try {
            const data = await request(`${API_URL}/${location.id}`, {
                method: "DELETE"
            });
            await refreshLocations();
            notifyChanges();
            showToast(data.message ||
                "Location deleted successfully.");
        }
        catch (error) {
            console.error(error);
            showToast(errorMessage(error));
        }
        finally {
            deletingIds.delete(location.id);
            renderLocations();
        }
    }
    // ========================================
    // UPDATE LOCATION DROPDOWNS
    // ========================================
    function updateLocationDropdowns() {
        const dropdowns = document.querySelectorAll("[data-location-select], #fromLocation, #toLocation");
        dropdowns.forEach(dropdown => {
            const previousValue = dropdown.value;
            dropdown.replaceChildren();
            dropdown.add(new Option("Select Location", ""));
            locations.forEach(location => {
                // Exclude locations without a branch.
                if (location.branch_id === null) {
                    return;
                }
                const label = location.branch_name
                    ? `${location.name} — ${location.branch_name}`
                    : location.name;
                dropdown.add(new Option(label, String(location.id)));
            });
            const exists = Array.from(dropdown.options).some(option => option.value === previousValue);
            if (exists) {
                dropdown.value = previousValue;
            }
        });
    }
    // ========================================
    // MODAL BUTTON EVENTS
    // ========================================
    addButton.addEventListener("click", () => {
        void openLocationForm();
    });
    function closeForm() {
        if (!saving) {
            modal.close();
            form.reset();
            editingId = null;
        }
    }
    element("closeLocationModal").addEventListener("click", closeForm);
    element("cancelLocation").addEventListener("click", closeForm);
    element("closeViewLocation").addEventListener("click", () => {
        viewModal.close();
    });
    element("closeLocationDetails").addEventListener("click", () => {
        viewModal.close();
    });
    modal.addEventListener("cancel", event => {
        if (saving) {
            event.preventDefault();
        }
    });
    // ========================================
    // SEARCH AND FILTER EVENTS
    // ========================================
    search.addEventListener("input", renderLocations);
    branchFilter.addEventListener("change", renderLocations);
    // ========================================
    // REFRESH EVENTS
    // ========================================
    document.addEventListener("locations:refresh", () => {
        void refreshLocations();
    });
    document.querySelectorAll('[data-page="locations"]').forEach(button => {
        button.addEventListener("click", () => {
            void refreshLocations();
        });
    });
    // ========================================
    // INITIALIZATION
    // ========================================
    table.dataset.initialized = "true";
    void refreshLocations();
    console.log("Location Management initialized successfully.");
}
