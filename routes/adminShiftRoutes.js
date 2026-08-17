import express from "express";
import {
    createShift,
    listShifts,
    updateShift,
    toggleShiftStatus,
} from "../controllers/adminShiftController.js";

const router = express.Router();

router.post("/", createShift);
router.get("/", listShifts);
router.patch("/:id", updateShift);
router.patch("/:id/status", toggleShiftStatus);

export default router;