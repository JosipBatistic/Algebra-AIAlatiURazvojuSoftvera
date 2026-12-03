export class Tank {
    // Cargo tanks are never filled above 98% (expansion and safety margin)
    static MAX_FILL = 0.98;

    constructor({ id, name, short, type, side, col, row, capacity, vcg }) {
        if (!Number.isFinite(capacity) || capacity <= 0) {
            throw new Error(`Tank ${id}: capacity must be a positive number.`);
        }
        if (!["cargo", "slop"].includes(type)) {
            throw new Error(`Tank ${id}: unknown type "${type}".`);
        }
        if (!["Port", "Starboard"].includes(side)) {
            throw new Error(`Tank ${id}: unknown side "${side}".`);
        }

        this.id = id;
        this.name = name;
        this.short = short;
        this.type = type;
        this.side = side;
        this.col = col;
        this.row = row;
        this.capacity = capacity;
        this.vcg = vcg;

        Object.freeze(this);
    }

    get maxVolume() {
        return this.capacity * Tank.MAX_FILL;
    }

    isSlop() {
        return this.type === "slop";
    }

    fillPercent(volume) {
        return (volume / this.capacity) * 100;
    }
}

export class Cargo {
    constructor({ id, name, density, color }) {
        if (!Number.isFinite(density) || density <= 0) {
            throw new Error(`Cargo ${id}: density must be a positive number.`);
        }

        this.id = id;
        this.name = name;
        this.density = density; // t/m3
        this.color = color;

        Object.freeze(this);
    }

    // volume in m3 -> mass in tonnes
    massOf(volume) {
        return volume * this.density;
    }
}