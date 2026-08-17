import express from "express";

import {
    getPackageProgress,
} from "../../controllers/intelligence/packageProgress.controller.js";

const router = express.Router();

router.get(
    "/:workOrderId",
    getPackageProgress
);

export default router;