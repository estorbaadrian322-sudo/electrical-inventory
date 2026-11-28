import { showToast } from "./utils.js";

// ========================================
// INTERFACES
// ========================================

interface Team {
    id: number;
    team_name: string;
    leader_user_id: string | null;
    branch_id: number | null;
    branch_name: string | null;
    location_id: number | null;
    location_name: string | null;
    individual_tools: number;
    quantity_tools: number;
}

interface Branch {
    id: number;
    branch_name: string;
    is_active: number;
}

interface Location {
    id: number;
    location_name: string;
}

interface IndividualTool {
    asset_code: string;
    item_name: string;
    value_category: string;
    condition: string;
    status: string;
    location_name: string | null;
}

interface QuantityTool {
    item_name: string;
    value_category: string;
    quantity: number;
    unit: string;
    location_name: string | null;
}

interface TeamDetails {
    team: Team;
    individualTools: IndividualTool[];
    quantityTools: QuantityTool[];
}

interface BranchDetails {
    locations: Location[];
}

interface ApiMessage {
    message: string;
}

// ========================================
// GLOBAL VARIABLES
// ========================================

const API_URL = "/api/teams";

let teams: Team[] = [];
let branches: Branch[] = [];

let editingId: number | null = null;
let selectedTeam: Team | null = null;

// ========================================
// HELPER FUNCTIONS
// ========================================

function element<T extends HTMLElement>(id: string): T {

    const target = document.getElementById(id);

    if (!target) {
        throw new Error(`Element not found: ${id}`);
    }

    return target as T;
}

