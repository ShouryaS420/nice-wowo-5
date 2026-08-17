import express from "express";
import { staffAuth } from "../../middleware/staffAuth.js";
import {
  listMyReadinessTasks,
  getMyReadinessTask,
  acceptReadinessTask,
  markReadinessReached,
  saveReadinessDraft,
  submitReadinessDecision,
} from "../../controllers/executionJobs/supervisorExecutionReadiness.controller.js";

const router = express.Router();
router.get("/", staffAuth, listMyReadinessTasks);
router.get("/:taskId", staffAuth, getMyReadinessTask);
router.patch("/:taskId/accept", staffAuth, acceptReadinessTask);
router.patch("/:taskId/reached", staffAuth, markReadinessReached);
router.patch("/:taskId/draft", staffAuth, saveReadinessDraft);
router.patch("/:taskId/decision", staffAuth, submitReadinessDecision);
export default router;
