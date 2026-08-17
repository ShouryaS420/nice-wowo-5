import express from "express";

import {
    getCapacityController,
    recalculateCapacityController,
} from "../../controllers/intelligence/slotCapacity.controller.js";

const router = express.Router();

router.post(
    "/:cityKey/:dateKey/recalculate",
    recalculateCapacityController
);

router.get(
    "/:cityKey/:dateKey",
    getCapacityController
);

export default router;