import { showToast } from "./utils.js";
const API_URL = "/api/branches";
let branches = [];
let editingId = null;
let selectedBranch = null;
// Get required HTML element
function element(id) {
    const el = document.getElementById(id);
    if (!el) {
        throw new Error(`Missing element: ${id}`);
    }
    return el;
}
// API request
async function request(url, options) {
    const response = await fetch(url, options);
    if (!response.headers.get("content-type")
        ?.includes("application/json")) {
        throw new Error("Invalid server response.");
    }
    const data = await response.json();
    if (!response.ok) {
        throw new Error(data.message || "Request failed.");
    }
    return data;
}
// Create table cell
function createCell(value) {
    const cell = document.createElement("td");
    cell.textContent = String(value);
    return cell;
}
// Create action button
function createButton(label, handler) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.className = "branch-action-button";
    button.addEventListener("click", handler);
    return button;
}
// Empty table message
function emptyTable(table, columns, message) {
    table.replaceChildren();
    const row = document.createElement("tr");
    const cell = createCell(message);
    cell.colSpan = columns;
    cell.className = "empty-state";
    row.appendChild(cell);
    table.appendChild(row);
}
// Initialize Branch Management
export function initBranches() {
    const table = element("branchesTable");
    if (table.dataset.initialized === "true") {
        return;
    }
    const search = element("branchSearch");
    const modal = element("branchModal");
    const viewModal = element("viewBranchModal");
    const statusModal = element("branchStatusModal");
    const form = element("branchForm");
    const codeInput = element("branchCode");
    const nameInput = element("branchName");
    const addressInput = element("branchAddress");
    const saveButton = element("saveBranchButton");
    const confirmButton = element("confirmBranchStatus");
    // Load branches
    async function loadBranches() {
        try {
            branches = await request(API_URL);
            renderBranches();
        }
        catch (error) {
            console.error(error);
            emptyTable(table, 7, "Unable to load branches.");
            showToast("Failed to retrieve branches.");
        }
    }
    // Render branch table
    function renderBranches() {
        const keyword = search.value.trim().toLowerCase();
        const filtered = branches.filter(branch => {
            const text = [
                branch.branch_code,
                branch.branch_name,
                branch.address,
                branch.admin_user_id,
                branch.is_active ? "Active" : "Inactive"
            ].join(" ").toLowerCase();
            return text.includes(keyword);
        });
        table.replaceChildren();
        if (filtered.length === 0) {
            emptyTable(table, 7, "No branches found.");
            return;
        }
        for (const branch of filtered) {
            const row = document.createElement("tr");
            row.appendChild(createCell(branch.branch_code));
            row.appendChild(createCell(branch.branch_name));
            row.appendChild(createCell(branch.admin_user_id || "Unassigned"));
            row.appendChild(createCell(branch.total_teams ?? 0));
            row.appendChild(createCell(branch.total_locations ?? 0));
            // Branch status
            const statusCell = document.createElement("td");
            const status = document.createElement("span");
            status.className = branch.is_active
                ? "branch-status active"
                : "branch-status inactive";
            status.textContent = branch.is_active
                ? "Active"
                : "Inactive";
            statusCell.appendChild(status);
            row.appendChild(statusCell);
            // Action buttons
            const actions = document.createElement("td");
            const wrapper = document.createElement("div");
            wrapper.className = "branch-actions";
            wrapper.appendChild(createButton("View", () => {
                void viewBranch(branch.id);
            }));
            wrapper.appendChild(createButton("Edit", () => {
                editBranch(branch);
            }));
            wrapper.appendChild(createButton(branch.is_active ? "Deactivate" : "Activate", () => openStatusModal(branch)));
            actions.appendChild(wrapper);
            row.appendChild(actions);
            table.appendChild(row);
        }
    }
    // Open Add Branch modal
    function addBranch() {
        editingId = null;
        form.reset();
        element("branchModalTitle").textContent = "Add Branch";
        saveButton.textContent = "Save Branch";
        modal.showModal();
    }
    // Open Edit Branch modal
    function editBranch(branch) {
        editingId = branch.id;
        codeInput.value = branch.branch_code;
        nameInput.value = branch.branch_name;
        addressInput.value = branch.address || "";
        element("branchModalTitle").textContent = "Edit Branch";
        saveButton.textContent = "Save Changes";
        modal.showModal();
    }
    // Save branch
    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const payload = {
            branch_code: codeInput.value.trim().toUpperCase(),
            branch_name: nameInput.value.trim(),
            address: addressInput.value.trim()
        };
        if (!payload.branch_code || !payload.branch_name) {
            showToast("Please complete all required fields.");
            return;
        }
        const url = editingId === null
            ? API_URL
            : `${API_URL}/${editingId}`;
        const method = editingId === null
            ? "POST"
            : "PUT";
        const originalLabel = saveButton.textContent;
        saveButton.disabled = true;
        saveButton.textContent = "Saving...";
        try {
            const result = await request(url, {
                method,
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify(payload)
            });
            showToast(result.message);
            modal.close();
            await loadBranches();
        }
        catch (error) {
            showToast(error instanceof Error
                ? error.message
                : "Failed to save branch.");
        }
        finally {
            saveButton.disabled = false;
            saveButton.textContent = originalLabel;
        }
    });
    // View branch details
    async function viewBranch(id) {
        try {
            const data = await request(`${API_URL}/${id}`);
            const branch = data.branch;
            element("viewBranchCode").textContent =
                branch.branch_code;
            element("viewBranchName").textContent =
                branch.branch_name;
            element("viewBranchAddress").textContent =
                branch.address || "Not specified";
            element("viewBranchAdmin").textContent =
                branch.admin_user_id || "Unassigned";
            element("viewBranchStatus").textContent =
                branch.is_active ? "Active" : "Inactive";
            const teamsTable = element("branchTeamsTable");
            teamsTable.replaceChildren();
            if (data.teams.length === 0) {
                emptyTable(teamsTable, 2, "No assigned teams.");
            }
            else {
                for (const team of data.teams) {
                    const row = document.createElement("tr");
                    row.appendChild(createCell(team.team_name));
                    row.appendChild(createCell(team.leader_user_id || "Unassigned"));
                    teamsTable.appendChild(row);
                }
            }
            const locationsTable = element("branchLocationsTable");
            locationsTable.replaceChildren();
            if (data.locations.length === 0) {
                emptyTable(locationsTable, 2, "No assigned locations.");
            }
            else {
                for (const location of data.locations) {
                    const row = document.createElement("tr");
                    row.appendChild(createCell(location.location_name));
                    row.appendChild(createCell(location.description || "—"));
                    locationsTable.appendChild(row);
                }
            }
            viewModal.showModal();
        }
        catch (error) {
            showToast(error instanceof Error
                ? error.message
                : "Failed to retrieve branch details.");
        }
    }
    // Open status confirmation modal
    function openStatusModal(branch) {
        selectedBranch = branch;
        const action = branch.is_active
            ? "Deactivate"
            : "Activate";
        element("branchStatusTitle").textContent =
            `${action} Branch`;
        element("branchStatusMessage").textContent =
            `Are you sure you want to ${action.toLowerCase()} ` +
                `${branch.branch_name}?`;
        confirmButton.textContent = action;
        statusModal.showModal();
    }
    // Confirm status change
    confirmButton.addEventListener("click", async () => {
        if (!selectedBranch) {
            return;
        }
        const branch = selectedBranch;
        confirmButton.disabled = true;
        try {
            const result = await request(`${API_URL}/${branch.id}/status`, {
                method: "PATCH",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    is_active: branch.is_active ? 0 : 1
                })
            });
            showToast(result.message);
            statusModal.close();
            selectedBranch = null;
            await loadBranches();
        }
        catch (error) {
            showToast(error instanceof Error
                ? error.message
                : "Failed to update branch status.");
        }
        finally {
            confirmButton.disabled = false;
        }
    });
    // Search
    search.addEventListener("input", renderBranches);
    // Add Branch button
    element("addBranchButton")
        .addEventListener("click", addBranch);
    // Close Add/Edit modal
    element("closeBranchModal")
        .addEventListener("click", () => modal.close());
    element("cancelBranch")
        .addEventListener("click", () => modal.close());
    // Close View modal
    element("closeViewBranch")
        .addEventListener("click", () => viewModal.close());
    element("closeBranchDetails")
        .addEventListener("click", () => viewModal.close());
    // Close confirmation modal
    element("closeBranchStatus")
        .addEventListener("click", () => statusModal.close());
    element("cancelBranchStatus")
        .addEventListener("click", () => statusModal.close());
    // Prevent duplicate initialization
    table.dataset.initialized = "true";
    // Initial data loading
    void loadBranches();
}
