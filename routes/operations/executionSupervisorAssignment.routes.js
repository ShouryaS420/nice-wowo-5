import express from "express";
import {
    ensureExecutionSupervisorAssignedController,
    listExecutionSupervisorAssignmentsController,
    markExecutionSupervisorReachedSiteController,
    refreshExecutionSupervisorAssignmentController,
} from "../../controllers/operations/executionSupervisorAssignment.controller.js";
import { staffAuth } from "../../middleware/staffAuth.js";

const router = express.Router();

router.get("/execution-supervisor-assignments", staffAuth, listExecutionSupervisorAssignmentsController);
router.post("/execution-supervisor-assignments/ensure", ensureExecutionSupervisorAssignedController);
router.post("/execution-supervisor-assignments/:assignmentId/reached-site", staffAuth, markExecutionSupervisorReachedSiteController);
router.post("/execution-supervisor-assignments/:assignmentId/refresh", staffAuth, refreshExecutionSupervisorAssignmentController);

export default router;
