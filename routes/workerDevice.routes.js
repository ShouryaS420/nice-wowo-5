import express from "express";

import {
    registerWorkerDevice,
    sendTestPush,
    unregisterWorkerDevice,
} from "../controllers/workerDevice.controller.js";

import { isVendorAuthenticated } from "../middleware/vendorUserAuth.js";

const router = express.Router();

router.use(isVendorAuthenticated);

router.post(
    "/register",
    registerWorkerDevice
);

router.delete(
    "/unregister",
    unregisterWorkerDevice
);

router.post(
    "/test-push",
    sendTestPush
);

export default router;