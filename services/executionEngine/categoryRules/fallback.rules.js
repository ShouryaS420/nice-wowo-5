function roundMoney(value) {
    const num = Number(value);
    return Number.isFinite(num) ? Math.round(num) : 0;
}

const PROJECT_LABEL = {
    micro: "Micro Execution",
    small: "Small Execution",
    medium: "Managed Execution",
    enterprise: "Enterprise Execution",
};

const DURATION_BY_SIZE = {
    micro: { minDays: 1, maxDays: 3, label: "1–3 days" },
    small: { minDays: 3, maxDays: 7, label: "3–7 days" },
    medium: { minDays: 7, maxDays: 21, label: "7–21 days" },
    enterprise: { minDays: 21, maxDays: 45, label: "21–45 days" },
};

const CREW_BY_SIZE = {
    micro: { skilledWorkers: 1, helpers: 1, supervisorVisits: 1, dedicatedSupervisor: false },
    small: { skilledWorkers: 2, helpers: 2, supervisorVisits: 2, dedicatedSupervisor: false },
    medium: { skilledWorkers: 6, helpers: 6, supervisorVisits: 6, dedicatedSupervisor: true },
    enterprise: { skilledWorkers: 12, helpers: 12, supervisorVisits: 12, dedicatedSupervisor: true },
};

export function buildFallbackExecutionPlan({ projectSize, pricing, context }) {
    const quantity = Number(pricing?.quantity || 0);
    const unit = pricing?.unit || context?.workType?.unit || "job";
    const totalPayable = Number(pricing?.totalPayable || 0);
    const duration = DURATION_BY_SIZE[projectSize] || DURATION_BY_SIZE.small;
    const crew = CREW_BY_SIZE[projectSize] || CREW_BY_SIZE.small;

    const boq = [
        {
            code: "WORK_SCOPE",
            title: `${context?.workType?.title || "Work"} execution`,
            description: "Execution scope based on selected category, options and measurements.",
            quantity,
            unit,
            rate: Number(pricing?.baseRate || 0),
            amount: roundMoney(pricing?.baseAmount || totalPayable),
            source: "rule_engine",
        },
        {
            code: "TECHNICAL_SURVEY",
            title: "Technical survey and final BOQ verification",
            description: "Site verification before final commercial confirmation.",
            quantity: 1,
            unit: "visit",
            rate: 5000,
            amount: 5000,
            source: "warkr_standard",
        },
    ];

    const milestones = [
        { key: "survey", title: "Technical Survey", description: "Site visit, measurements and scope verification.", sequence: 1, paymentPercent: 0, requiresApproval: true },
        { key: "mobilisation", title: "Work Mobilisation", description: "Team allocation and execution readiness.", sequence: 2, paymentPercent: 35, requiresApproval: true },
        { key: "execution", title: "Execution Progress", description: "Main work execution as per verified scope.", sequence: 3, paymentPercent: 45, requiresApproval: true },
        { key: "handover", title: "Final QA & Handover", description: "Final checking, closure and customer handover.", sequence: 4, paymentPercent: 20, requiresApproval: true },
    ];

    const paymentSchedule = milestones
        .filter((milestone) => milestone.paymentPercent > 0)
        .map((milestone) => ({
            milestoneKey: milestone.key,
            title: milestone.title,
            percent: milestone.paymentPercent,
            amount: roundMoney(totalPayable * (milestone.paymentPercent / 100)),
            paymentType: "STAGE_PAYMENT",
            trigger: "BEFORE_STAGE_START",
        }));

    return {
        engineVersion: "execution-engine-v1",
        blueprintType: "fallback_standard",
        projectSize,
        projectLabel: PROJECT_LABEL[projectSize] || PROJECT_LABEL.small,
        confidence: "STANDARD",
        surveyFee: 5000,
        duration,
        crewPlan: crew,
        boq,
        milestones,
        paymentSchedule,
        assumptions: [
            "This is an initial estimate generated from selected measurements and options.",
            "Final BOQ and commercial amount will be confirmed after technical survey.",
            "Material, access, site readiness and hidden defects can affect final execution planning.",
        ],
        riskFlags: [],
    };
}
