import { baseExecutionResponse, buildSizeBasedCrew, buildSizeBasedDuration, buildStandardBOQ, createPaymentSchedule, getQuantity, getTotalPayable } from "./_shared.rules.js";

function getMilestones(projectSize) {
    const common = [
        { key: "survey", title: "Leakage & Surface Survey", description: "Surface, leakage source and treatment system verification.", sequence: 1, paymentPercent: 0, requiresApproval: true },
        { key: "surface_prep", title: "Surface Preparation", description: "Cleaning, crack treatment, corner/chajja preparation and base readiness.", sequence: 2, paymentPercent: 30, requiresApproval: true },
        { key: "treatment", title: "Waterproofing Treatment", description: "Application of selected waterproofing system as per verified scope.", sequence: 3, paymentPercent: 45, requiresApproval: true },
        { key: "testing", title: "Testing & Final Report", description: "Pond test/visual test where applicable and final closure report.", sequence: 4, paymentPercent: 25, requiresApproval: true },
    ];
    if (projectSize === "micro" || projectSize === "small") return common;
    return [
        { key: "survey", title: "Waterproofing Technical Survey", description: "Leakage diagnosis, area measurement and system recommendation.", sequence: 1, paymentPercent: 0, requiresApproval: true },
        { key: "final_boq", title: "Final Waterproofing BOQ", description: "Treatment system, warranty basis and zone-wise plan confirmation.", sequence: 2, paymentPercent: 10, requiresApproval: true, trigger: "AFTER_FINAL_BOQ_APPROVAL" },
        { key: "zone_prep", title: "Zone-wise Surface Preparation", description: "Surface preparation in approved zones.", sequence: 3, paymentPercent: 25, requiresApproval: true },
        { key: "coat_1", title: "First Treatment Layer", description: "First membrane/chemical/liquid treatment completion.", sequence: 4, paymentPercent: 25, requiresApproval: true },
        { key: "coat_2", title: "Second Treatment Layer", description: "Second layer and detailing completion.", sequence: 5, paymentPercent: 25, requiresApproval: true },
        { key: "test_handover", title: "Testing & Handover", description: "Pond test/inspection, snag closure and handover report.", sequence: 6, paymentPercent: 15, requiresApproval: true },
    ];
}

export function buildWaterproofingExecutionPlan({ projectSize, pricing, selectedOptions = [], context }) {
    const quantity = getQuantity(pricing);
    const milestones = getMilestones(projectSize);
    return baseExecutionResponse({
        blueprintType: "waterproofing_execution_blueprint_v1",
        projectSize,
        projectLabel: projectSize === "micro" ? "Micro Waterproofing Execution" : projectSize === "small" ? "Small Waterproofing Execution" : projectSize === "medium" ? "Managed Waterproofing Execution" : "Enterprise Waterproofing Execution",
        confidence: "SURFACE_VERIFICATION_REQUIRED",
        duration: buildSizeBasedDuration(projectSize, quantity, { micro: { minDays: 2, maxDays: 3, label: "2–3 days" }, small: { minDays: 3, maxDays: 7, label: "3–7 days" }, medium: { minDays: 8, maxDays: 18, label: "8–18 days" }, enterprise: { minDays: 20, maxDays: 45, label: "20–45 days" } }),
        crewPlan: buildSizeBasedCrew(projectSize, { micro: { applicators: 1, helpers: 1, supervisorVisits: 1, dedicatedSupervisor: false }, small: { applicators: 2, helpers: 2, supervisorVisits: 2, dedicatedSupervisor: false }, medium: { applicators: 6, helpers: 6, supervisorVisits: 6, dedicatedSupervisor: true }, enterprise: { applicators: 12, helpers: 12, supervisorVisits: 12, dedicatedSupervisor: true } }),
        boq: buildStandardBOQ({ pricing, context, code: "WATERPROOFING_LABOUR", title: `${context?.workType?.title || "Waterproofing"} labour execution`, description: "Waterproofing labour scope based on selected system, treatment area and surface condition.", additionalItems: [{ code: "LEAKAGE_DIAGNOSIS", title: "Leakage and surface diagnosis", description: "Leakage source and surface condition must be verified before final system confirmation.", quantity: 1, unit: "scope", rate: 0, amount: 0, source: "execution_standard" }] }),
        milestones,
        paymentSchedule: createPaymentSchedule(milestones, getTotalPayable(pricing)),
        assumptions: ["Waterproofing final BOQ depends on leakage source, substrate condition and selected warranty system."],
        riskFlags: ["Hidden leakage source or weak substrate may require additional treatment."],
        categoryNotes: { qaChecks: ["Surface dryness", "Crack filling", "Corner treatment", "Coat continuity", "Pond/visual test"] },
    });
}
