import WorkerTask from "../models/workOrder/WorkerTask.js";

function normalizeStatus(workersRequired, workersAllocated = 0) {
    if (workersAllocated >= workersRequired) return "ALLOCATED";
    if (workersAllocated > 0) return "PARTIALLY_ALLOCATED";
    return "OPEN";
}

export async function createWorkerTasksFromPlan(workerPlan) {
    if (!workerPlan?._id) {
        const error = new Error("Worker plan is required");
        error.statusCode = 400;
        throw error;
    }

    const existingTasks = await WorkerTask.find({
        workerPlanId: workerPlan._id,
    }).lean();

    if (existingTasks.length > 0) {
        return existingTasks;
    }

    const tasksToCreate = (workerPlan.roles || []).map((role) => ({
        workOrderId: workerPlan.workOrderId,
        supervisorTaskId: workerPlan.supervisorTaskId,
        workerPlanId: workerPlan._id,
        roleId: role._id,

        trade: role.trade,
        skillLevel: role.skillLevel,
        workersRequired: role.workersRequired,
        workersAllocated: role.workersAllocated || 0,
        expectedDays: role.expectedDays || 1,
        notes: role.notes || "",

        status: normalizeStatus(role.workersRequired, role.workersAllocated || 0),
    }));

    if (!tasksToCreate.length) return [];

    return WorkerTask.insertMany(tasksToCreate);
}