async function request<T>(
    url: string,
    options?: RequestInit
): Promise<T> {

    const response = await fetch(url, options);

    const contentType =
        response.headers.get("content-type") || "";

    if (!contentType.includes("application/json")) {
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
    handler: () => void,
    className: string = "team-action-button"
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
    const cell = document.createElement("td");

    cell.colSpan = columns;
    cell.className = "empty-state";
    cell.textContent = message;

    row.appendChild(cell);
    table.appendChild(row);
}

function formatText(value: string): string {

    return value
        .toLowerCase()
        .replace(/_/g, " ")
        .replace(/\b\w/g, letter =>
            letter.toUpperCase()
        );
}

// ========================================
// INITIALIZE TEAM MANAGEMENT
// ========================================

export function initTeams(): void {

    const teamsTable =
        element<HTMLTableSectionElement>("teamsTable");

    if (teamsTable.dataset.initialized === "true") {
        return;
    }

    const teamSearch =
        element<HTMLInputElement>("teamSearch");

    const branchFilter =
        element<HTMLSelectElement>("teamBranchFilter");

    const addTeamButton =
        element<HTMLButtonElement>("addTeamButton");

    // Add and Edit Modal

    const teamModal =
        element<HTMLDialogElement>("teamModal");

    const teamModalTitle =
        element<HTMLElement>("teamModalTitle");

    const teamForm =
        element<HTMLFormElement>("teamForm");

    const teamName =
        element<HTMLInputElement>("teamName");

    const teamBranch =
        element<HTMLSelectElement>("teamBranch");

    const saveTeamButton =
        element<HTMLButtonElement>("saveTeamButton");

    // View Team Modal

    const viewTeamModal =
        element<HTMLDialogElement>("viewTeamModal");

    const individualToolsTable =
        element<HTMLTableSectionElement>(
            "teamIndividualToolsTable"
        );

    const quantityToolsTable =
        element<HTMLTableSectionElement>(
            "teamQuantityToolsTable"
        );

    // Assign Location Modal

    const teamLocationModal =
        element<HTMLDialogElement>("teamLocationModal");

    const teamLocationForm =
        element<HTMLFormElement>("teamLocationForm");

    const locationTeamName =
        element<HTMLInputElement>("locationTeamName");

    const teamLocation =
        element<HTMLSelectElement>("teamLocation");

    const saveTeamLocation =
        element<HTMLButtonElement>("saveTeamLocation");

    // Delete Team Modal

    const deleteTeamModal =
        element<HTMLDialogElement>("deleteTeamModal");

    const deleteTeamMessage =
        element<HTMLElement>("deleteTeamMessage");

    const confirmDeleteTeam =
        element<HTMLButtonElement>("confirmDeleteTeam");

    // ========================================
    // LOAD BRANCHES
    // ========================================

    async function loadBranches(): Promise<void> {

        branches = await request<Branch[]>(
            "/api/branches"
        );

        const previousFilter = branchFilter.value;

        branchFilter.replaceChildren(
            new Option("All Branches", "")
        );

        for (const branch of branches) {

            branchFilter.add(
                new Option(
                    branch.branch_name,
                    String(branch.id)
                )
            );
        }

        if (
            branches.some(
                branch =>
                    String(branch.id) === previousFilter
            )
        ) {
            branchFilter.value = previousFilter;
        }
    }

    function populateBranchDropdown(
        currentBranchId: number | null = null
    ): void {

        teamBranch.replaceChildren(
            new Option("Select Branch", "")
        );

        for (const branch of branches) {

            if (
                branch.is_active !== 1 &&
                branch.id !== currentBranchId
            ) {
                continue;
            }

            const label =
                branch.is_active === 1
                    ? branch.branch_name
                    : `${branch.branch_name} (Inactive)`;

            teamBranch.add(
                new Option(label, String(branch.id))
            );
        }
    }

    // ========================================
    // LOAD TEAMS
    // ========================================

    async function loadTeams(): Promise<void> {

        try {

            teams = await request<Team[]>(API_URL);

            renderTeams();

        } catch (error) {

            console.error(error);

            emptyTable(
                teamsTable,
                6,
                "Unable to load teams."
            );

            showToast(errorMessage(error));
        }
    }

    // ========================================
    // RENDER TEAM TABLE
    // ========================================

    function renderTeams(): void {

        const search =
            teamSearch.value.trim().toLowerCase();

        const branchId = branchFilter.value;

        const filteredTeams = teams.filter(team => {

            const matchesSearch = [
                team.team_name,
                team.branch_name,
                team.leader_user_id,
                team.location_name
            ].some(value =>
                String(value ?? "")
                    .toLowerCase()
                    .includes(search)
            );

            const matchesBranch =
                !branchId ||
                String(team.branch_id) === branchId;

            return matchesSearch && matchesBranch;
        });

        teamsTable.replaceChildren();

        if (filteredTeams.length === 0) {

            emptyTable(
                teamsTable,
                6,
                "No teams found."
            );

            return;
        }

        for (const team of filteredTeams) {

            const row = document.createElement("tr");

            row.appendChild(
                createCell(team.team_name)
            );

            row.appendChild(
                createCell(
                    team.branch_name || "Unassigned"
                )
            );

            row.appendChild(
                createCell(
                    team.leader_user_id || "Unassigned"
                )
            );

            row.appendChild(
                createCell(
                    team.location_name || "Unassigned"
                )
            );

            const toolCell =
                document.createElement("td");

            const individual =
                document.createElement("div");

            individual.textContent =
                `${team.individual_tools ?? 0} individual`;

            const quantity =
                document.createElement("small");

            quantity.textContent =
                `${team.quantity_tools ?? 0} quantity units`;

            toolCell.append(individual, quantity);

            row.appendChild(toolCell);

            const actionsCell =
                document.createElement("td");

            const actions =
                document.createElement("div");

            actions.className = "team-actions";

            actions.append(

                createButton("View", () => {
                    void viewTeam(team.id);
                }),

                createButton("Edit", () => {
                    void editTeam(team);
                }),

                createButton("Location", () => {
                    void openLocationModal(team);
                }),

                createButton("Delete", () => {
                    openDeleteModal(team);
                }, "team-action-button team-delete-button")

            );

            actionsCell.appendChild(actions);

            row.appendChild(actionsCell);

            teamsTable.appendChild(row);
        }
    }

    // ========================================
    // ADD TEAM
    // ========================================

    async function openAddTeam(): Promise<void> {

        try {

            await loadBranches();

            populateBranchDropdown();

            editingId = null;

            teamForm.reset();

            teamModalTitle.textContent = "Add Team";

            saveTeamButton.textContent = "Save Team";

            teamBranch.disabled = false;

            if (teamBranch.options.length <= 1) {

                showToast(
                    "Add an active branch before creating a team."
                );

                return;
            }

            teamModal.showModal();

            teamName.focus();

        } catch (error) {

            showToast(errorMessage(error));
        }
    }

    // ========================================
    // EDIT TEAM
    // ========================================

    async function editTeam(team: Team): Promise<void> {

        try {

            await loadBranches();

            populateBranchDropdown(team.branch_id);

            editingId = team.id;

            teamModalTitle.textContent = "Edit Team";

            saveTeamButton.textContent = "Save Changes";

            teamName.value = team.team_name;

            teamBranch.value =
                String(team.branch_id ?? "");

            // Branch reassignment is not supported yet.
            teamBranch.disabled = true;

            teamModal.showModal();

            teamName.focus();

        } catch (error) {

            showToast(errorMessage(error));
        }
    }

    // ========================================
    // SAVE TEAM
    // ========================================

    teamForm.addEventListener("submit", async event => {

        event.preventDefault();

        const name = teamName.value.trim();

        const branchId = Number(teamBranch.value);

        const isEditing = editingId !== null;

        if (!name) {

            showToast("Enter a team name.");

            return;
        }

        if (!isEditing && branchId <= 0) {

            showToast("Select a branch.");

            return;
        }

        saveTeamButton.disabled = true;

        saveTeamButton.textContent = "Saving...";

        try {

            const url = isEditing
                ? `${API_URL}/${editingId}`
                : API_URL;

            const body = isEditing
                ? {
                    team_name: name
                }
                : {
                    team_name: name,
                    branch_id: branchId
                };

            const result = await request<ApiMessage>(
                url,
                {
                    method: isEditing ? "PUT" : "POST",
                    headers: {
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify(body)
                }
            );

            showToast(result.message);

            teamModal.close();

            editingId = null;

            await loadTeams();

            notifyChanges();

        } catch (error) {

            showToast(errorMessage(error));

        } finally {

            saveTeamButton.disabled = false;

            saveTeamButton.textContent = isEditing
                ? "Save Changes"
                : "Save Team";
        }
    });

    // ========================================
    // VIEW TEAM DETAILS
    // ========================================

    async function viewTeam(id: number): Promise<void> {

        try {

            const data = await request<TeamDetails>(
                `${API_URL}/${id}`
            );

            const team = data.team;

            element("viewTeamName").textContent =
                team.team_name;

            element("viewTeamBranch").textContent =
                team.branch_name || "Unassigned";

            element("viewTeamLeader").textContent =
                team.leader_user_id || "Unassigned";

            element("viewTeamLocation").textContent =
                team.location_name || "Unassigned";

            renderIndividualTools(data.individualTools);

            renderQuantityTools(data.quantityTools);

            viewTeamModal.showModal();

        } catch (error) {

            showToast(errorMessage(error));
        }
    }

    // ========================================
    // INDIVIDUALLY TRACKED TOOLS
    // ========================================

    function renderIndividualTools(
        tools: IndividualTool[]
    ): void {

        individualToolsTable.replaceChildren();

        if (tools.length === 0) {

            emptyTable(
                individualToolsTable,
                6,
                "No assigned tools."
            );

            return;
        }

        for (const tool of tools) {

            const row = document.createElement("tr");

            row.append(

                createCell(tool.asset_code),

                createCell(tool.item_name),

                createCell(
                    formatText(tool.value_category)
                ),

                createCell(
                    formatText(tool.condition)
                ),

                createCell(
                    formatText(tool.status)
                ),

                createCell(
                    tool.location_name || "Unassigned"
                )

            );

            individualToolsTable.appendChild(row);
        }
    }

    // ========================================
    // QUANTITY-TRACKED TOOLS
    // ========================================

    function renderQuantityTools(
        tools: QuantityTool[]
    ): void {

        quantityToolsTable.replaceChildren();

        if (tools.length === 0) {

            emptyTable(
                quantityToolsTable,
                5,
                "No assigned items."
            );

            return;
        }

        for (const tool of tools) {

            const row = document.createElement("tr");

            row.append(

                createCell(tool.item_name),

                createCell(
                    formatText(tool.value_category)
                ),

                createCell(tool.quantity),

                createCell(tool.unit),

                createCell(
                    tool.location_name || "Unassigned"
                )

            );

            quantityToolsTable.appendChild(row);
        }
    }

    // ========================================
    // ASSIGN TEAM LOCATION
    // ========================================

    async function openLocationModal(
        team: Team
    ): Promise<void> {

        try {

            if (!team.branch_id) {

                showToast(
                    "This team does not have an assigned branch."
                );

                return;
            }

            const data = await request<BranchDetails>(
                `/api/branches/${team.branch_id}`
            );

            selectedTeam = team;

            locationTeamName.value = team.team_name;

            teamLocation.replaceChildren(
                new Option("Select Location", "")
            );

            for (const location of data.locations) {

                teamLocation.add(
                    new Option(
                        location.location_name,
                        String(location.id)
                    )
                );
            }

            if (data.locations.length === 0) {

                showToast(
                    "No locations are assigned to this branch."
                );

                return;
            }

            if (team.location_id) {

                teamLocation.value =
                    String(team.location_id);
            }

            teamLocationModal.showModal();

        } catch (error) {

            showToast(errorMessage(error));
        }
    }

    teamLocationForm.addEventListener(
        "submit",
        async event => {

            event.preventDefault();

            if (!selectedTeam) {
                return;
            }

            const locationId =
                Number(teamLocation.value);

            if (locationId <= 0) {

                showToast("Select a project location.");

                return;
            }

            saveTeamLocation.disabled = true;

            saveTeamLocation.textContent = "Assigning...";

            try {

                const result = await request<ApiMessage>(
                    `${API_URL}/${selectedTeam.id}/location`,
                    {
                        method: "PATCH",
                        headers: {
                            "Content-Type": "application/json"
                        },
                        body: JSON.stringify({
                            location_id: locationId
                        })
                    }
                );

                showToast(result.message);

                teamLocationModal.close();

                selectedTeam = null;

                await loadTeams();

                notifyChanges();

            } catch (error) {

                showToast(errorMessage(error));

            } finally {

                saveTeamLocation.disabled = false;

                saveTeamLocation.textContent =
                    "Assign Location";
            }
        }
    );

    // ========================================
    // DELETE TEAM
    // ========================================

    function openDeleteModal(team: Team): void {

        selectedTeam = team;

        deleteTeamMessage.textContent =
            `Are you sure you want to delete "${team.team_name}"?`;

        deleteTeamModal.showModal();
    }

    confirmDeleteTeam.addEventListener(
        "click",
        async () => {

            if (!selectedTeam) {
                return;
            }

            confirmDeleteTeam.disabled = true;

            confirmDeleteTeam.textContent = "Deleting...";

            try {

                const result = await request<ApiMessage>(
                    `${API_URL}/${selectedTeam.id}`,
                    {
                        method: "DELETE"
                    }
                );

                showToast(result.message);

                deleteTeamModal.close();

                selectedTeam = null;

                await loadTeams();

                notifyChanges();

            } catch (error) {

                showToast(errorMessage(error));

            } finally {

                confirmDeleteTeam.disabled = false;

                confirmDeleteTeam.textContent =
                    "Delete Team";
            }
        }
    );

    // ========================================
    // NOTIFY RELATED MODULES
    // ========================================

    function notifyChanges(): void {

        document.dispatchEvent(
            new CustomEvent("locations:refresh")
        );

        document.dispatchEvent(
            new CustomEvent("branches:refresh")
        );
    }

    // ========================================
    // SEARCH AND FILTER
    // ========================================

    teamSearch.addEventListener(
        "input",
        renderTeams
    );

    branchFilter.addEventListener(
        "change",
        renderTeams
    );

    // ========================================
    // MODAL EVENTS
    // ========================================

    addTeamButton.addEventListener("click", () => {
        void openAddTeam();
    });

    element("closeTeamModal").addEventListener(
        "click",
        () => teamModal.close()
    );

    element("cancelTeam").addEventListener(
        "click",
        () => teamModal.close()
    );

    element("closeViewTeam").addEventListener(
        "click",
        () => viewTeamModal.close()
    );

    element("closeTeamDetails").addEventListener(
        "click",
        () => viewTeamModal.close()
    );

    element("closeTeamLocation").addEventListener(
        "click",
        () => teamLocationModal.close()
    );

    element("cancelTeamLocation").addEventListener(
        "click",
        () => teamLocationModal.close()
    );

    element("closeDeleteTeam").addEventListener(
        "click",
        () => deleteTeamModal.close()
    );

    element("cancelDeleteTeam").addEventListener(
        "click",
        () => deleteTeamModal.close()
    );

    // ========================================
    // REFRESH TEAM DATA
    // ========================================

    async function refreshTeams(): Promise<void> {

        try {

            await loadBranches();

        } catch (error) {

            console.error(error);

            showToast("Unable to load branches.");
        }

        await loadTeams();
    }

    document.addEventListener(
        "teams:refresh",
        () => {
            void refreshTeams();
        }
    );

    document.querySelectorAll(
        '[data-page="teams"]'
    ).forEach(button => {

        button.addEventListener("click", () => {
            void refreshTeams();
        });
    });

    // ========================================
    // INITIAL LOAD
    // ========================================

    teamsTable.dataset.initialized = "true";

    void refreshTeams();

    console.log(
        "Team Management initialized successfully."
    );
}