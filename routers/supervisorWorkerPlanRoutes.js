import express from "express";
import { staffAuth } from "../middleware/staffAuth.js";
import {
    getWorkerRequirementPlan,
    listWorkerTasksForSupervisorTask,
    submitWorkerRequirementPlan,
} from "../controllers/supervisorWorkerPlanController.js";

const router = express.Router();

router.put("/tasks/:taskId", staffAuth, submitWorkerRequirementPlan);
router.get("/tasks/:taskId", staffAuth, getWorkerRequirementPlan);
router.get(
    "/tasks/:taskId/worker-tasks",
    staffAuth,
    listWorkerTasksForSupervisorTask
);

export default router;