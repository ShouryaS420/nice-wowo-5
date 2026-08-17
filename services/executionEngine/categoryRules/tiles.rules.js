function roundMoney(value) {
    const num = Number(value);
    return Number.isFinite(num) ? Math.round(num) : 0;
}

function getSelectedOption(selectedOptions = [], groupKey) {
    return selectedOptions.find((option) => option.groupKey === groupKey);
}

function getTileCrew(projectSize) {
    const map = {
        micro: { tileMasons: 1, helpers: 1, supervisorVisits: 1, dedicatedSupervisor: false },
        small: { tileMasons: 2, helpers: 2, supervisorVisits: 2, dedicatedSupervisor: false },
        medium: { tileMasons: 8, helpers: 8, supervisorVisits: 8, dedicatedSupervisor: true },
        enterprise: { tileMasons: 16, helpers: 16, supervisorVisits: 15, dedicatedSupervisor: true },
    };

    return map[projectSize] || map.small;
}

function getTileDuration(projectSize, quantity) {
    const qty = Number(quantity || 0);

    if (projectSize === "micro") return { minDays: 2, maxDays: 3, label: "2–3 days" };
    if (projectSize === "small") return { minDays: 4, maxDays: 9, label: "4–9 days" };
    if (projectSize === "medium") {
        const days = Math.ceil(qty / 350);
        return { minDays: Math.max(12, days - 3), maxDays: Math.max(18, days + 5), label: `${Math.max(12, days - 3)}–${Math.max(18, days + 5)} days` };
    }

    const days = Math.ceil(qty / 500);
    return { minDays: Math.max(25, days), maxDays: Math.max(40, days + 15), label: `${Math.max(25, days)}–${Math.max(40, days + 15)} days` };
}

function buildTileBOQ({ pricing, selectedOptions }) {
    const quantity = Number(pricing?.quantity || 0);
    const baseRate = Number(pricing?.baseRate || 0);
    const fixingMethod = getSelectedOption(selectedOptions, "fixing_method");
    const surfaceType = getSelectedOption(selectedOptions, "surface_type");
    const tileSize = getSelectedOption(selectedOptions, "tile_size");

    return [
        {
            code: "TILE_LABOUR",
            title: "Tile laying labour",
            description: "Line, level and tile fixing labour based on selected floor/wall tile scope.",
            quantity,
            unit: pricing?.unit || "sqft",
            rate: baseRate,
            amount: roundMoney(pricing?.baseAmount || quantity * baseRate),
            source: "rate_card",
        },
        {
            code: "SURFACE_PREP",
            title: "Surface checking and preparation",
            description: surfaceType?.optionLabel
                ? `Surface condition considered: ${surfaceType.optionLabel}.`
                : "Basic surface readiness checking before tile execution.",
            quantity,
            unit: pricing?.unit || "sqft",
            rate: 0,
            amount: 0,
            source: "execution_standard",
        },
        {
            code: "FIXING_METHOD",
            title: "Fixing method verification",
            description: fixingMethod?.optionLabel
                ? `Selected fixing method: ${fixingMethod.optionLabel}.`
                : "Fixing method will be verified during technical survey.",
            quantity: 1,
            unit: "scope",
            rate: 0,
            amount: 0,
            source: "selected_options",
        },
        {
            code: "TILE_SIZE_CHECK",
            title: "Tile size and layout verification",
            description: tileSize?.optionLabel
                ? `Selected tile size/layout input: ${tileSize.optionLabel}.`
                : "Tile size, layout and wastage will be confirmed during technical survey.",
            quantity: 1,
            unit: "scope",
            rate: 0,
            amount: 0,
            source: "selected_options",
        },
        {
            code: "FINAL_QA",
            title: "Grouting, cleaning and final QA",
            description: "Joint checking, hollow sound sampling, cleaning and final handover checks.",
            quantity,
            unit: pricing?.unit || "sqft",
            rate: 0,
            amount: 0,
            source: "warkr_quality_standard",
        },
    ];
}

