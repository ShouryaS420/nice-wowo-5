import express from "express";
import {
    dryRunPoolOptimization,
    dryRunRoleOptimization,
    runPoolOptimization,
    runRoleOptimization,
} from "../../controllers/intelligence/workerPoolReplacement.controller.js";

// Add your admin/internal auth middleware here.
// Example:
// import { isAdminAuthenticated } from "../../middleware/adminAuth.js";

const router = express.Router();

// Keep these as admin/internal routes.
// router.use(isAdminAuthenticated);

router.post("/pools/:poolId/optimize/dry-run", dryRunPoolOptimization);
router.post("/pools/:poolId/optimize/run", runPoolOptimization);

router.post("/pools/:poolId/roles/:roleKey/optimize/dry-run", dryRunRoleOptimization);
router.post("/pools/:poolId/roles/:roleKey/optimize/run", runRoleOptimization);

export default router;