import { loadTanks, loadCargo, loadShip } from "./data.js";
import { LoadingPlan } from "./models.js";
import { readStored, writeStored } from "./storage.js";

// Paths are relative to the HTML page (pages/planner.html), not to this script
const TANKS_URL = "../data/tanks.json";
const CARGO_URL = "../data/cargo.json";
const SHIP_URL = "../data/ship.json";
const PLANS_KEY = "aframax-loading-planner.plans";

let tanks = [];
let cargoTypes = [];
let ship = null;
let plans = [];               // working copies: what is on the screen
const savedPlans = new Map(); // plan id -> last saved state: what is in localStorage
let activePlan = null;

const tankGrid = document.getElementById("tank-grid");
const planSelect = document.getElementById("plan-select");
const planStatus = document.getElementById("plan-status");
const savePlanBtn = document.getElementById("save-plan-btn");
const deletePlanBtn = document.getElementById("delete-plan-btn");
const planList = document.getElementById("plan-list");
const planSort = document.getElementById("plan-sort");

const resultFields = {
    mass: document.getElementById("result-mass"),
    displacement: document.getElementById("result-displacement"),
    draft: document.getElementById("result-draft"),
    gm: document.getElementById("result-gm")
};
const resultStatus = document.getElementById("result-status");

const newPlanDialog = document.getElementById("new-plan-dialog");
const newPlanForm = document.getElementById("new-plan-form");
const newPlanMessage = document.getElementById("new-plan-message");

const tankDialog = document.getElementById("tank-dialog");
const tankForm = document.getElementById("tank-form");
const tankMessage = document.getElementById("tank-message");
const tankIdInput = document.getElementById("tank-id");
const quantityInput = document.getElementById("quantity");
const fillInput = document.getElementById("fill-level");
const fillOutput = document.getElementById("fill-output");

// Sort functions for the list of loaded tanks
const loadSorters = {
    tank: (a, b) => a.tank.id - b.tank.id,
    volume: (a, b) => b.volume - a.volume,
    cargo: (a, b) => a.cargo.name.localeCompare(b.cargo.name) || a.tank.id - b.tank.id
};

/* ---------- Helpers ---------- */

function setMessage(element, text, type = "") {
    const changed = element.textContent !== text;

    element.classList.remove("error", "success");

    if (type) {
        element.classList.add(type);
    }

    // jQuery: new text fades in. fadeTo changes only the opacity, so nothing jumps.
    // Unchanged text is left alone, otherwise the status line would flicker on every redraw.
    if (changed) {
        $(element).stop(true).css("opacity", 0).text(text).fadeTo(250, 1);
    }
}

function formatNumber(value, decimals = 0) {
    return value.toLocaleString("en-GB", {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals
    });
}

function isTankAvailable(tank) {
    return activePlan !== null && !(tank.isSlop() && !activePlan.includeSlop);
}

function getDialogTank() {
    return tanks.find(tank => tank.id === Number(tankIdInput.value));
}

// A plan has unsaved changes if it was never saved or differs from its saved state
function isDirty(plan) {
    return (
        !savedPlans.has(plan.id) ||
        JSON.stringify(plan) !== JSON.stringify(savedPlans.get(plan.id))
    );
}

/* ---------- Tank map ---------- */

function createTankCell(tank) {
    const cell = document.createElement("div");
    cell.className = "tank";
    cell.dataset.tankId = tank.id;
    cell.tabIndex = 0;
    cell.setAttribute("role", "button");
    cell.setAttribute("aria-label", `${tank.name}, capacity ${tank.capacity} cubic metres`);

    // Position in the grid comes straight from the JSON data
    cell.style.gridColumn = tank.col;
    cell.style.gridRow = tank.row;

    const name = document.createElement("span");
    name.className = "tank-name";
    name.textContent = tank.short;

    const fill = document.createElement("span");
    fill.className = "tank-fill";
    fill.textContent = "0%";

    cell.append(name, fill);
    return cell;
}

function renderTankGrid() {
    tankGrid.innerHTML = "";
    tanks.forEach(tank => tankGrid.appendChild(createTankCell(tank)));
}

