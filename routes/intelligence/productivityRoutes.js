import express from "express";
import {
    getWorkOrderProductivityController,
    submitWorkerProductivityController,
} from "../../controllers/intelligence/productivityController.js";

const router = express.Router();

/**
 * TODO:
 * Add staff/supervisor auth before production.
 */

router.post(
    "/worker-jobs/:workerJobId",
    submitWorkerProductivityController
);

router.get(
    "/work-orders/:workOrderId",
    getWorkOrderProductivityController
);

export default router;