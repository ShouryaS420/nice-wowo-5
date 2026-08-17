import express from "express";
import { getClientExecutionTimelineController } from "../../controllers/operations/clientExecutionTimeline.controller.js";

const router = express.Router();

router.get("/client-timeline/work-orders/:workOrderId", getClientExecutionTimelineController);

export default router;
