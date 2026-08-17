// routes/assignmentEngineRoutes.js

import express from "express";
import {
    testBestSupervisorForZone,
    testEligibleSupervisorsForZone,
} from "../controllers/assignmentEngineController.js";

const router = express.Router();

router.post("/eligible-supervisors", testEligibleSupervisorsForZone);
router.post("/best-supervisor", testBestSupervisorForZone);

export default router;