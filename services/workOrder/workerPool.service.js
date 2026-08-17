import {
    createWorkerPoolForWorkOrder as createSmartWorkerPoolForWorkOrder,
} from "../intelligence/workerPool.service.js";

/**
 * Compatibility wrapper for older workOrder imports.
 * The real worker pool flow now lives in services/intelligence/workerPool.service.js.
 */
export async function createWorkerPoolForWorkOrder(workOrderId) {
    return createSmartWorkerPoolForWorkOrder({
        workOrderId,
        autoGenerateInitialWave: true,
    });
}
