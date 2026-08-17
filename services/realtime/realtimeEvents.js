import { getIO } from "./socket.js";

function safeEmit(room, event, payload) {
    try {
        const io = getIO();
        io.to(room).emit(event, payload);
    } catch (error) {
        console.error("Realtime emit failed:", event, error.message);
    }
}

export function emitWorkOrderCreated({ clientId, workOrder }) {
    safeEmit(`client:${clientId}`, "workOrder:created", {
        workOrderId: workOrder._id,
        workOrderNo: workOrder.workOrderNo,
        status: workOrder.status,
        workOrder,
    });
}

export function emitWorkOrderUpdated({ clientId, workOrderId, status, data = {} }) {
    safeEmit(`client:${clientId}`, "workOrder:updated", {
        workOrderId,
        status,
        ...data,
    });

    safeEmit(`workOrder:${workOrderId}`, "workOrder:updated", {
        workOrderId,
        status,
        ...data,
    });
}

export function emitSupervisorTaskAssigned({ supervisorId, task }) {
    safeEmit(`staff:${supervisorId}`, "supervisorTask:assigned", {
        taskId: task._id,
        workOrderId: task.workOrderId,
        status: task.status,
        task,
    });
}

export function emitSupervisorTaskUpdated({
    supervisorId,
    taskId,
    workOrderId,
    status,
    data = {},
}) {
    const payload = {
        taskId,
        workOrderId,
        status,
        ...data,
    };

    safeEmit(`staff:${supervisorId}`, "supervisorTask:updated", payload);
    safeEmit(`supervisorTask:${taskId}`, "supervisorTask:updated", payload);
    safeEmit(`workOrder:${workOrderId}`, "supervisorTask:updated", payload);
}

export function emitVerificationUpdated({
    supervisorId,
    taskId,
    workOrderId,
    step,
    status,
    data = {},
}) {
    const payload = {
        taskId,
        workOrderId,
        step,
        status,
        ...data,
    };

    safeEmit(`staff:${supervisorId}`, "verification:updated", payload);
    safeEmit(`supervisorTask:${taskId}`, "verification:updated", payload);
    safeEmit(`workOrder:${workOrderId}`, "verification:updated", payload);
}

export function emitWorkerTasksCreated({
    supervisorId,
    taskId,
    workOrderId,
    workerTasks = [],
}) {
    const payload = {
        taskId,
        workOrderId,
        workerTasks,
    };

    safeEmit(`staff:${supervisorId}`, "workerTask:created", payload);
    safeEmit(`supervisorTask:${taskId}`, "workerTask:created", payload);
    safeEmit(`workOrder:${workOrderId}`, "workerTask:created", payload);
}

export function emitSupervisorVerificationStarted({ io, workOrderId, task }) {
    if (!io || !workOrderId) return;

    io.to(`workOrder:${workOrderId}`).emit("workOrder:verification-started", {
        workOrderId,
        taskId: task?._id,
        supervisorId: task?.supervisorId,
        status: task?.status,
        activeStep: task?.activeStep,
        startedAt: task?.startedAt || new Date(),
    });
}

export function emitSupervisorLocationUpdated({ io, workOrderId, taskId, supervisorId, location }) {
    if (!io || !workOrderId) return;

    io.to(`workOrder:${workOrderId}`).emit("workOrder:supervisor-location", {
        workOrderId,
        taskId,
        supervisorId,
        location,
        updatedAt: new Date(),
    });
}


export function emitExecutionJobAssignmentUpdated({ jobId, workerId = null, supervisorId = null, event = "executionJob:assignment-updated", data = {} }) {
    const payload = { executionJobId: String(jobId), ...data, updatedAt: new Date() };
    safeEmit(`executionJob:${jobId}`, event, payload);
    safeEmit("admin:execution-jobs", event, payload);
    if (workerId) safeEmit(`worker:${workerId}`, event, payload);
    if (supervisorId) safeEmit(`staff:${supervisorId}`, event, payload);
}
