export class Tank {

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
        return (this.capacity * Tank.MAX_FILL_PERCENT) / 100;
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

export class LoadingPlan {
    // tankId -> { cargoId, volume }. Private: only the methods below can change it
    #loads = new Map();

    constructor({ id, name, date, color, includeSlop }) {
        if (typeof name !== "string" || name.trim().length < 3) {
            throw new Error("Plan name must have at least 3 characters.");
        }
        if (!date) {
            throw new Error("Loading date is required.");
        }

        this.id = id;
        this.name = name.trim();
        this.date = date;
        this.color = color;
        this.includeSlop = Boolean(includeSlop);
    }

    setLoad(tank, cargo, volume) {
        if (tank.isSlop() && !this.includeSlop) {
            throw new Error("Slop tanks are not included in this plan.");
        }
        if (!Number.isFinite(volume) || volume <= 0) {
            throw new Error("Quantity must be greater than zero.");
        }
        if (volume > tank.maxVolume) {
            throw new Error(
                `${tank.name} can hold at most ${Math.floor(tank.maxVolume)} m³ (${Tank.MAX_FILL_PERCENT}% of capacity).`
            );
        }

        this.#loads.set(tank.id, { cargoId: cargo.id, volume });
    }

    getLoad(tankId) {
        const load = this.#loads.get(tankId);
        return load ? { ...load } : null; // a copy, so callers cannot change the plan
    }

    removeLoad(tankId) {
        return this.#loads.delete(tankId);
    }

        // All loads as plain objects: { tankId, cargoId, volume }
    entries() {
        return [...this.#loads].map(([tankId, load]) => ({ tankId, ...load }));
    }

    calculate(ship, tanks, cargoTypes) {
        let cargoMass = 0;
        let cargoMoment = 0;

        for (const [tankId, load] of this.#loads) {
            const tank = tanks.find(t => t.id === tankId);
            const cargo = cargoTypes.find(c => c.id === load.cargoId);
            const mass = cargo.massOf(load.volume);

            cargoMass += mass;
            cargoMoment += mass * tank.vcg;
        }

        return ship.evaluate(cargoMass, cargoMoment);
    }

        // JSON.stringify() calls this method. Private fields are invisible to it,
    // so the loads have to be written out by hand.
    toJSON() {
        return {
            id: this.id,
            name: this.name,
            date: this.date,
            color: this.color,
            includeSlop: this.includeSlop,
            loads: this.entries().sort((a, b) => a.tankId - b.tankId)
        };
    }

    // Rebuilds a plan from stored data. JSON.parse only gives plain objects,
    // so every load goes through setLoad() again and is validated again.
    static fromJSON(data, tanks, cargoTypes) {
        const plan = new LoadingPlan(data);

        for (const load of data.loads ?? []) {
            const tank = tanks.find(t => t.id === load.tankId);
            const cargo = cargoTypes.find(c => c.id === load.cargoId);

            if (!tank || !cargo) {
                throw new Error(`Plan "${data.name}" refers to an unknown tank or cargo type.`);
            }

            plan.setLoad(tank, cargo, load.volume);
        }

        return plan;
    }
}

export class Ship {
    constructor({ lightship, otherDeadweight, minGM, hydrostatics }) {
        if (!Array.isArray(hydrostatics) || hydrostatics.length < 2) {
            throw new Error("The hydrostatic table needs at least two points.");
        }
        if (!Number.isFinite(lightship?.mass) || lightship.mass <= 0) {
            throw new Error("Lightship mass must be a positive number.");
        }

        this.lightship = lightship;
        this.otherDeadweight = otherDeadweight;
        this.minGM = minGM;
        // Sorted copy, so the order in the JSON file does not matter
        this.hydrostatics = Object.freeze(
            [...hydrostatics].sort((a, b) => a.displacement - b.displacement)
        );

        Object.freeze(this);
    }

    get maxDisplacement() {
        return this.hydrostatics[this.hydrostatics.length - 1].displacement;
    }

    // Linear interpolation of one column ("draft" or "km") at a given displacement.
    // Outside the table the nearest end value is used.
    #interpolate(displacement, key) {
        const table = this.hydrostatics;
        const last = table.length - 1;

