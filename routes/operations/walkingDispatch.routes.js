import express from "express";
import { staffAuth } from "../../middleware/staffAuth.js";
import {
    listWalkingDispatchTasks,
    markWalkingWorkerLeft,
    startWalkingDispatchTask,
} from "../../controllers/operations/walkingDispatch.controller.js";

const router = express.Router();

router.use(staffAuth);

router.get("/tasks", listWalkingDispatchTasks);
router.post("/tasks/:taskId/start", startWalkingDispatchTask);
router.post("/tasks/:taskId/workers/:workerJobId/left-station", markWalkingWorkerLeft);

export default router;
