import { classifyProjectSize } from "./classifyProjectSize.js";
import { buildTilesExecutionPlan } from "./categoryRules/tiles.rules.js";
import { buildRccExecutionPlan } from "./categoryRules/rcc.rules.js";
import { buildWaterproofingExecutionPlan } from "./categoryRules/waterproofing.rules.js";
import { buildFalseCeilingExecutionPlan } from "./categoryRules/falseCeiling.rules.js";
import { buildMasonryExecutionPlan } from "./categoryRules/masonry.rules.js";
import { buildElectricalExecutionPlan } from "./categoryRules/electrical.rules.js";
import { buildPlumbingExecutionPlan } from "./categoryRules/plumbing.rules.js";
import { buildPaintingExecutionPlan } from "./categoryRules/painting.rules.js";
import { buildHelperWorkExecutionPlan } from "./categoryRules/helperWork.rules.js";
import { buildFallbackExecutionPlan } from "./categoryRules/fallback.rules.js";

function normalizeSlug(value = "") {
    return String(value || "")
        .trim()
        .toLowerCase()
        .replace(/_/g, "-");
}


function getCategoryIdentity(category = {}, workType = {}) {
    const categorySlug = normalizeSlug(category.slug || category.name);
    const workTypeSlug = normalizeSlug(workType.slug || workType.title);
    return `${categorySlug} ${workTypeSlug}`;
}

function isRccCategory(category = {}, workType = {}) {
    const identity = getCategoryIdentity(category, workType);
    return identity.includes("rcc") || identity.includes("slab") || identity.includes("column") || identity.includes("footing") || identity.includes("beam") || identity.includes("staircase") || identity.includes("lift-core") || identity.includes("retaining-wall");
}

function isWaterproofingCategory(category = {}, workType = {}) {
    return getCategoryIdentity(category, workType).includes("waterproof");
}

function isFalseCeilingCategory(category = {}, workType = {}) {
    const identity = getCategoryIdentity(category, workType);
    return identity.includes("false-ceiling") || identity.includes("ceiling") || identity.includes("gypsum") || identity.includes("pop") || identity.includes("pvc-panel");
}

function isMasonryCategory(category = {}, workType = {}) {
    const identity = getCategoryIdentity(category, workType);
    return identity.includes("masonry") || identity.includes("brick") || identity.includes("block") || identity.includes("compound-wall") || identity.includes("plaster");
}

function isElectricalCategory(category = {}, workType = {}) {
    const identity = getCategoryIdentity(category, workType);
    return identity.includes("electrical") || identity.includes("wiring") || identity.includes("conduit") || identity.includes("db") || identity.includes("earthing");
}

function isPlumbingCategory(category = {}, workType = {}) {
    const identity = getCategoryIdentity(category, workType);
    return identity.includes("plumbing") || identity.includes("cpvc") || identity.includes("drainage") || identity.includes("water-line") || identity.includes("swr");
}

function isPaintingCategory(category = {}, workType = {}) {
    const identity = getCategoryIdentity(category, workType);
    return identity.includes("painting") || identity.includes("paint") || identity.includes("putty") || identity.includes("primer") || identity.includes("texture");
}

function isHelperWorkCategory(category = {}, workType = {}) {
    const identity = getCategoryIdentity(category, workType);
    return identity.includes("helper") || identity.includes("loading") || identity.includes("shifting") || identity.includes("cleaning");
}

function isTilesCategory(category = {}, workType = {}) {
    const categorySlug = normalizeSlug(category.slug || category.name);
    const workTypeSlug = normalizeSlug(workType.slug || workType.title);

    return (
        categorySlug.includes("tile") ||
        categorySlug.includes("tiling") ||
        workTypeSlug.includes("tile") ||
        workTypeSlug.includes("tiling")
    );
}

export function generateExecutionPlan({
    category,
    workType,
    pricing,
    selectedOptions = [],
    measurements = [],
    serviceMode = "LABOUR_ONLY",
    urgencyType = "NORMAL",
} = {}) {
    const projectSize = classifyProjectSize({
        quantity: pricing?.quantity,
        unit: pricing?.unit || workType?.unit,
    });

    const context = {
        category,
        workType,
        measurements,
        serviceMode,
        urgencyType,
    };

    if (isTilesCategory(category, workType)) {
        return buildTilesExecutionPlan({ projectSize, pricing, selectedOptions, context });
    }

    if (isRccCategory(category, workType)) {
        return buildRccExecutionPlan({ projectSize, pricing, selectedOptions, context });
    }

    if (isWaterproofingCategory(category, workType)) {
        return buildWaterproofingExecutionPlan({ projectSize, pricing, selectedOptions, context });
    }

    if (isFalseCeilingCategory(category, workType)) {
        return buildFalseCeilingExecutionPlan({ projectSize, pricing, selectedOptions, context });
    }

    if (isMasonryCategory(category, workType)) {
        return buildMasonryExecutionPlan({ projectSize, pricing, selectedOptions, context });
    }

    if (isElectricalCategory(category, workType)) {
        return buildElectricalExecutionPlan({ projectSize, pricing, selectedOptions, context });
    }

    if (isPlumbingCategory(category, workType)) {
        return buildPlumbingExecutionPlan({ projectSize, pricing, selectedOptions, context });
    }

    if (isPaintingCategory(category, workType)) {
        return buildPaintingExecutionPlan({ projectSize, pricing, selectedOptions, context });
    }

    if (isHelperWorkCategory(category, workType)) {
        return buildHelperWorkExecutionPlan({ projectSize, pricing, selectedOptions, context });
    }

    return buildFallbackExecutionPlan({ projectSize, pricing, selectedOptions, context });
}
