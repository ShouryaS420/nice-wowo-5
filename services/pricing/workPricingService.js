import WorkCategory from "../../models/workCatalog/WorkCategory.js";
import WorkType from "../../models/workCatalog/WorkType.js";
import RateCard from "../../models/workCatalog/RateCard.js";

function toNumber(value, fallback = 0) {
    const num = Number(value);
    return Number.isFinite(num) ? num : fallback;
}

function roundMoney(value) {
    return Math.round((toNumber(value) + Number.EPSILON) * 100) / 100;
}

function normalizeServiceMode(serviceMode) {
    if (serviceMode === "MATERIAL_AND_LABOUR") return "MATERIAL_AND_LABOUR";
    return "LABOUR_ONLY";
}

function normalizeUrgencyType(urgencyType) {
    if (urgencyType === "URGENT") return "URGENT";
    if (urgencyType === "EMERGENCY") return "EMERGENCY";
    return "NORMAL";
}

function getMeasurementValue(measurements = [], key) {
    const item = measurements.find((m) => m.key === key);
    return toNumber(item?.value, 0);
}

function calculateQuantity(workType, measurements = []) {
    const unit = workType?.unit || "sqft";

    if (unit === "sqft") {
        const area = getMeasurementValue(measurements, "area");
        if (area > 0) return area;

        const length = getMeasurementValue(measurements, "length");
        const width = getMeasurementValue(measurements, "width");
        if (length > 0 && width > 0) return length * width;
    }

    if (unit === "rft") {
        const runningFeet = getMeasurementValue(measurements, "runningFeet");
        if (runningFeet > 0) return runningFeet;

        const length = getMeasurementValue(measurements, "length");
        if (length > 0) return length;
    }

    if (unit === "point") {
        const points = getMeasurementValue(measurements, "points");
        if (points > 0) return points;

        const count = getMeasurementValue(measurements, "count");
        if (count > 0) return count;
    }

    if (unit === "nos") {
        const nos = getMeasurementValue(measurements, "nos");
        if (nos > 0) return nos;

        const count = getMeasurementValue(measurements, "count");
        if (count > 0) return count;
    }

    if (unit === "day") {
        const days = getMeasurementValue(measurements, "days");
        if (days > 0) return days;
    }

    if (unit === "job") {
        return 1;
    }

    const fallbackQty = getMeasurementValue(measurements, "quantity");
    return fallbackQty > 0 ? fallbackQty : 1;
}

function findSelectedOptionsFromWorkType(workType, selectedOptionValues = {}) {
    const selected = [];

    for (const group of workType.optionGroups || []) {
        const selectedValue = selectedOptionValues[group.key];

        if (!selectedValue) continue;

        const selectedValues = Array.isArray(selectedValue)
            ? selectedValue
            : [selectedValue];

        for (const value of selectedValues) {
            const option = (group.options || []).find(
                (opt) => String(opt.value) === String(value)
            );

            if (!option) continue;

            selected.push({
                groupKey: group.key,
                groupTitle: group.title,
                optionLabel: option.label,
                optionValue: option.value,
                rateMultiplier: toNumber(option.rateMultiplier, 1),
                extraRate: toNumber(option.extraRate, 0),
            });
        }
    }

    return selected;
}

function calculateOptionAdjustment({
    selectedOptions,
    baseRate,
    quantity,
}) {
    let multiplierAmount = 0;
    let extraAmount = 0;

    for (const option of selectedOptions || []) {
        const multiplier = toNumber(option.rateMultiplier, 1);
        const extraRate = toNumber(option.extraRate, 0);

        if (multiplier > 1) {
            multiplierAmount += baseRate * quantity * (multiplier - 1);
        }

        if (extraRate > 0) {
            extraAmount += extraRate * quantity;
        }
    }

    return roundMoney(multiplierAmount + extraAmount);
}

function getUrgencyPercent(rateCard, urgencyType) {
    const rules = rateCard?.urgencyRules || {};

    if (urgencyType === "URGENT") {
        return toNumber(rules.urgentPercent, 10);
    }

    if (urgencyType === "EMERGENCY") {
        return toNumber(rules.emergencyPercent, 20);
    }

    return toNumber(rules.normalPercent, 0);
}