// Updates fill level, colour and enabled state of every cell from the active plan
function refreshTankGrid() {
    tankGrid.querySelectorAll(".tank").forEach(cell => {
        const tank = tanks.find(t => t.id === Number(cell.dataset.tankId));
        const load = activePlan ? activePlan.getLoad(tank.id) : null;
        const cargo = load ? cargoTypes.find(c => c.id === load.cargoId) : null;
        const percent = load ? Math.round(tank.fillPercent(load.volume)) : 0;
        const available = isTankAvailable(tank);

        cell.style.setProperty("--fill", `${percent}%`);
        // An empty string removes the property, so the CSS fallback colour is used
        cell.style.setProperty("--tank-color", cargo ? cargo.color : "");
        cell.querySelector(".tank-fill").textContent = `${percent}%`;
        cell.classList.toggle("disabled", !available);
        cell.setAttribute("aria-disabled", String(!available));
    });
}

/* ---------- Results and list of loaded tanks ---------- */

function renderResults() {
    if (!activePlan) {
        Object.values(resultFields).forEach(field => {
            field.textContent = "–";
        });
        setMessage(resultStatus, "");
        return;
    }

    const result = activePlan.calculate(ship, tanks, cargoTypes);

    resultFields.mass.textContent = formatNumber(result.cargoMass);
    resultFields.displacement.textContent = formatNumber(result.displacement);
    resultFields.draft.textContent = formatNumber(result.draft, 2);
    resultFields.gm.textContent = formatNumber(result.gm, 2);

    if (result.overloaded) {
        setMessage(
            resultStatus,
            `Displacement exceeds the maximum of ${formatNumber(ship.maxDisplacement)} t. The ship is overloaded.`,
            "error"
        );
    } else if (result.gmTooLow) {
        setMessage(resultStatus, `GM is below the minimum of ${ship.minGM} m.`, "error");
    } else {
        setMessage(resultStatus, "Loading condition is within limits.", "success");
    }
}

function createLoadItem({ tank, cargo, volume }) {
    const item = document.createElement("li");

    const text = document.createElement("span");
    const percent = Math.round(tank.fillPercent(volume));
    text.textContent =
        `${tank.short}: ${cargo.name}, ${formatNumber(volume)} m³ (${percent}%), ${formatNumber(cargo.massOf(volume))} t`;

    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Remove";
    remove.dataset.tankId = tank.id;
    remove.setAttribute("aria-label", `Remove the load from ${tank.name}`);

    item.append(text, remove);
    return item;
}

function renderPlanList() {
    planList.innerHTML = "";

    if (!activePlan) {
        return;
    }

    const rows = activePlan.entries().map(entry => ({
        tank: tanks.find(t => t.id === entry.tankId),
        cargo: cargoTypes.find(c => c.id === entry.cargoId),
        volume: entry.volume
    }));

    rows.sort(loadSorters[planSort.value]);
    rows.forEach(row => planList.appendChild(createLoadItem(row)));
}

/* ---------- Plans ---------- */

function renderPlanSelect() {
    planSelect.innerHTML = "";

    const empty = document.createElement("option");
    empty.value = "";
    empty.textContent = "No plan selected";
    planSelect.appendChild(empty);

    // Newest loading date first (a sorted copy, the array itself keeps its order)
    const sorted = [...plans].sort(
        (a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name)
    );

    sorted.forEach(plan => {
        const option = document.createElement("option");
        option.value = plan.id;
        option.textContent = `${plan.name} (${plan.date})${isDirty(plan) ? " *" : ""}`;
        planSelect.appendChild(option);
    });

    planSelect.value = activePlan ? String(activePlan.id) : "";
}

// The buttons and the status line always reflect the state of the active plan
function updatePlanBar() {
    savePlanBtn.disabled = !activePlan || !isDirty(activePlan);
    deletePlanBtn.disabled = !activePlan;

    if (!activePlan) {
        setMessage(planStatus, "Create a new plan or select an existing one to start loading.");
    } else if (isDirty(activePlan)) {
        setMessage(planStatus, `Active plan: ${activePlan.name}, ${activePlan.date}. Unsaved changes.`);
    } else {
        setMessage(planStatus, `Active plan: ${activePlan.name}, ${activePlan.date}. All changes saved.`, "success");
    }
}

// Everything that depends on the plans is redrawn from one place
function refreshAll() {
    renderPlanSelect();
    updatePlanBar();
    refreshTankGrid();
    renderPlanList();
    renderResults();
}

function setActivePlan(plan) {
    activePlan = plan;
    refreshAll();
}

