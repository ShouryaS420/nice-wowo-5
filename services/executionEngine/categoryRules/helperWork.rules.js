import { baseExecutionResponse, buildStandardBOQ, createPaymentSchedule, getQuantity, getTotalPayable } from "./_shared.rules.js";

function getCrew(projectSize) {
    const map = {
        micro: { helpers: 1, supervisorVisits: 0, dedicatedSupervisor: false },
        small: { helpers: 2, supervisorVisits: 1, dedicatedSupervisor: false },
        medium: { helpers: 8, supervisorVisits: 3, dedicatedSupervisor: true },
        enterprise: { helpers: 20, supervisorVisits: 8, dedicatedSupervisor: true },
    };
    return map[projectSize] || map.small;
}

function getDuration(projectSize) {
    const map = {
        micro: { minDays: 1, maxDays: 1, label: "1 day" },
        small: { minDays: 1, maxDays: 3, label: "1–3 days" },
        medium: { minDays: 3, maxDays: 12, label: "3–12 days" },
        enterprise: { minDays: 10, maxDays: 30, label: "10–30 days" },
    };
    return map[projectSize] || map.small;
}

function getMilestones(projectSize) {
    if (projectSize === "micro" || projectSize === "small") {
        return [
            { key: "survey", title: "Requirement Confirmation", description: "Helper count, work timing, material/access and safety confirmation.", sequence: 1, paymentPercent: 0, requiresApproval: true },
            { key: "mobilisation", title: "Helper Mobilisation", description: "Helper team reporting and task briefing.", sequence: 2, paymentPercent: 50, requiresApproval: true },
            { key: "completion", title: "Task Completion", description: "Work completion, cleaning/closure and handover.", sequence: 3, paymentPercent: 50, requiresApproval: true },
        ];
    }
    return [
        { key: "survey", title: "Requirement Confirmation", description: "Manpower, duration, shift and site access confirmation.", sequence: 1, paymentPercent: 0, requiresApproval: true },
        { key: "mobilisation", title: "Team Mobilisation", description: "Helper team allocation and supervisor briefing.", sequence: 2, paymentPercent: 30, requiresApproval: true },
        { key: "progress_1", title: "Progress Cycle 1", description: "First progress cycle completion.", sequence: 3, paymentPercent: 35, requiresApproval: true },
        { key: "progress_2", title: "Progress Cycle 2 / Balance", description: "Balance helper work completion.", sequence: 4, paymentPercent: 25, requiresApproval: true },
        { key: "closure", title: "Final Closure", description: "Final task closure and attendance/payment reconciliation.", sequence: 5, paymentPercent: 10, requiresApproval: true },
    ];
}

export function buildHelperWorkExecutionPlan({ projectSize, pricing, selectedOptions = [], context }) {
    const quantity = getQuantity(pricing);
    const milestones = getMilestones(projectSize);
    return baseExecutionResponse({
        blueprintType: "helper_work_execution_blueprint_v1",
        projectSize,
        projectLabel: projectSize === "micro" ? "Micro Helper Work" : projectSize === "small" ? "Small Helper Work" : projectSize === "medium" ? "Managed Helper Workforce" : "Enterprise Helper Workforce",
        duration: getDuration(projectSize),
        crewPlan: getCrew(projectSize),
        boq: buildStandardBOQ({ pricing, context, code: "HELPER_WORK", title: `${context?.workType?.title || "Helper Work"} execution`, description: "Helper manpower scope based on selected requirement, duration and site condition.", additionalItems: [{ code: "ATTENDANCE_TRACKING", title: "Attendance and task tracking", description: "Helper deployment must be tracked by attendance and task completion.", quantity: quantity || 1, unit: pricing?.unit || "job", rate: 0, amount: 0, source: "execution_standard" }] }),
        milestones,
        paymentSchedule: createPaymentSchedule(milestones, getTotalPayable(pricing)),
        assumptions: ["Final plan depends on helper count, working hours, floor level, lift/access and material handling type."],
        categoryNotes: { qaChecks: ["Reporting time", "Attendance", "Task briefing", "Work completion", "Closure confirmation"] },
    });
}
