import express from "express";
import {
    createOperatingZone,
    listOperatingZones,
    getOperatingZoneById,
    updateOperatingZone,
    toggleOperatingZoneStatus,
    detectOperatingZone,
} from "../controllers/operatingZoneController.js";

const router = express.Router();

router.get("/", listOperatingZones);
router.post("/", createOperatingZone);
router.post("/detect", detectOperatingZone);

router.get("/:zoneId", getOperatingZoneById);
router.patch("/:zoneId", updateOperatingZone);
router.patch("/:zoneId/status", toggleOperatingZoneStatus);

export default router;