// Returns a warning text if something could not be restored, otherwise an empty string
function loadSavedPlans() {
    let stored = [];

    try {
        stored = readStored(PLANS_KEY);
    } catch (error) {
        console.error(error);
        return "Saved plans could not be read.";
    }

    let skipped = 0;

    stored.forEach(data => {
        try {
            const plan = LoadingPlan.fromJSON(data, tanks, cargoTypes);

            plans.push(plan);
            savedPlans.set(plan.id, plan.toJSON());
        } catch (error) {
            skipped += 1;
            console.warn(error);
        }
    });

    return skipped > 0 ? `${skipped} saved plan(s) could not be restored and were skipped.` : "";
}

function handleSavePlan() {
    if (!activePlan) {
        return;
    }

    const previous = savedPlans.get(activePlan.id);

    try {
        savedPlans.set(activePlan.id, activePlan.toJSON());
        writeStored(PLANS_KEY, [...savedPlans.values()]);
        refreshAll();
    } catch (error) {
        // Put the old saved state back, so the screen and the storage stay consistent
        if (previous) {
            savedPlans.set(activePlan.id, previous);
        } else {
            savedPlans.delete(activePlan.id);
        }

        setMessage(planStatus, "The plan could not be saved. Browser storage may be full or disabled.", "error");
        console.error(error);
    }
}

function handleDeletePlan() {
    if (!activePlan) {
        return;
    }

    if (!confirm(`Delete plan "${activePlan.name}"? This cannot be undone.`)) {
        return;
    }

    const doomed = activePlan;
    const previous = savedPlans.get(doomed.id);

    try {
        savedPlans.delete(doomed.id);
        writeStored(PLANS_KEY, [...savedPlans.values()]);
        plans = plans.filter(plan => plan !== doomed);
        setActivePlan(null);
    } catch (error) {
        if (previous) {
            savedPlans.set(doomed.id, previous);
        }

        setMessage(planStatus, "The plan could not be deleted. Browser storage may be disabled.", "error");
        console.error(error);
    }
}

function openNewPlanDialog() {
    newPlanForm.reset();
    setMessage(newPlanMessage, "");

    // The hidden field carries the id of the new plan
    document.getElementById("plan-id").value = Date.now();
    // "en-CA" formats the LOCAL date as YYYY-MM-DD (toISOString would use UTC)
    document.getElementById("loading-date").value = new Date().toLocaleDateString("en-CA");

    newPlanDialog.showModal();
}

function handleNewPlanSubmit(event) {
    event.preventDefault();
    const data = new FormData(newPlanForm);

    try {
        // The constructor validates the input and throws an Error if it is wrong
        const plan = new LoadingPlan({
            id: Number(data.get("planId")),
            name: data.get("planName"),
            date: data.get("loadingDate"),
            color: data.get("planColor"),
            includeSlop: data.has("includeSlop") // unchecked checkboxes are not in FormData
        });

        plans.push(plan);
        setActivePlan(plan);
        newPlanDialog.close();
    } catch (error) {
        setMessage(newPlanMessage, error.message, "error");
    }
}

/* ---------- Tank dialog ---------- */

// Quantity and slider only become usable after a cargo type has been chosen
function setAmountFieldsEnabled(enabled) {
    quantityInput.disabled = !enabled;
    fillInput.disabled = !enabled;

    if (!enabled) {
        quantityInput.value = "";
        fillInput.value = 0;
        fillOutput.textContent = "0";
    }
}

function syncSliderFromQuantity(tank) {
    const percent = tank.fillPercent(Number(quantityInput.value));

    fillInput.value = Math.min(Math.round(percent), 98);
    fillOutput.textContent = fillInput.value;
}

function syncQuantityFromSlider(tank) {
    quantityInput.value = Math.round((tank.capacity * Number(fillInput.value)) / 100);
    fillOutput.textContent = fillInput.value;
}

