import WorkOrderVerificationTask from "../models/WorkOrderVerificationTask.js";

const ACTIVE_TASK_STATUSES = [
    "ASSIGNED",
    "ACCEPTED",
    "IN_PROGRESS",
    "REACHED_SITE",
    "PROOF_SUBMITTED",
    "MATERIAL_CHECK_IN_PROGRESS",
    "MATERIAL_CHECK_SUBMITTED",
    "SUMMARY_READY",
    "VERIFICATION_SUBMITTED",
    "REVISION_REQUIRED",
];

const startOfToday = () => {
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    return now;
};

export const getSupervisorActiveTaskCount = async (staffId) => {
    if (!staffId) return 0;

    return WorkOrderVerificationTask.countDocuments({
        assignedSupervisorId: staffId,
        isActive: true,
        status: { $in: ACTIVE_TASK_STATUSES },
    });
};

export const getSupervisorTodayAssignedCount = async (staffId) => {
    if (!staffId) return 0;

    return WorkOrderVerificationTask.countDocuments({
        assignedSupervisorId: staffId,
        isActive: true,
        "timing.assignedAt": { $gte: startOfToday() },
    });
};

export const getSupervisorLastAssignedTask = async (staffId) => {
    if (!staffId) return null;

    return WorkOrderVerificationTask.findOne({
        assignedSupervisorId: staffId,
        isActive: true,
    })
        .select("timing.assignedAt createdAt")
        .sort({ "timing.assignedAt": -1, createdAt: -1 });
};