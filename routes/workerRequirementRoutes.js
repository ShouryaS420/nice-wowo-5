import express from "express";
import {
    createWorkerRequirementPlan,
    getWorkerRequirementPlan,
} from "../controllers/workerRequirementController.js";

const router = express.Router();

router.post("/:workOrderId/generate", createWorkerRequirementPlan);
router.get("/:workOrderId", getWorkerRequirementPlan);

export default router;