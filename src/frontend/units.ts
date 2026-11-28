
import { showToast } from "./utils.js";

interface InventoryUnit {
    id: number;
    name: string;
    abbreviation: string;
}

let units: InventoryUnit[] = [];
let editingId: number | null = null;

const API_URL = "/api/units";

export function initUnits(): void {

    const unitModal = document.getElementById(
        "addUnitModal"
    ) as HTMLDialogElement;

    const unitForm = document.getElementById(
        "addUnitForm"
    ) as HTMLFormElement;

    const unitName = document.getElementById(
        "unitName"
    ) as HTMLInputElement;

    const unitAbbreviation = document.getElementById(
        "unitAbbreviation"
    ) as HTMLInputElement;

    const unitsTable = document.getElementById(
        "unitsTable"
    ) as HTMLTableSectionElement;

    const itemUnit = document.getElementById(
        "itemUnit"
    ) as HTMLSelectElement;

    if (
        !unitModal || !unitForm || !unitName ||
        !unitAbbreviation || !unitsTable || !itemUnit
    ) {
        console.error("Unit management elements are missing.");
        return;
    }

    const modalTitle = unitModal.querySelector("h2");

    const saveButton = unitForm.querySelector(
        'button[type="submit"]'
    ) as HTMLButtonElement;

    // Retrieve units from SQLite
    async function loadUnits(): Promise<void> {

        try {
            const response = await fetch(API_URL);

            if (!response.ok) {
                throw new Error("Failed to retrieve units.");
            }

            units = await response.json();

            renderUnits();

        } catch (error) {
            console.error(error);
            showToast("Unable to load units.");
        }
    }

    // Open Add Unit modal
    document.getElementById("addUnitButton")
        ?.addEventListener("click", () => {

            editingId = null;

            unitForm.reset();

            if (modalTitle) {
                modalTitle.textContent = "Add Unit";
            }

            if (saveButton) {
                saveButton.textContent = "Save Unit";
            }

            unitModal.showModal();
        });

    // Close modal
    document.getElementById("closeUnitModal")
        ?.addEventListener("click", () => {
            unitModal.close();
        });

    document.getElementById("cancelUnit")
        ?.addEventListener("click", () => {
            unitModal.close();
        });

    // Close when clicking outside
    unitModal.addEventListener("click", event => {

        if (event.target === unitModal) {
            unitModal.close();
        }
    });

    // Display units
    function renderUnits(): void {

        const selectedUnit = itemUnit.value;

        unitsTable.replaceChildren();

        itemUnit.replaceChildren(
            new Option("Select Unit", "")
        );

        if (units.length === 0) {

            const row = unitsTable.insertRow();
            const cell = row.insertCell();

            cell.colSpan = 3;
            cell.className = "empty-state";
            cell.textContent = "No units available.";

            return;
        }

        units.forEach(unit => {

            const row = unitsTable.insertRow();

            row.insertCell().textContent = unit.name;

            row.insertCell().textContent =
                unit.abbreviation;

            const actions = row.insertCell();

            const actionGroup =
                document.createElement("div");

            actionGroup.className = "unit-actions";

            // Edit button
            const editButton =
                document.createElement("button");

            editButton.type = "button";
            editButton.className = "secondary-button";
            editButton.textContent = "Edit";

            editButton.addEventListener("click", () => {
                openEditModal(unit);
            });

            // Delete button
            const deleteButton =
                document.createElement("button");

            deleteButton.type = "button";
            deleteButton.className = "secondary-button";
            deleteButton.textContent = "Delete";

            deleteButton.addEventListener("click", () => {
                void deleteUnit(unit.id);
            });

            actionGroup.append(
                editButton,
                deleteButton
            );

            actions.appendChild(actionGroup);

            itemUnit.add(
                new Option(
                    `${unit.name} (${unit.abbreviation})`,
                    String(unit.id)
                )
            );
        });

        // Preserve selected unit
        if (units.some(unit =>
            String(unit.id) === selectedUnit
        )) {
            itemUnit.value = selectedUnit;
        }
    }

    // Open Edit Unit modal
    function openEditModal(unit: InventoryUnit): void {

        editingId = unit.id;

        unitName.value = unit.name;
        unitAbbreviation.value = unit.abbreviation;

        if (modalTitle) {
            modalTitle.textContent = "Edit Unit";
        }

        if (saveButton) {
            saveButton.textContent = "Update Unit";
        }

        unitModal.showModal();
    }

    // Save or update unit
    unitForm.addEventListener("submit", async event => {

        event.preventDefault();

        const name = unitName.value.trim();

        const abbreviation =
            unitAbbreviation.value.trim();

        if (!name || !abbreviation) {
            showToast("Please complete all fields.");
            return;
        }

        const isEditing = editingId !== null;

        const url = isEditing
            ? `${API_URL}/${editingId}`
            : API_URL;

        const method = isEditing ? "PUT" : "POST";

        if (saveButton) {
            saveButton.disabled = true;
            saveButton.textContent = "Saving...";
        }

        try {

            const response = await fetch(url, {
                method,
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    name,
                    abbreviation
                })
            });

            const result = await response.json();

            if (!response.ok) {
                throw new Error(
                    result.message || "Unable to save unit."
                );
            }

            unitForm.reset();
            unitModal.close();

            editingId = null;

            showToast(result.message);

            await loadUnits();

        } catch (error) {

            showToast(
                error instanceof Error
                    ? error.message
                    : "Unable to save unit."
            );

        } finally {

            if (saveButton) {
                saveButton.disabled = false;

                saveButton.textContent = isEditing
                    ? "Update Unit"
                    : "Save Unit";
            }
        }
    });

    // Delete unit
    async function deleteUnit(id: number): Promise<void> {

        if (!confirm("Are you sure you want to delete this unit?")) {
            return;
        }

        try {

            const response = await fetch(
                `${API_URL}/${id}`,
                {
                    method: "DELETE"
                }
            );

            const result = await response.json();

            if (!response.ok) {
                throw new Error(
                    result.message || "Unable to delete unit."
                );
            }

            showToast(result.message);

            await loadUnits();

        } catch (error) {

            showToast(
                error instanceof Error
                    ? error.message
                    : "Unable to delete unit."
            );
        }
    }

    // Initial database retrieval
    void loadUnits();

    console.log("Units module initialized.");
}
