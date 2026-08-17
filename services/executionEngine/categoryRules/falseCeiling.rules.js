import { baseExecutionResponse, buildSizeBasedCrew, buildSizeBasedDuration, buildStandardBOQ, createPaymentSchedule, getQuantity, getTotalPayable } from "./_shared.rules.js";

function getMilestones(projectSize) {
    if (projectSize === "micro" || projectSize === "small") {
        return [
            { key: "survey", title: "Ceiling Measurement Survey", description: "Area, height, design and lighting cutout verification.", sequence: 1, paymentPercent: 0, requiresApproval: true },
            { key: "frame", title: "Framework Installation", description: "Channel/frame fixing as per approved layout.", sequence: 2, paymentPercent: 35, requiresApproval: true },
            { key: "board", title: "Board/Panel Fixing", description: "Gypsum/POP/PVC panel fixing and alignment.", sequence: 3, paymentPercent: 40, requiresApproval: true },
            { key: "finish", title: "Jointing, Cutouts & Handover", description: "Joint filling, sanding/cutouts and final handover.", sequence: 4, paymentPercent: 25, requiresApproval: true },
        ];
    }
    return [
        { key: "survey", title: "Ceiling Technical Survey", description: "Detailed area, height, design and MEP clash verification.", sequence: 1, paymentPercent: 0, requiresApproval: true },
        { key: "final_boq", title: "Final Ceiling BOQ", description: "Design, material system and zone-wise execution plan.", sequence: 2, paymentPercent: 10, requiresApproval: true, trigger: "AFTER_FINAL_BOQ_APPROVAL" },
        { key: "framework", title: "Framework Completion", description: "Zone-wise channel/framework fixing.", sequence: 3, paymentPercent: 30, requiresApproval: true },
        { key: "board_fixing", title: "Board/Panel Fixing", description: "Board/panel installation in approved zones.", sequence: 4, paymentPercent: 30, requiresApproval: true },
        { key: "finishing", title: "Finishing & Cutouts", description: "Jointing, sanding, light cutouts and finishing.", sequence: 5, paymentPercent: 20, requiresApproval: true },
        { key: "handover", title: "Final QA & Handover", description: "Alignment, cutout and finish quality check.", sequence: 6, paymentPercent: 10, requiresApproval: true },
    ];
}

export function buildFalseCeilingExecutionPlan({ projectSize, pricing, selectedOptions = [], context }) {
    const quantity = getQuantity(pricing);
    const milestones = getMilestones(projectSize);
    return baseExecutionResponse({
        blueprintType: "false_ceiling_execution_blueprint_v1",
        projectSize,
        projectLabel: projectSize === "micro" ? "Micro Ceiling Execution" : projectSize === "small" ? "Small Ceiling Execution" : projectSize === "medium" ? "Managed Ceiling Execution" : "Enterprise Ceiling Execution",
        duration: buildSizeBasedDuration(projectSize, quantity, { micro: { minDays: 1, maxDays: 3, label: "1–3 days" }, small: { minDays: 3, maxDays: 8, label: "3–8 days" }, medium: { minDays: 10, maxDays: 22, label: "10–22 days" }, enterprise: { minDays: 25, maxDays: 50, label: "25–50 days" } }),
        crewPlan: buildSizeBasedCrew(projectSize, { micro: { ceilingTechnicians: 1, helpers: 1, supervisorVisits: 1, dedicatedSupervisor: false }, small: { ceilingTechnicians: 2, helpers: 2, supervisorVisits: 2, dedicatedSupervisor: false }, medium: { ceilingTechnicians: 6, helpers: 6, supervisorVisits: 6, dedicatedSupervisor: true }, enterprise: { ceilingTechnicians: 14, helpers: 14, supervisorVisits: 14, dedicatedSupervisor: true } }),
        boq: buildStandardBOQ({ pricing, context, code: "FALSE_CEILING_LABOUR", title: `${context?.workType?.title || "False Ceiling"} labour execution`, description: "False ceiling labour scope based on selected system, area and design level.", additionalItems: [{ code: "DESIGN_LAYOUT_CHECK", title: "Design and lighting layout verification", description: "Ceiling design, height, cutouts and MEP coordination to be verified during survey.", quantity: 1, unit: "scope", rate: 0, amount: 0, source: "execution_standard" }] }),
        milestones,
        paymentSchedule: createPaymentSchedule(milestones, getTotalPayable(pricing)),
        assumptions: ["Lighting cutouts, cove work and complex designs can change final BOQ."],
        categoryNotes: { qaChecks: ["Frame level", "Board alignment", "Joint finish", "Cutout accuracy", "Final surface finish"] },
    });
}
