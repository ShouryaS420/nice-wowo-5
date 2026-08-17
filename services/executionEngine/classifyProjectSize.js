function toNumber(value, fallback = 0) {
    const num = Number(value);
    return Number.isFinite(num) ? num : fallback;
}

export function classifyProjectSize({ quantity = 0, unit = "sqft" } = {}) {
    const normalizedUnit = String(unit || "").toLowerCase();
    const qty = toNumber(quantity, 0);

    if (normalizedUnit === "sqft" || normalizedUnit === "sq.ft" || normalizedUnit === "sft") {
        if (qty <= 500) return "micro";
        if (qty <= 2000) return "small";
        if (qty <= 10000) return "medium";
        return "enterprise";
    }

    if (normalizedUnit === "rft") {
        if (qty <= 250) return "micro";
        if (qty <= 1000) return "small";
        if (qty <= 5000) return "medium";
        return "enterprise";
    }

    if (normalizedUnit === "point" || normalizedUnit === "nos") {
        if (qty <= 10) return "micro";
        if (qty <= 50) return "small";
        if (qty <= 250) return "medium";
        return "enterprise";
    }

    return qty <= 1 ? "micro" : "small";
}
