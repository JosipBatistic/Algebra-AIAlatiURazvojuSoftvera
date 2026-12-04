// Thin wrapper around localStorage. Stored values are always arrays of plain objects.

export function readStored(key) {
    const raw = localStorage.getItem(key);

    if (raw === null) {
        return [];
    }

    const data = JSON.parse(raw); // throws SyntaxError if the stored text is damaged

    if (!Array.isArray(data)) {
        throw new Error(`Stored data under "${key}" has an unexpected format.`);
    }

    return data;
}

export function writeStored(key, items) {
    // JSON.stringify calls toJSON() on every object that has one
    localStorage.setItem(key, JSON.stringify(items));
}