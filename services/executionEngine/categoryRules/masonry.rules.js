import { baseExecutionResponse, buildSizeBasedCrew, buildSizeBasedDuration, buildStandardBOQ, createPaymentSchedule, getQuantity, getTotalPayable } from "./_shared.rules.js";

function getMilestones(projectSize) {
    if (projectSize === "micro" || projectSize === "small") {
        return [
            { key: "survey", title: "Masonry Survey", description: "Wall line, length, height, thickness and material verification.", sequence: 1, paymentPercent: 0, requiresApproval: true },
            { key: "lineout", title: "Line-out & Material Readiness", description: "Line marking, level and material readiness.", sequence: 2, paymentPercent: 30, requiresApproval: true },
            { key: "wall_execution", title: "Wall / Masonry Execution", description: "Brick/block/repair masonry execution.", sequence: 3, paymentPercent: 50, requiresApproval: true },
            { key: "curing_finish", title: "Curing & Final Alignment", description: "Curing instruction, alignment check and handover.", sequence: 4, paymentPercent: 20, requiresApproval: true },
        ];
    }
    return [
        { key: "survey", title: "Masonry Technical Survey", description: "Line, level, quantity and execution sequencing verification.", sequence: 1, paymentPercent: 0, requiresApproval: true },
        { key: "final_boq", title: "Final Masonry BOQ", description: "Wall quantities, thickness and zone-wise plan confirmation.", sequence: 2, paymentPercent: 10, requiresApproval: true, trigger: "AFTER_FINAL_BOQ_APPROVAL" },
        { key: "lineout", title: "Line-out & Setup", description: "Line marking and material readiness.", sequence: 3, paymentPercent: 25, requiresApproval: true },
        { key: "zone_1", title: "Zone 1 Masonry", description: "First wall/zone masonry completion.", sequence: 4, paymentPercent: 30, requiresApproval: true },
        { key: "zone_2", title: "Balance Masonry", description: "Remaining wall/zone masonry completion.", sequence: 5, paymentPercent: 25, requiresApproval: true },
        { key: "qa_handover", title: "Curing, Alignment & Handover", description: "Alignment, plumb, curing and closure check.", sequence: 6, paymentPercent: 10, requiresApproval: true },
    ];
}

export function buildMasonryExecutionPlan({ projectSize, pricing, selectedOptions = [], context }) {
    const quantity = getQuantity(pricing);
    const milestones = getMilestones(projectSize);
    return baseExecutionResponse({
        blueprintType: "masonry_execution_blueprint_v1",
        projectSize,
        projectLabel: projectSize === "micro" ? "Micro Masonry Execution" : projectSize === "small" ? "Small Masonry Execution" : projectSize === "medium" ? "Managed Masonry Execution" : "Enterprise Masonry Execution",
        duration: buildSizeBasedDuration(projectSize, quantity, { micro: { minDays: 1, maxDays: 3, label: "1–3 days" }, small: { minDays: 3, maxDays: 8, label: "3–8 days" }, medium: { minDays: 10, maxDays: 25, label: "10–25 days" }, enterprise: { minDays: 25, maxDays: 60, label: "25–60 days" } }),
        crewPlan: buildSizeBasedCrew(projectSize, { micro: { masons: 1, helpers: 1, supervisorVisits: 1, dedicatedSupervisor: false }, small: { masons: 2, helpers: 3, supervisorVisits: 2, dedicatedSupervisor: false }, medium: { masons: 8, helpers: 12, supervisorVisits: 6, dedicatedSupervisor: true }, enterprise: { masons: 18, helpers: 25, supervisorVisits: 14, dedicatedSupervisor: true } }),
        boq: buildStandardBOQ({ pricing, context, code: "MASONRY_LABOUR", title: `${context?.workType?.title || "Masonry"} labour execution`, description: "Masonry labour scope based on wall length, height, thickness and selected work type.", additionalItems: [{ code: "LINE_LEVEL_CHECK", title: "Line, level and thickness verification", description: "Wall alignment, opening and thickness to be verified during survey.", quantity: 1, unit: "scope", rate: 0, amount: 0, source: "execution_standard" }] }),
        milestones,
        paymentSchedule: createPaymentSchedule(milestones, getTotalPayable(pricing)),
        assumptions: ["Final BOQ depends on wall thickness, openings, height, floor level and material availability."],
        categoryNotes: { qaChecks: ["Line-out", "Plumb check", "Level check", "Mortar joint", "Curing instruction"] },
    });
}
