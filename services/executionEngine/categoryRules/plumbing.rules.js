import { baseExecutionResponse, buildSizeBasedCrew, buildSizeBasedDuration, buildStandardBOQ, createPaymentSchedule, getQuantity, getTotalPayable } from "./_shared.rules.js";

function getMilestones(projectSize) {
    if (projectSize === "micro" || projectSize === "small") {
        return [
            { key: "survey", title: "Plumbing Survey", description: "Point count, line routing, breaking and fixture requirement verification.", sequence: 1, paymentPercent: 0, requiresApproval: true },
            { key: "marking", title: "Line Marking & Chasing", description: "Line marking, chasing/breaking and route readiness.", sequence: 2, paymentPercent: 30, requiresApproval: true },
            { key: "pipework", title: "Pipe Installation", description: "Water/drainage line execution as per verified scope.", sequence: 3, paymentPercent: 45, requiresApproval: true },
            { key: "testing", title: "Pressure / Leak Test & Handover", description: "Pressure/leak test, fixture readiness and handover.", sequence: 4, paymentPercent: 25, requiresApproval: true },
        ];
    }
    return [
        { key: "survey", title: "Plumbing Technical Survey", description: "Water, drainage, shaft, fixture and routing verification.", sequence: 1, paymentPercent: 0, requiresApproval: true },
        { key: "final_boq", title: "Final Plumbing BOQ", description: "Point schedule, pipe system and execution plan confirmation.", sequence: 2, paymentPercent: 10, requiresApproval: true, trigger: "AFTER_FINAL_BOQ_APPROVAL" },
        { key: "marking", title: "Line Marking & Chasing", description: "All lines and points marked and prepared.", sequence: 3, paymentPercent: 25, requiresApproval: true },
        { key: "roughin", title: "Pipe Rough-in", description: "CPVC/UPVC/SWR/drainage rough-in completion.", sequence: 4, paymentPercent: 35, requiresApproval: true },
        { key: "testing", title: "Testing & Concealment Readiness", description: "Pressure/leak test and closure readiness.", sequence: 5, paymentPercent: 20, requiresApproval: true },
        { key: "handover", title: "Fixture Support & Handover", description: "Final checks and handover.", sequence: 6, paymentPercent: 10, requiresApproval: true },
    ];
}

export function buildPlumbingExecutionPlan({ projectSize, pricing, selectedOptions = [], context }) {
    const quantity = getQuantity(pricing);
    const milestones = getMilestones(projectSize);
    return baseExecutionResponse({
        blueprintType: "plumbing_execution_blueprint_v1",
        projectSize,
        projectLabel: projectSize === "micro" ? "Micro Plumbing Execution" : projectSize === "small" ? "Small Plumbing Execution" : projectSize === "medium" ? "Managed Plumbing Execution" : "Enterprise Plumbing Execution",
        confidence: "POINT_AND_ROUTE_VERIFICATION_REQUIRED",
        duration: buildSizeBasedDuration(projectSize, quantity, { micro: { minDays: 1, maxDays: 3, label: "1–3 days" }, small: { minDays: 3, maxDays: 8, label: "3–8 days" }, medium: { minDays: 10, maxDays: 24, label: "10–24 days" }, enterprise: { minDays: 25, maxDays: 60, label: "25–60 days" } }),
        crewPlan: buildSizeBasedCrew(projectSize, { micro: { plumbers: 1, helpers: 1, supervisorVisits: 1, dedicatedSupervisor: false }, small: { plumbers: 2, helpers: 2, supervisorVisits: 2, dedicatedSupervisor: false }, medium: { plumbers: 6, helpers: 8, supervisorVisits: 6, dedicatedSupervisor: true }, enterprise: { plumbers: 14, helpers: 18, supervisorVisits: 14, dedicatedSupervisor: true } }),
        boq: buildStandardBOQ({ pricing, context, code: "PLUMBING_LABOUR", title: `${context?.workType?.title || "Plumbing"} labour execution`, description: "Plumbing labour scope based on selected points, water line, drainage, repair or fixture work.", additionalItems: [{ code: "PRESSURE_TEST", title: "Pressure/leak test verification", description: "Testing requirements and concealment readiness to be verified during survey.", quantity: 1, unit: "scope", rate: 0, amount: 0, source: "execution_standard" }] }),
        milestones,
        paymentSchedule: createPaymentSchedule(milestones, getTotalPayable(pricing)),
        assumptions: ["Final BOQ depends on line routing, concealed/exposed work, breaking and fixture scope."],
        categoryNotes: { qaChecks: ["Line marking", "Pipe fixing", "Slope check", "Pressure/leak test", "Concealment readiness"] },
    });
}
