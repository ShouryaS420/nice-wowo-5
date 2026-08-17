import express from "express";
import { createRemainingPaymentOrder, createTokenPaymentOrder, verifyRemainingPayment, verifyTokenPayment } from "../controllers/workOrderPayment.controller.js";

import { isClientAuthenticated } from "../middleware/clientAuth.js";

const router = express.Router();

router.post(
    "/work-orders/:workOrderId/token/create-order",
    isClientAuthenticated,
    createTokenPaymentOrder
);

router.post(
    "/work-orders/:workOrderId/token/verify",
    isClientAuthenticated,
    verifyTokenPayment
);

router.post(
    "/work-orders/:workOrderId/remaining/create-order",
    isClientAuthenticated,
    createRemainingPaymentOrder
);

router.post(
    "/work-orders/:workOrderId/remaining/verify",
    isClientAuthenticated,
    verifyRemainingPayment
);

export default router;