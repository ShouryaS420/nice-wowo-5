import express from "express";
import {
    checkBookingSlotController,
} from "../../controllers/intelligence/bookingSlotIntelligence.controller.js";

const router = express.Router();

router.get("/check", checkBookingSlotController);

export default router;