        if (displacement <= table[0].displacement) {
            return table[0][key];
        }
        if (displacement >= table[last].displacement) {
            return table[last][key];
        }

        const upperIndex = table.findIndex(point => point.displacement >= displacement);
        const lower = table[upperIndex - 1];
        const upper = table[upperIndex];
        const t = (displacement - lower.displacement) / (upper.displacement - lower.displacement);

        return lower[key] + t * (upper[key] - lower[key]);
    }

    // cargoMoment = sum of (cargo mass x tank VCG)
    evaluate(cargoMass, cargoMoment) {
        const displacement = this.lightship.mass + this.otherDeadweight.mass + cargoMass;
        const moment =
            this.lightship.mass * this.lightship.kg +
            this.otherDeadweight.mass * this.otherDeadweight.kg +
            cargoMoment;

        const kg = moment / displacement;
        const km = this.#interpolate(displacement, "km");
        const draft = this.#interpolate(displacement, "draft");
        const gm = km - kg;

        return {
            cargoMass,
            displacement,
            draft,
            kg,
            km,
            gm,
            overloaded: displacement > this.maxDisplacement,
            gmTooLow: gm < this.minGM
        };
    }
}

// An error that knows which form field caused it, so the page can highlight that field
export class ValidationError extends Error {
    constructor(field, message) {
        super(message);
        this.name = "ValidationError";
        this.field = field; // id of the form field
    }
}

export class CrewMember {
    static MIN_AGE = 18;
    static MIN_SEA_AGE = 16; // nobody starts working at sea before 16
    static MAX_EXPERIENCE = 50;
    static DEPARTMENTS = Object.freeze(["deck", "engine", "catering"]);

    constructor({ id, name, birth, experience, rank, department, photoName = "" }) {
        const cleanName = String(name ?? "").trim();

        if (cleanName.length < 3 || cleanName.length > 40) {
            throw new ValidationError("member-name", "Name must have 3 to 40 characters.");
        }

        const birthDate = CrewMember.parseDate(birth);

        if (!birthDate) {
            throw new ValidationError("member-birth", "Enter a valid date of birth.");
        }

        const age = CrewMember.ageOn(birthDate);

        if (age < CrewMember.MIN_AGE) {
            throw new ValidationError(
                "member-birth",
                `Crew members must be at least ${CrewMember.MIN_AGE} years old.`
            );
        }

        if (!Number.isInteger(experience) || experience < 0 || experience > CrewMember.MAX_EXPERIENCE) {
            throw new ValidationError(
                "member-experience",
                `Years at sea must be a whole number from 0 to ${CrewMember.MAX_EXPERIENCE}.`
            );
        }

        const maxExperience = age - CrewMember.MIN_SEA_AGE;

        if (experience > maxExperience) {
            throw new ValidationError(
                "member-experience",
                `A person aged ${age} cannot have more than ${maxExperience} years at sea.`
            );
        }

        if (typeof rank !== "string" || rank === "" || !CrewMember.DEPARTMENTS.includes(department)) {
            throw new ValidationError("member-rank", "Select a rank.");
        }

        this.id = id;
        this.name = cleanName;
        this.birth = birth; // "YYYY-MM-DD"
        this.experience = experience;
        this.rank = rank;
        this.department = department;
        this.photoName = photoName; // only the file name, the file itself is not stored

        Object.freeze(this);
    }

    // "YYYY-MM-DD" -> Date, or null if the text is not a real calendar date
    static parseDate(text) {
        const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text ?? ""));

        if (!match) {
            return null;
        }

        const [, year, month, day] = match.map(Number);
        const date = new Date(year, month - 1, day);

        // new Date(2026, 1, 31) silently becomes March 3, so the parts are compared again
        const valid =
            date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;

        return valid ? date : null;
    }

    static ageOn(birthDate, today = new Date()) {
        const age = today.getFullYear() - birthDate.getFullYear();
        const birthdayPassed =
            today.getMonth() > birthDate.getMonth() ||
            (today.getMonth() === birthDate.getMonth() && today.getDate() >= birthDate.getDate());

        return birthdayPassed ? age : age - 1;
    }

    get age() {
        return CrewMember.ageOn(CrewMember.parseDate(this.birth));
    }
}