import {
    baseExecutionResponse,
    buildSizeBasedCrew,
    buildSizeBasedDuration,
    buildStandardBOQ,
    createPaymentSchedule,
    getQuantity,
    getTotalPayable,
} from "./_shared.rules.js";

function getRccCrew(projectSize) {
    return buildSizeBasedCrew(projectSize, {
        micro: { shutteringCarpenters: 2, barBenders: 2, helpers: 2, supervisorVisits: 1, dedicatedSupervisor: false },
        small: { shutteringCarpenters: 4, barBenders: 4, helpers: 4, supervisorVisits: 3, dedicatedSupervisor: false },
        medium: { shutteringCarpenters: 10, barBenders: 10, helpers: 12, supervisorVisits: 8, dedicatedSupervisor: true },
        enterprise: { shutteringCarpenters: 20, barBenders: 20, helpers: 25, supervisorVisits: 18, dedicatedSupervisor: true },
    });
}

function getRccDuration(projectSize, quantity) {
    return buildSizeBasedDuration(projectSize, quantity, {
        micro: { minDays: 2, maxDays: 5, label: "2–5 days" },
        small: { minDays: 5, maxDays: 12, label: "5–12 days" },
        medium: (qty) => {
            const days = Math.max(12, Math.ceil(qty / 300));
            return { minDays: days, maxDays: days + 10, label: `${days}–${days + 10} days` };
        },
        enterprise: (qty) => {
            const days = Math.max(30, Math.ceil(qty / 450));
            return { minDays: days, maxDays: days + 20, label: `${days}–${days + 20} days` };
        },
    });
}

function getRccMilestones(projectSize) {
    if (projectSize === "micro" || projectSize === "small") {
        return [
            { key: "survey", title: "RCC Technical Survey", description: "Drawing, level, access and measurement verification.", sequence: 1, paymentPercent: 0, requiresApproval: true },
            { key: "drawing_check", title: "Drawing & Site Readiness", description: "Structural drawing/site readiness check before team mobilisation.", sequence: 2, paymentPercent: 20, requiresApproval: true },
            { key: "shuttering_steel", title: "Shuttering & Steel Binding", description: "Formwork and reinforcement fixing as per verified scope.", sequence: 3, paymentPercent: 40, requiresApproval: true },
            { key: "concrete_pour", title: "Concrete Pour Support", description: "Concrete pour coordination and labour execution support.", sequence: 4, paymentPercent: 25, requiresApproval: true },
            { key: "deshuttering_qa", title: "De-shuttering & RCC QA", description: "De-shuttering, curing instruction and final RCC checklist.", sequence: 5, paymentPercent: 15, requiresApproval: true },
        ];
    }

    return [
        { key: "survey", title: "RCC Technical Survey", description: "Detailed measurement, drawing and execution sequencing verification.", sequence: 1, paymentPercent: 0, requiresApproval: true },
        { key: "final_boq", title: "Final RCC BOQ & Contract", description: "Element-wise BOQ, crew plan and stage payment confirmation.", sequence: 2, paymentPercent: 10, requiresApproval: true, trigger: "AFTER_FINAL_BOQ_APPROVAL" },
        { key: "mobilisation", title: "RCC Team Mobilisation", description: "Shuttering, bar bending and helper team allocation.", sequence: 3, paymentPercent: 15, requiresApproval: true },
        { key: "zone_1", title: "RCC Zone / Level 1", description: "First zone/level shuttering, steel and pour support completion.", sequence: 4, paymentPercent: 25, requiresApproval: true },
        { key: "zone_2", title: "RCC Zone / Level 2", description: "Second execution zone/level completion.", sequence: 5, paymentPercent: 25, requiresApproval: true },
        { key: "balance", title: "Balance RCC Completion", description: "Remaining RCC scope completion.", sequence: 6, paymentPercent: 15, requiresApproval: true },
        { key: "qa_handover", title: "RCC QA & Handover", description: "De-shuttering checks, curing notes and closure report.", sequence: 7, paymentPercent: 10, requiresApproval: true },
    ];
}

export function buildRccExecutionPlan({ projectSize, pricing, selectedOptions = [], context }) {
    const quantity = getQuantity(pricing);
    const milestones = getRccMilestones(projectSize);
    const boq = buildStandardBOQ({
        pricing,
        context,
        code: "RCC_LABOUR_SCOPE",
        title: `${context?.workType?.title || "RCC"} labour execution`,
        description: "RCC labour scope including selected shuttering, bar bending, pour support or de-shuttering services.",
        additionalItems: [
            { code: "DRAWING_REVIEW", title: "Structural drawing review", description: "Drawing and element verification required before execution.", quantity: 1, unit: "scope", rate: 0, amount: 0, source: "execution_standard" },
            { code: "RCC_QA", title: "RCC quality checkpoints", description: "Line, level, reinforcement placement, cover block and pour readiness checks.", quantity: 1, unit: "scope", rate: 0, amount: 0, source: "warkr_quality_standard" },
        ],
    });

    return baseExecutionResponse({
        blueprintType: "rcc_execution_blueprint_v1",
        projectSize,
        projectLabel: projectSize === "micro" ? "Micro RCC Execution" : projectSize === "small" ? "Small RCC Execution" : projectSize === "medium" ? "Managed RCC Execution" : "Enterprise RCC Execution",
        confidence: "ENGINEER_VERIFICATION_REQUIRED",
        duration: getRccDuration(projectSize, quantity),
        crewPlan: getRccCrew(projectSize),
        boq,
        milestones,
        paymentSchedule: createPaymentSchedule(milestones, getTotalPayable(pricing)),
        assumptions: ["RCC scope must be verified against structural drawing before final BOQ.", "Concrete, steel quantity and safety/access conditions can affect execution plan."],
        riskFlags: ["RCC requires technical verification before execution confirmation."],
        categoryNotes: { qaChecks: ["Drawing check", "Line/level", "Steel placement", "Cover blocks", "Pour readiness", "Curing instructions"] },
    });
}
