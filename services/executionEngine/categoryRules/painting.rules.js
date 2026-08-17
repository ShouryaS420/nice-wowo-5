import { baseExecutionResponse, buildSizeBasedCrew, buildSizeBasedDuration, buildStandardBOQ, createPaymentSchedule, getQuantity, getTotalPayable } from "./_shared.rules.js";

function getPaintingMilestones(projectSize) {
    if (projectSize === "micro") {
        return [
            { key: "survey", title: "Painting Survey", description: "Wall condition, area and finish requirement verification.", sequence: 1, paymentPercent: 0, requiresApproval: true },
            { key: "surface_prep", title: "Surface Preparation", description: "Scraping, minor filling and masking readiness.", sequence: 2, paymentPercent: 30, requiresApproval: true },
            { key: "paint_execution", title: "Painting Execution", description: "Primer/putty/paint coats as per verified scope.", sequence: 3, paymentPercent: 50, requiresApproval: true },
            { key: "touchup", title: "Touch-up & Handover", description: "Final touch-up, cleaning and handover.", sequence: 4, paymentPercent: 20, requiresApproval: true },
        ];
    }
    return [
        { key: "survey", title: "Painting Survey", description: "Measurement and surface condition verification.", sequence: 1, paymentPercent: 0, requiresApproval: true },
        { key: "final_boq", title: "Final BOQ & Finish Plan", description: "Area, finish level and paint system confirmation.", sequence: 2, paymentPercent: 10, requiresApproval: true, trigger: "AFTER_FINAL_BOQ_APPROVAL" },
        { key: "prep", title: "Surface Preparation", description: "Putty/sanding/primer readiness as per scope.", sequence: 3, paymentPercent: 25, requiresApproval: true },
        { key: "coat_1", title: "First Coat Execution", description: "First approved coat completion.", sequence: 4, paymentPercent: 25, requiresApproval: true },
        { key: "coat_2", title: "Second Coat & Finish", description: "Final coat and finish work.", sequence: 5, paymentPercent: 30, requiresApproval: true },
        { key: "handover", title: "Touch-up & Handover", description: "Snag/touch-up closure and cleaning.", sequence: 6, paymentPercent: 10, requiresApproval: true },
    ];
}

export function buildPaintingExecutionPlan({ projectSize, pricing, selectedOptions = [], context }) {
    const quantity = getQuantity(pricing);
    const milestones = getPaintingMilestones(projectSize);
    return baseExecutionResponse({
        blueprintType: "painting_execution_blueprint_v1",
        projectSize,
        projectLabel: projectSize === "micro" ? "Micro Painting Execution" : projectSize === "small" ? "Small Painting Execution" : projectSize === "medium" ? "Managed Painting Execution" : "Enterprise Painting Execution",
        duration: buildSizeBasedDuration(projectSize, quantity, { micro: { minDays: 1, maxDays: 2, label: "1–2 days" }, small: { minDays: 3, maxDays: 6, label: "3–6 days" }, medium: { minDays: 7, maxDays: 18, label: "7–18 days" }, enterprise: { minDays: 20, maxDays: 45, label: "20–45 days" } }),
        crewPlan: buildSizeBasedCrew(projectSize, { micro: { painters: 1, helpers: 1, supervisorVisits: 1, dedicatedSupervisor: false }, small: { painters: 2, helpers: 2, supervisorVisits: 2, dedicatedSupervisor: false }, medium: { painters: 8, helpers: 6, supervisorVisits: 6, dedicatedSupervisor: true }, enterprise: { painters: 18, helpers: 15, supervisorVisits: 14, dedicatedSupervisor: true } }),
        boq: buildStandardBOQ({ pricing, context, code: "PAINTING_LABOUR", title: `${context?.workType?.title || "Painting"} labour execution`, description: "Painting labour scope based on selected finish level, surface condition and measured area.", additionalItems: [{ code: "SURFACE_PREP", title: "Surface preparation verification", description: "Putty, primer, sanding and wall repair scope to be verified during survey.", quantity: quantity, unit: pricing?.unit || "sqft", rate: 0, amount: 0, source: "execution_standard" }] }),
        milestones,
        paymentSchedule: createPaymentSchedule(milestones, getTotalPayable(pricing)),
        assumptions: ["Final paint system depends on wall condition, finish level and material brand selection."],
        categoryNotes: { qaChecks: ["Surface smoothness", "Primer coverage", "Coat uniformity", "Corner finish", "Touch-up closure"] },
    });
}
