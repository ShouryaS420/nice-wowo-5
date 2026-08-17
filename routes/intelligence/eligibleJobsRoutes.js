import express from "express";
import {
    getEligibleJobsController,
    joinEligibleJobController,
} from "../../controllers/intelligence/eligibleJobsController.js";

/**
 * IMPORTANT:
 * Add your worker/vendor auth middleware here.
 *
 * Example:
 * import { vendorAuth } from "../../middleware/vendorAuth.js";
 */

const router = express.Router();

router.get("/", getEligibleJobsController);

router.post("/join", joinEligibleJobController);

export default router;