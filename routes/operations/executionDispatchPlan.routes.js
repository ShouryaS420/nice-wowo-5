import express from "express";
import {
    createExecutionDispatchPlans,
    createExecutionDispatchPlansForPlan,
    listExecutionDispatchPlans,
    previewExecutionDispatchPlans,
} from "../../controllers/operations/executionDispatchPlan.controller.js";

const router = express.Router();

router.get("/execution-dispatch-plans", listExecutionDispatchPlans);
router.get("/execution-dispatch-plans/preview", previewExecutionDispatchPlans);
router.post("/execution-dispatch-plans", createExecutionDispatchPlans);
router.post("/execution-plans/:planId/dispatch-plans/run", createExecutionDispatchPlansForPlan);

export default router;