function buildTileMilestones(projectSize) {
    if (projectSize === "micro") {
        return [
            { key: "survey", title: "Technical Survey", description: "Verify measurements, material, surface and final BOQ.", sequence: 1, paymentPercent: 0, requiresApproval: true },
            { key: "material_ready", title: "Material & Site Readiness", description: "Check tiles, adhesive/cement, surface and working access.", sequence: 2, paymentPercent: 40, requiresApproval: true },
            { key: "tile_fixing", title: "Tile Installation", description: "Floor tile fixing as per verified layout and scope.", sequence: 3, paymentPercent: 45, requiresApproval: true },
            { key: "final_qa", title: "Grouting & Final QA", description: "Grouting, cleaning, quality check and handover.", sequence: 4, paymentPercent: 15, requiresApproval: true },
        ];
    }

    if (projectSize === "small") {
        return [
            { key: "survey", title: "Technical Survey", description: "Verify measurements, material, surface and final BOQ.", sequence: 1, paymentPercent: 0, requiresApproval: true },
            { key: "mobilisation", title: "Mobilisation & Layout", description: "Team mobilisation and layout approval.", sequence: 2, paymentPercent: 25, requiresApproval: true },
            { key: "surface_prep", title: "Surface Preparation", description: "Surface correction/readiness before tile fixing.", sequence: 3, paymentPercent: 20, requiresApproval: true },
            { key: "half_execution", title: "50% Tile Installation", description: "Mid-stage execution checkpoint.", sequence: 4, paymentPercent: 25, requiresApproval: true },
            { key: "full_execution", title: "100% Tile Installation", description: "Complete tile fixing before grouting.", sequence: 5, paymentPercent: 20, requiresApproval: true },
            { key: "handover", title: "Grouting, QA & Handover", description: "Final QA, cleaning and handover.", sequence: 6, paymentPercent: 10, requiresApproval: true },
        ];
    }

    return [
        { key: "survey", title: "Technical Survey", description: "Detailed measurement verification and execution planning.", sequence: 1, paymentPercent: 0, requiresApproval: true },
        { key: "contract_freeze", title: "Final BOQ & Execution Contract", description: "Final scope, rates, milestones and team plan confirmation.", sequence: 2, paymentPercent: 10, requiresApproval: true },
        { key: "mobilisation", title: "Team Mobilisation", description: "Crew, tools and supervisor allocation.", sequence: 3, paymentPercent: 15, requiresApproval: true },
        { key: "zone_1", title: "Zone 1 Tile Execution", description: "First approved execution zone completion.", sequence: 4, paymentPercent: 20, requiresApproval: true },
        { key: "zone_2", title: "Zone 2 Tile Execution", description: "Second approved execution zone completion.", sequence: 5, paymentPercent: 20, requiresApproval: true },
        { key: "zone_3", title: "Balance Tile Execution", description: "Remaining tile execution completion.", sequence: 6, paymentPercent: 20, requiresApproval: true },
        { key: "punch_list", title: "Punch List Closure", description: "Snag resolution, grouting balance and cleaning.", sequence: 7, paymentPercent: 10, requiresApproval: true },
        { key: "final_handover", title: "Final QA & Handover", description: "Final inspection and project handover.", sequence: 8, paymentPercent: 5, requiresApproval: true },
    ];
}

function buildPaymentSchedule(milestones, totalPayable) {
    return milestones
        .filter((milestone) => Number(milestone.paymentPercent || 0) > 0)
        .map((milestone) => ({
            milestoneKey: milestone.key,
            title: milestone.title,
            percent: milestone.paymentPercent,
            amount: roundMoney(Number(totalPayable || 0) * (Number(milestone.paymentPercent || 0) / 100)),
            paymentType: "STAGE_PAYMENT",
            trigger: milestone.key === "contract_freeze" ? "AFTER_FINAL_BOQ_APPROVAL" : "BEFORE_STAGE_START",
        }));
}

export function buildTilesExecutionPlan({ projectSize, pricing, selectedOptions = [], context }) {
    const quantity = Number(pricing?.quantity || 0);
    const milestones = buildTileMilestones(projectSize);

    return {
        engineVersion: "execution-engine-v1",
        blueprintType: "tiles_execution_blueprint_v1",
        projectSize,
        projectLabel: projectSize === "micro" ? "Micro Tile Execution" : projectSize === "small" ? "Small Tile Execution" : projectSize === "medium" ? "Managed Tile Execution" : "Enterprise Tile Execution",
        confidence: "HIGH_INITIAL_ESTIMATE",
        surveyFee: 5000,
        duration: getTileDuration(projectSize, quantity),
        crewPlan: getTileCrew(projectSize),
        boq: buildTileBOQ({ pricing, selectedOptions }),
        milestones,
        paymentSchedule: buildPaymentSchedule(milestones, pricing?.totalPayable),
        assumptions: [
            "Estimate is based on selected area and options before technical survey.",
            "Final BOQ will be confirmed after site measurement, surface check and material verification.",
            "Tile wastage, surface correction, pattern work and access issues can affect final execution planning.",
        ],
        riskFlags: quantity >= 2000
            ? ["Large quantity requires zone-wise execution planning and supervisor checkpoints."]
            : [],
        categoryNotes: {
            technicalSurvey: "Survey must verify area, slope, levels, tile size, surface condition and fixing method.",
            qaChecks: ["Line and level", "Hollow sound random check", "Joint alignment", "Grout finish", "Cleaning and handover"],
        },
    };
}
