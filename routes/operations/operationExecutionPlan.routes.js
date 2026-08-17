import express from "express";
import { staffAuth } from "../../middleware/staffAuth.js";
import {
    ensureExecutionPlanTasksNow,
    listOperationExecutionPlans,
    retryOperationExecutionPlan,
    runExecutionTaskGuaranteeNow,
    runOperationExecutionPlanJobNow,
    startOperationExecutionPlan,
} from "../../controllers/operations/operationExecutionPlan.controller.js";

const router = express.Router();

router.get("/execution-plans", listOperationExecutionPlans);
router.post("/execution-plans/start", startOperationExecutionPlan);
router.post("/execution-plans/run-now", runOperationExecutionPlanJobNow);
router.post("/execution-plans/ensure-today-tasks/run-now", staffAuth, runExecutionTaskGuaranteeNow);
router.post("/execution-plans/:planId/ensure-today-tasks", staffAuth, ensureExecutionPlanTasksNow);
router.post("/work-orders/:workOrderId/ensure-today-tasks", staffAuth, ensureExecutionPlanTasksNow);
router.post("/execution-plans/:planId/retry", retryOperationExecutionPlan);

export default router;
