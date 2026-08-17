// services/payrollConfigService.js
import PayrollConfig from "../models/PayrollConfig.js";

const DEFAULT_WAGE_MATRIX = Object.freeze({
    HELPER: Object.freeze({ L1: 600, L2: 650, L3: 700, L4: 750 }),
    SEMISKILLED: Object.freeze({ L1: 750, L2: 800, L3: 850, L4: 900 }),
    SKILLED: Object.freeze({ L1: 900, L2: 1000, L3: 1100, L4: 1200 }),
});

const CATEGORY_ALIASES = Object.freeze({
    HELPER: "HELPER",
    SEMI_SKILLED: "SEMISKILLED",
    SEMISKILLED: "SEMISKILLED",
    SKILLED: "SKILLED",
    EXPERT: "EXPERT",
    MASTER: "EXPERT",
    SENIOR: "EXPERT",
});

const CATEGORY_FALLBACKS = Object.freeze({
    EXPERT: ["EXPERT", "SKILLED", "SEMISKILLED", "HELPER"],
    SKILLED: ["SKILLED", "SEMISKILLED", "HELPER"],
    SEMISKILLED: ["SEMISKILLED", "HELPER"],
    HELPER: ["HELPER"],
});

function normalizeCategory(value) {
    const token = String(value || "HELPER")
        .trim()
        .toUpperCase()
        .replace(/[\s-]+/g, "_");

    return CATEGORY_ALIASES[token] || "HELPER";
}

function normalizeLevel(value) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return 1;
    return Math.min(4, Math.max(1, Math.round(parsed)));
}

function mergePositiveLevels(defaultRow, configuredRow) {
    const result = {};

    for (const level of ["L1", "L2", "L3", "L4"]) {
        const configured = Number(configuredRow?.[level] ?? 0);
        const fallback = Number(defaultRow?.[level] ?? 0);
        result[level] = configured > 0 ? configured : fallback;
    }

    return result;
}

function deriveExpertDefaults(wageMatrix = {}) {
    const skilled = mergePositiveLevels(
        DEFAULT_WAGE_MATRIX.SKILLED,
        wageMatrix.SKILLED,
    );

    // Existing installations did not have an EXPERT row. Until an admin sets
    // expert-specific rates, inherit the configured SKILLED row instead of
    // inventing a premium or failing Pocket/settlement requests.
    return { ...skilled };
}

export async function getActivePayrollConfig() {
    let cfg = await PayrollConfig.findOneAndUpdate(
        { key: "ACTIVE" },
        { $setOnInsert: { key: "ACTIVE" } },
        { upsert: true, new: true, setDefaultsOnInsert: true },
    );

    const wm = cfg?.wageMatrix || {};
    const normalizedMatrix = {
        HELPER: mergePositiveLevels(DEFAULT_WAGE_MATRIX.HELPER, wm.HELPER),
        SEMISKILLED: mergePositiveLevels(DEFAULT_WAGE_MATRIX.SEMISKILLED, wm.SEMISKILLED),
        SKILLED: mergePositiveLevels(DEFAULT_WAGE_MATRIX.SKILLED, wm.SKILLED),
        EXPERT: mergePositiveLevels(deriveExpertDefaults(wm), wm.EXPERT),
    };

    const needsBootstrap = ["HELPER", "SEMISKILLED", "SKILLED", "EXPERT"].some(
        (category) => ["L1", "L2", "L3", "L4"].some(
            (level) => Number(wm?.[category]?.[level] ?? 0) <= 0,
        ),
    );

    if (needsBootstrap) {
        cfg = await PayrollConfig.findOneAndUpdate(
            { key: "ACTIVE" },
            {
                $set: {
                    "wageMatrix.HELPER": normalizedMatrix.HELPER,
                    "wageMatrix.SEMISKILLED": normalizedMatrix.SEMISKILLED,
                    "wageMatrix.SKILLED": normalizedMatrix.SKILLED,
                    "wageMatrix.EXPERT": normalizedMatrix.EXPERT,
                },
            },
            { new: true, runValidators: true },
        );
    }

    return cfg;
}

export function getBasicDailyWageFromMatrix(cfg, skillCategory, skillLevel) {
    const category = normalizeCategory(skillCategory);
    const levelNumber = normalizeLevel(skillLevel);
    const requestedLevel = `L${levelNumber}`;
    const matrix = cfg?.wageMatrix || {};
    const fallbackCategories = CATEGORY_FALLBACKS[category] || CATEGORY_FALLBACKS.HELPER;

    for (const candidateCategory of fallbackCategories) {
        const row = matrix?.[candidateCategory];
        if (!row) continue;

        const exactValue = Number(row?.[requestedLevel] ?? 0);
        if (exactValue > 0) return exactValue;

        // Prefer the nearest lower configured level, then a higher one.
        for (let level = levelNumber - 1; level >= 1; level -= 1) {
            const value = Number(row?.[`L${level}`] ?? 0);
            if (value > 0) return value;
        }

        for (let level = levelNumber + 1; level <= 4; level += 1) {
            const value = Number(row?.[`L${level}`] ?? 0);
            if (value > 0) return value;
        }
    }

    // Final compatibility fallback. getActivePayrollConfig normally bootstraps
    // these values, but this keeps read-only/legacy callers from turning a
    // Pocket request into a 500 response.
    const defaultCategory = category === "EXPERT" ? "SKILLED" : category;
    const defaultRow = DEFAULT_WAGE_MATRIX[defaultCategory] || DEFAULT_WAGE_MATRIX.HELPER;
    const defaultValue = Number(defaultRow?.[requestedLevel] ?? defaultRow?.L1 ?? 0);

    if (defaultValue > 0) return defaultValue;

    throw new Error(
        `Wage matrix unavailable for ${category} ${requestedLevel}. Configure PayrollConfig.wageMatrix.`,
    );
}

export { normalizeCategory as normalizePayrollSkillCategory };
