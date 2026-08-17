import express from "express";
import { staffAuth } from "../middleware/staffAuth.js";
import {
    getFeasibilityDecision,
    submitFeasibilityDecision,
} from "../controllers/supervisorDecisionController.js";

const router = express.Router();

router.put("/tasks/:taskId", staffAuth, submitFeasibilityDecision);
router.get("/tasks/:taskId", staffAuth, getFeasibilityDecision);

export default router;