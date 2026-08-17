import express from "express";
import {
    checkWorkOrderCapacityController,
    getCapacityOverviewController,
    rebuildCapacityController,
} from "../../controllers/intelligence/capacityController.js";

const router = express.Router();

/**
 * TODO: Add admin auth middleware before production.
 */

router.get("/overview", getCapacityOverviewController);

router.post("/rebuild", rebuildCapacityController);

router.get(
    "/work-orders/:workOrderId/check",
    checkWorkOrderCapacityController
);

export default router;