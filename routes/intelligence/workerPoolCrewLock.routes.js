import express from "express";
import {
    dryRunCrewLockController,
    lockCrewController,
} from "../../controllers/intelligence/workerPoolCrewLock.controller.js";

// Add your admin/internal auth middleware here if available.
// Example:
// import { isAdminAuthenticated } from "../../middleware/adminAuth.js";

const router = express.Router();

// Keep these as internal/admin routes.
// router.use(isAdminAuthenticated);

router.get("/pools/:poolId/crew-lock/dry-run", dryRunCrewLockController);
router.post("/pools/:poolId/crew-lock", lockCrewController);

export default router;