import { loadTanks } from "./data.js";

// Path is relative to the HTML page (pages/ship.html), not to this script
const TANKS_URL = "../data/tanks.json";

let tanks = [];

// Current state of the controls
const filters = {
    search: "",
    type: "all",
    side: "all",
    sort: "id"
};

const sorters = {
    "id": (a, b) => a.id - b.id,
    "name": (a, b) => a.name.localeCompare(b.name, "en", { numeric: true }),
    "capacity-desc": (a, b) => b.capacity - a.capacity,
    "capacity-asc": (a, b) => a.capacity - b.capacity
};

function getVisibleTanks() {
    const query = filters.search.trim().toLowerCase();

    // filter() returns a new array, so sort() never reorders the original list
    return tanks
        .filter(tank => filters.type === "all" || tank.type === filters.type)
        .filter(tank => filters.side === "all" || tank.side === filters.side)
        .filter(tank => tank.name.toLowerCase().includes(query))
        .sort(sorters[filters.sort]);
}

function createTankRow(tank) {
    const row = document.createElement("tr");
    const values = [tank.id, tank.name, tank.side, tank.capacity];

    for (const value of values) {
        const cell = document.createElement("td");
        cell.textContent = value;
        row.appendChild(cell);
    }

    return row;
}

function createEmptyRow() {
    const row = document.createElement("tr");
    const cell = document.createElement("td");

    cell.colSpan = 4;
    cell.textContent = "No tanks match the current filters.";
    row.appendChild(cell);

    return row;
}

function renderTanksTable(tankList) {
    const body = document.getElementById("tanks-table-body");
    body.innerHTML = "";

    if (tankList.length === 0) {
        body.appendChild(createEmptyRow());
        return;
    }

    tankList.forEach(tank => body.appendChild(createTankRow(tank)));
}

function updateView() {
    const visible = getVisibleTanks();

    renderTanksTable(visible);
    document.getElementById("tanks-count").textContent =
        `Showing ${visible.length} of ${tanks.length} tanks`;
}

// Connects one control to one key in the filters object
function bindControl(id, eventName, key) {
    document.getElementById(id).addEventListener(eventName, event => {
        filters[key] = event.target.value;
        updateView();
    });
}

function setupControls() {
    bindControl("tank-search", "input", "search");
    bindControl("tank-type-filter", "change", "type");
    bindControl("tank-side-filter", "change", "side");
    bindControl("tank-sort", "change", "sort");
}

async function initShipPage() {
    const message = document.getElementById("tanks-message");

    try {
        tanks = await loadTanks(TANKS_URL);
        setupControls();
        updateView();
    } catch (error) {
        message.textContent = "Tank data could not be loaded. Please try again later.";
        message.classList.add("error");
        console.error(error);
    }
}

initShipPage();