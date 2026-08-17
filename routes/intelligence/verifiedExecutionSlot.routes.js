import express from "express";
import {
    getVerifiedExecutionSlotsController,
} from "../../controllers/intelligence/verifiedExecutionSlot.controller.js";

const router = express.Router();

/**
 * TODO:
 * Add client auth/admin auth depending on usage.
 */

router.get(
    "/work-orders/:workOrderId/options",
    getVerifiedExecutionSlotsController
);

export default router;