import express from "express";
import {
    createStaffZoneAssignment,
    deleteStaffZoneAssignment,
    getStaffAssignedZones,
    getZoneAssignedStaff,
    listStaffZoneAssignments,
    updateStaffZoneAssignment,
} from "../controllers/staffZoneAssignmentController.js";

const router = express.Router();

router.get("/", listStaffZoneAssignments);
router.post("/", createStaffZoneAssignment);

router.get("/zone/:zoneId", getZoneAssignedStaff);
router.get("/staff/:staffId", getStaffAssignedZones);

router.patch("/:assignmentId", updateStaffZoneAssignment);
router.delete("/:assignmentId", deleteStaffZoneAssignment);

export default router;