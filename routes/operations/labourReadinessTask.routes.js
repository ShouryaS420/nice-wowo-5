import express from "express";
import { staffAuth } from "../../middleware/staffAuth.js";
import {
    createLabourReadinessTasks,
    createLabourReadinessTasksForPlan,
    listLabourReadinessTasks,
    startReadinessDispatch,
    updateReadinessWorkerStatus,
} from "../../controllers/operations/labourReadinessTask.controller.js";

const router = express.Router();

router.use(staffAuth);

router.get("/labour-readiness-tasks", listLabourReadinessTasks);
router.post("/labour-readiness-tasks", createLabourReadinessTasks);
router.post("/execution-plans/:planId/labour-readiness/run", createLabourReadinessTasksForPlan);
router.patch("/labour-readiness-tasks/:taskId/workers/:workerJobId/status", updateReadinessWorkerStatus);
router.post("/labour-readiness-tasks/:taskId/start-dispatch", startReadinessDispatch);

export default router;
