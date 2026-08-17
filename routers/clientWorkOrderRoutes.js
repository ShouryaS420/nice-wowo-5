import express from "express";
import {
    cancelClientWorkOrder,
    createClientWorkOrder,
    getClientWorkOrder,
    listClientWorkOrders,
} from "../controllers/clientWorkOrderController.js";
import { isClientAuthenticated } from "../middleware/clientAuth.js";
import { getClientWorkOrderTracking } from "../controllers/clientWorkOrderTrackingController.js";

const router = express.Router();

router.post("/", isClientAuthenticated, createClientWorkOrder);
router.get("/", isClientAuthenticated, listClientWorkOrders);
router.get("/:workOrderId", isClientAuthenticated, getClientWorkOrder);
router.patch("/:workOrderId/cancel", isClientAuthenticated, cancelClientWorkOrder);
router.get("/:workOrderId/tracking", isClientAuthenticated, getClientWorkOrderTracking);

export default router;