async function getActiveRateCard({ categoryId, workTypeId, serviceMode }) {
    const now = new Date();

    const workTypeRate = await RateCard.findOne({
        categoryId,
        workTypeId,
        serviceMode,
        isActive: true,
        effectiveFrom: { $lte: now },
        $or: [{ effectiveTo: null }, { effectiveTo: { $gte: now } }],
    })
        .sort({ createdAt: -1 })
        .lean();

    if (workTypeRate) return workTypeRate;

    return RateCard.findOne({
        categoryId,
        workTypeId: null,
        serviceMode,
        isActive: true,
        effectiveFrom: { $lte: now },
        $or: [{ effectiveTo: null }, { effectiveTo: { $gte: now } }],
    })
        .sort({ createdAt: -1 })
        .lean();
}

/**
 * Phase 2 pricing.
 * Later Phase: replace surgePercent=0 with realtime availability/demand pricing.
 */
export async function calculateWorkEstimatePricing({
    categoryId,
    workTypeId,
    serviceMode,
    measurements = [],
    selectedOptionValues = {},
    urgencyType = "NORMAL",
}) {
    const normalizedServiceMode = normalizeServiceMode(serviceMode);
    const normalizedUrgencyType = normalizeUrgencyType(urgencyType);

    const [category, workType] = await Promise.all([
        WorkCategory.findOne({ _id: categoryId, isActive: true }).lean(),
        WorkType.findOne({ _id: workTypeId, isActive: true }).lean(),
    ]);

    if (!category) {
        const error = new Error("Category not found or inactive");
        error.statusCode = 404;
        throw error;
    }

    if (!workType) {
        const error = new Error("Work type not found or inactive");
        error.statusCode = 404;
        throw error;
    }

    if (String(workType.categoryId) !== String(category._id)) {
        const error = new Error("Work type does not belong to selected category");
        error.statusCode = 400;
        throw error;
    }

    const rateCard = await getActiveRateCard({
        categoryId,
        workTypeId,
        serviceMode: normalizedServiceMode,
    });

    if (!rateCard) {
        const error = new Error("Active rate card not found for selected work");
        error.statusCode = 404;
        throw error;
    }

    const quantity = roundMoney(calculateQuantity(workType, measurements));

    if (!quantity || quantity <= 0) {
        const error = new Error("Valid measurement quantity is required");
        error.statusCode = 400;
        throw error;
    }

    const selectedOptions = findSelectedOptionsFromWorkType(
        workType,
        selectedOptionValues
    );

    const baseRate = toNumber(rateCard.baseRate, 0);
    let baseAmount = roundMoney(quantity * baseRate);

    let minChargeApplied = false;
    const minCharge = toNumber(rateCard.minCharge, 0);

    if (minCharge > 0 && baseAmount < minCharge) {
        baseAmount = minCharge;
        minChargeApplied = true;
    }

    const optionExtraAmount = calculateOptionAdjustment({
        selectedOptions,
        baseRate,
        quantity,
    });

    const urgencyPercent = getUrgencyPercent(rateCard, normalizedUrgencyType);
    const urgencyAmount = roundMoney(
        (baseAmount + optionExtraAmount) * (urgencyPercent / 100)
    );

    const surgePercent = 0;
    const surgeAmount = 0;

    const subtotalBeforeFees = roundMoney(
        baseAmount + optionExtraAmount + urgencyAmount + surgeAmount
    );

    const platformFee = toNumber(rateCard.platformFee, 10);
    const gstPercent = toNumber(rateCard.gstPercent, 18);

    const gstAmount = roundMoney(
        (subtotalBeforeFees + platformFee) * (gstPercent / 100)
    );

    const totalPayable = roundMoney(subtotalBeforeFees + platformFee + gstAmount);

    return {
        category,
        workType,
        rateCard,
        selectedOptions,
        pricing: {
            unit: workType.unit,
            quantity,
            baseRate,
            baseAmount,
            optionExtraAmount,
            urgencyType: normalizedUrgencyType,
            urgencyPercent,
            urgencyAmount,
            surgePercent,
            surgeAmount,
            subtotalBeforeFees,
            platformFee,
            gstPercent,
            gstAmount,
            totalPayable,
            minChargeApplied,
        },
    };
}