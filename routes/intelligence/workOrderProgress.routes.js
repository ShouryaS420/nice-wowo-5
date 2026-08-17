import express from "express";

import {
    getWorkOrderProgress,
} from "../../controllers/intelligence/workOrderProgress.controller.js";

const router = express.Router();

router.get(
    "/:workOrderId",
    getWorkOrderProgress
);

export default router;