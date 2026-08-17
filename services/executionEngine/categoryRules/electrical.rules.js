import { baseExecutionResponse, buildSizeBasedCrew, buildSizeBasedDuration, buildStandardBOQ, createPaymentSchedule, getQuantity, getTotalPayable } from "./_shared.rules.js";

function getMilestones(projectSize) {
    if (projectSize === "micro" || projectSize === "small") {
        return [
            { key: "survey", title: "Electrical Survey", description: "Point count, conduit/wiring route and DB requirement verification.", sequence: 1, paymentPercent: 0, requiresApproval: true },
            { key: "marking", title: "Point Marking & Chasing", description: "Point marking, box location and conduit route readiness.", sequence: 2, paymentPercent: 30, requiresApproval: true },
            { key: "conduit_wiring", title: "Conduit / Wiring Execution", description: "Conduit, wiring or selected electrical execution scope.", sequence: 3, paymentPercent: 50, requiresApproval: true },
            { key: "testing", title: "Testing & Handover", description: "Continuity/load checks and final handover.", sequence: 4, paymentPercent: 20, requiresApproval: true },
        ];
    }
    return [
        { key: "survey", title: "Electrical Technical Survey", description: "Load, points, DB and execution sequencing verification.", sequence: 1, paymentPercent: 0, requiresApproval: true },
        { key: "final_boq", title: "Final Electrical BOQ", description: "Point schedule, DB scope and execution plan confirmation.", sequence: 2, paymentPercent: 10, requiresApproval: true, trigger: "AFTER_FINAL_BOQ_APPROVAL" },
        { key: "marking", title: "Point Marking & Layout", description: "Full area point marking and layout approval.", sequence: 3, paymentPercent: 20, requiresApproval: true },
        { key: "roughin", title: "Conduit / Rough-in", description: "Conduit, boxes and chasing/rough-in completion.", sequence: 4, paymentPercent: 30, requiresApproval: true },
        { key: "wiring_db", title: "Wiring & DB Work", description: "Wire pulling, DB connection and circuit work.", sequence: 5, paymentPercent: 30, requiresApproval: true },
        { key: "testing_handover", title: "Testing & Handover", description: "Continuity, load, polarity and closure checks.", sequence: 6, paymentPercent: 10, requiresApproval: true },
    ];
}

export function buildElectricalExecutionPlan({ projectSize, pricing, selectedOptions = [], context }) {
    const quantity = getQuantity(pricing);
    const milestones = getMilestones(projectSize);
    return baseExecutionResponse({
        blueprintType: "electrical_execution_blueprint_v1",
        projectSize,
        projectLabel: projectSize === "micro" ? "Micro Electrical Execution" : projectSize === "small" ? "Small Electrical Execution" : projectSize === "medium" ? "Managed Electrical Execution" : "Enterprise Electrical Execution",
        confidence: "POINT_VERIFICATION_REQUIRED",
        duration: buildSizeBasedDuration(projectSize, quantity, { micro: { minDays: 1, maxDays: 2, label: "1–2 days" }, small: { minDays: 3, maxDays: 7, label: "3–7 days" }, medium: { minDays: 10, maxDays: 25, label: "10–25 days" }, enterprise: { minDays: 25, maxDays: 60, label: "25–60 days" } }),
        crewPlan: buildSizeBasedCrew(projectSize, { micro: { electricians: 1, helpers: 1, supervisorVisits: 1, dedicatedSupervisor: false }, small: { electricians: 2, helpers: 2, supervisorVisits: 2, dedicatedSupervisor: false }, medium: { electricians: 6, helpers: 8, supervisorVisits: 6, dedicatedSupervisor: true }, enterprise: { electricians: 16, helpers: 20, supervisorVisits: 16, dedicatedSupervisor: true } }),
        boq: buildStandardBOQ({ pricing, context, code: "ELECTRICAL_LABOUR", title: `${context?.workType?.title || "Electrical"} labour execution`, description: "Electrical labour scope based on selected points, DB, conduit, wiring or repair work.", additionalItems: [{ code: "POINT_SCHEDULE", title: "Point schedule verification", description: "Switch, light, fan, AC/geyser and DB requirements to be verified during survey.", quantity: 1, unit: "scope", rate: 0, amount: 0, source: "execution_standard" }] }),
        milestones,
        paymentSchedule: createPaymentSchedule(milestones, getTotalPayable(pricing)),
        assumptions: ["Final BOQ depends on point schedule, concealed/exposed routing and DB/load requirements."],
        categoryNotes: { qaChecks: ["Point marking", "Conduit continuity", "Wire pulling", "DB connection", "Testing and safety checks"] },
    });
}
