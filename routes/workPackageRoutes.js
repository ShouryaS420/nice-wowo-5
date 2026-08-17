import express from "express";
import {
    createPackagesForWorkOrder,
} from "../controllers/workPackageController.js";

const router = express.Router();

router.post(
    "/:workOrderId/generate",
    createPackagesForWorkOrder
);

export default router;