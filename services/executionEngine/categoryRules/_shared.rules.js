function toNumber(value, fallback = 0) {
    const num = Number(value);
    return Number.isFinite(num) ? num : fallback;
}

export function roundMoney(value) {
    return Math.round(toNumber(value, 0));
}

export function getQuantity(pricing = {}, fallback = 0) {
    return toNumber(pricing?.quantity, fallback);
}

export function getUnit(pricing = {}, context = {}, fallback = "job") {
    return pricing?.unit || context?.workType?.unit || fallback;
}

export function getTotalPayable(pricing = {}) {
    return toNumber(pricing?.totalPayable || pricing?.grandTotal || pricing?.total || 0, 0);
}

export function getBaseRate(pricing = {}) {
    return toNumber(pricing?.baseRate || pricing?.rate || 0, 0);
}

export function getBaseAmount(pricing = {}, quantity = 0, rate = 0) {
    return roundMoney(pricing?.baseAmount || quantity * rate);
}

export function getSelectedOption(selectedOptions = [], groupKey) {
    const key = String(groupKey || "").toLowerCase();
    return selectedOptions.find((option) => String(option.groupKey || option.key || "").toLowerCase() === key);
}

export function hasSelectedOption(selectedOptions = [], values = []) {
    const valueSet = new Set(values.map((value) => String(value || "").toLowerCase()));
    return selectedOptions.some((option) => {
        const value = String(option.optionValue || option.value || option.selectedValue || "").toLowerCase();
        const label = String(option.optionLabel || option.label || "").toLowerCase();
        return valueSet.has(value) || values.some((expected) => label.includes(String(expected || "").toLowerCase()));
    });
}

export function createPaymentSchedule(milestones = [], totalPayable = 0, defaultTrigger = "BEFORE_STAGE_START") {
    const total = getTotalPayable({ totalPayable });
    return milestones
        .filter((milestone) => Number(milestone.paymentPercent || 0) > 0)
        .map((milestone) => ({
            milestoneKey: milestone.key,
            title: milestone.title,
            percent: milestone.paymentPercent,
            amount: roundMoney(total * (Number(milestone.paymentPercent || 0) / 100)),
            paymentType: "STAGE_PAYMENT",
            trigger: milestone.trigger || defaultTrigger,
        }));
}

export function buildStandardBOQ({
    pricing,
    context,
    code,
    title,
    description,
    additionalItems = [],
}) {
    const quantity = getQuantity(pricing);
    const unit = getUnit(pricing, context);
    const rate = getBaseRate(pricing);

    return [
        {
            code,
            title,
            description,
            quantity,
            unit,
            rate,
            amount: getBaseAmount(pricing, quantity, rate),
            source: "rate_card",
        },
        ...additionalItems,
        {
            code: "TECHNICAL_SURVEY",
            title: "Technical survey and final BOQ verification",
            description: "Site visit, measurements, execution method and final BOQ verification before execution.",
            quantity: 1,
            unit: "visit",
            rate: 5000,
            amount: 5000,
            source: "warkr_standard",
        },
    ];
}

export function buildSizeBasedDuration(projectSize, quantity, config = {}) {
    const qty = toNumber(quantity, 0);
    const defaults = {
        micro: { minDays: 1, maxDays: 3, label: "1–3 days" },
        small: { minDays: 3, maxDays: 7, label: "3–7 days" },
        medium: { minDays: 7, maxDays: 21, label: "7–21 days" },
        enterprise: { minDays: 21, maxDays: 45, label: "21–45 days" },
        ...config,
    };

    if (typeof defaults[projectSize] === "function") return defaults[projectSize](qty);
    return defaults[projectSize] || defaults.small;
}

export function buildSizeBasedCrew(projectSize, config = {}) {
    const defaults = {
        micro: { skilledWorkers: 1, helpers: 1, supervisorVisits: 1, dedicatedSupervisor: false },
        small: { skilledWorkers: 2, helpers: 2, supervisorVisits: 2, dedicatedSupervisor: false },
        medium: { skilledWorkers: 6, helpers: 6, supervisorVisits: 6, dedicatedSupervisor: true },
        enterprise: { skilledWorkers: 12, helpers: 12, supervisorVisits: 12, dedicatedSupervisor: true },
        ...config,
    };

    return defaults[projectSize] || defaults.small;
}

export function baseExecutionResponse({
    blueprintType,
    projectSize,
    projectLabel,
    duration,
    crewPlan,
    boq,
    milestones,
    paymentSchedule,
    confidence = "STANDARD_INITIAL_ESTIMATE",
    assumptions = [],
    riskFlags = [],
    categoryNotes = {},
}) {
    return {
        engineVersion: "execution-engine-v1",
        blueprintType,
        projectSize,
        projectLabel,
        confidence,
        surveyFee: 5000,
        duration,
        crewPlan,
        boq,
        milestones,
        paymentSchedule,
        assumptions: [
            "Estimate is generated from selected measurements and options before technical survey.",
            "Final BOQ, final price and execution schedule will be confirmed after site verification.",
            ...assumptions,
        ],
        riskFlags,
        categoryNotes,
    };
}