function openTankDialog(tankId) {
    const tank = tanks.find(t => t.id === tankId);

    if (!tank) {
        return;
    }
    if (!activePlan) {
        setMessage(planStatus, "Create or select a plan before loading tanks.", "error");
        return;
    }
    if (!isTankAvailable(tank)) {
        setMessage(planStatus, "Slop tanks are not included in this plan.", "error");
        return;
    }

    tankForm.reset(); // reset() also clears the hidden field, so it is filled in afterwards
    setMessage(tankMessage, "");
    tankIdInput.value = tank.id;
    quantityInput.max = Math.floor(tank.maxVolume);

    document.getElementById("tank-dialog-title").textContent = tank.name;
    document.getElementById("tank-capacity").textContent = tank.capacity;

    const load = activePlan.getLoad(tank.id);

    if (load) {
        tankForm.elements.cargo.value = load.cargoId;
        setAmountFieldsEnabled(true);
        quantityInput.value = load.volume;
        syncSliderFromQuantity(tank);
    } else {
        setAmountFieldsEnabled(false);
    }

    tankDialog.showModal();
}

function handleTankSubmit(event) {
    event.preventDefault();
    const data = new FormData(tankForm);
    const tank = getDialogTank();
    const cargo = cargoTypes.find(c => c.id === data.get("cargo"));

    try {
        if (!cargo) {
            throw new Error("Select a cargo type first.");
        }

        activePlan.setLoad(tank, cargo, Number(data.get("quantity")));
        tankDialog.close();
        refreshAll();
    } catch (error) {
        setMessage(tankMessage, error.message, "error");
    }
}

function handleTankClear() {
    activePlan.removeLoad(getDialogTank().id);
    tankDialog.close();
    refreshAll();
}

/* ---------- Events ---------- */

function setupEvents() {
    // One listener on the grid instead of 14 on the cells (event delegation)
    tankGrid.addEventListener("click", event => {
        const cell = event.target.closest(".tank");

        if (cell) {
            openTankDialog(Number(cell.dataset.tankId));
        }
    });

    // Keyboard access: Enter or Space opens the dialog, like a real button
    tankGrid.addEventListener("keydown", event => {
        const cell = event.target.closest(".tank");

        if (cell && (event.key === "Enter" || event.key === " ")) {
            event.preventDefault();
            openTankDialog(Number(cell.dataset.tankId));
        }
    });

    // Plan bar and new plan dialog
    document.getElementById("new-plan-btn").addEventListener("click", openNewPlanDialog);
    document.getElementById("new-plan-cancel").addEventListener("click", () => newPlanDialog.close());
    newPlanForm.addEventListener("submit", handleNewPlanSubmit);
    savePlanBtn.addEventListener("click", handleSavePlan);
    deletePlanBtn.addEventListener("click", handleDeletePlan);

    planSelect.addEventListener("change", () => {
        const plan = plans.find(p => p.id === Number(planSelect.value)) ?? null;
        setActivePlan(plan);
    });

    // Warn before the page is closed or reloaded while there are unsaved changes
    window.addEventListener("beforeunload", event => {
        if (plans.some(isDirty)) {
            event.preventDefault();
        }
    });

    // List of loaded tanks: sorting and removing (delegation again)
    planSort.addEventListener("change", renderPlanList);

    planList.addEventListener("click", event => {
        const button = event.target.closest("button");

        if (button) {
            activePlan.removeLoad(Number(button.dataset.tankId));
            refreshAll();
        }
    });

    // Tank dialog
    document.getElementById("tank-cancel").addEventListener("click", () => tankDialog.close());
    document.getElementById("tank-clear").addEventListener("click", handleTankClear);
    tankForm.addEventListener("submit", handleTankSubmit);

    // Choosing a cargo type unlocks quantity and slider (the dependent field)
    tankForm.addEventListener("change", event => {
        if (event.target.name === "cargo") {
            setAmountFieldsEnabled(true);
            setMessage(tankMessage, "");
            quantityInput.focus();
        }
    });

    // Quantity and slider always show the same amount
    tankForm.addEventListener("input", event => {
        const tank = getDialogTank();

        if (event.target === quantityInput) {
            syncSliderFromQuantity(tank);
        } else if (event.target === fillInput) {
            syncQuantityFromSlider(tank);
        }
    });
}

async function initPlannerPage() {
    try {
        // All three files are requested at the same time
        [tanks, cargoTypes, ship] = await Promise.all([
            loadTanks(TANKS_URL),
            loadCargo(CARGO_URL),
            loadShip(SHIP_URL)
        ]);

        const warning = loadSavedPlans();

        renderTankGrid();
        refreshAll();
        setupEvents();

        if (warning) {
            setMessage(planStatus, warning, "error");
        }
    } catch (error) {
        setMessage(planStatus, "Ship data could not be loaded. Please try again later.", "error");
        console.error(error);
    }
}

initPlannerPage();