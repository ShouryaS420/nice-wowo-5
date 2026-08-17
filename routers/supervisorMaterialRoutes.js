import express from "express";
import { staffAuth } from "../middleware/staffAuth.js";
import {
    getMaterialVerification,
    submitMaterialVerification,
    submitSupervisorMaterialCheck,
} from "../controllers/supervisorMaterialController.js";

const router = express.Router();

router.put("/tasks/:taskId", staffAuth, submitMaterialVerification);
router.get("/tasks/:taskId", staffAuth, getMaterialVerification);
router.post("/:taskId/material-check", staffAuth, submitSupervisorMaterialCheck);

export default router;