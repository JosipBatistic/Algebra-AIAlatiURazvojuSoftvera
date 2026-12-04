import { Tank, Cargo, Ship } from "./models.js";

async function loadJSON(url) {
    const response = await fetch(url);

    if (!response.ok) {
        throw new Error(`Could not load ${url} (HTTP ${response.status}).`);
    }

    return response.json();
}

export async function loadTanks(url) {
    const data = await loadJSON(url);
    return data.map(item => new Tank(item));
}

export async function loadCargo(url) {
    const data = await loadJSON(url);
    return data.map(item => new Cargo(item));
}

export async function loadShip(url) {
    return new Ship(await loadJSON(url));
}