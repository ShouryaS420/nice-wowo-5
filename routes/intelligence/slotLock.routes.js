import express from "express";

import {
    lockExecutionSlotController,
} from "../../controllers/intelligence/slotLock.controller.js";
import { isClientAuthenticated } from "../../middleware/clientAuth.js";

const router =
    express.Router();

router.post(
    "/lock",
    isClientAuthenticated,
    lockExecutionSlotController
);

export default router;