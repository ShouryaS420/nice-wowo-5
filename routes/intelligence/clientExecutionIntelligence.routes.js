import express from "express";
import {
    getClientExecutionIntelligenceController,
} from "../../controllers/intelligence/clientExecutionIntelligence.controller.js";

/**
 * TODO:
 * Add your client auth middleware here.
 *
 * Example:
 * import { clientAuth } from "../../middleware/clientAuth.js";
 */

const router = express.Router();

router.get(
    "/work-orders/:workOrderId",
    getClientExecutionIntelligenceController
);

export default router;