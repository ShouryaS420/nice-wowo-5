import StaffZoneAssignment from "../models/StaffZoneAssignment.js";
import Staff from "../models/Staff.js";
import OperatingZone from "../models/OperatingZone.js";

const normalizeAssignmentType = (value) => {
    const type = String(value || "PRIMARY").toUpperCase();
    return ["PRIMARY", "SECONDARY"].includes(type) ? type : "PRIMARY";
};

export const createStaffZoneAssignment = async (req, res) => {
    try {
        const {
            staffId,
            zoneId,
            assignmentType,
            priorityRank,
            fallbackAllowed,
            isActive,
            notes,
        } = req.body;

        if (!staffId || !zoneId) {
            return res.status(400).json({
                success: false,
                message: "staffId and zoneId are required.",
            });
        }

        const staff = await Staff.findById(staffId);

        if (!staff) {
            return res.status(404).json({
                success: false,
                message: "Staff not found.",
            });
        }

        const zone = await OperatingZone.findById(zoneId);

        if (!zone) {
            return res.status(404).json({
                success: false,
                message: "Operating zone not found.",
            });
        }

        const assignment = await StaffZoneAssignment.findOneAndUpdate(
            { staffId, zoneId },
            {
                staffId,
                zoneId,
                city: zone.city || "Pune",
                assignmentType: normalizeAssignmentType(assignmentType),
                priorityRank: Math.max(Number(priorityRank || 1), 1),
                fallbackAllowed:
                    typeof fallbackAllowed === "boolean" ? fallbackAllowed : true,
                isActive: typeof isActive === "boolean" ? isActive : true,
                notes: String(notes || "").trim(),
            },
            {
                new: true,
                upsert: true,
                setDefaultsOnInsert: true,
            }
        )
            .populate("staffId", "name mobile role operationProfile")
            .populate("zoneId", "name code city areaTags center areaSqKm");

        return res.status(200).json({
            success: true,
            message: "Staff zone assignment saved successfully.",
            assignment,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: `Server error: ${error.message}`,
        });
    }
};

export const listStaffZoneAssignments = async (req, res) => {
    try {
        const { staffId, zoneId, city = "Pune", includeInactive } = req.query;

        const filter = {};

        if (staffId) filter.staffId = staffId;
        if (zoneId) filter.zoneId = zoneId;
        if (city) filter.city = city;
        if (String(includeInactive) !== "true") filter.isActive = true;

        const assignments = await StaffZoneAssignment.find(filter)
            .populate("staffId", "name mobile role operationProfile")
            .populate("zoneId", "name code city areaTags center areaSqKm")
            .sort({
                city: 1,
                zoneId: 1,
                assignmentType: 1,
                priorityRank: 1,
                createdAt: -1,
            });

        return res.status(200).json({
            success: true,
            assignments,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: `Server error: ${error.message}`,
        });
    }
};

export const getZoneAssignedStaff = async (req, res) => {
    try {
        const { zoneId } = req.params;

        const assignments = await StaffZoneAssignment.find({
            zoneId,
            isActive: true,
        })
            .populate("staffId", "name mobile role operationProfile")
            .populate("zoneId", "name code city areaTags center areaSqKm")
            .sort({
                assignmentType: 1,
                priorityRank: 1,
                createdAt: -1,
            });

        return res.status(200).json({
            success: true,
            assignments,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: `Server error: ${error.message}`,
        });
    }
};

export const getStaffAssignedZones = async (req, res) => {
    try {
        const { staffId } = req.params;

        const assignments = await StaffZoneAssignment.find({
            staffId,
            isActive: true,
        })
            .populate("staffId", "name mobile role operationProfile")
            .populate("zoneId", "name code city areaTags center areaSqKm")
            .sort({
                assignmentType: 1,
                priorityRank: 1,
                createdAt: -1,
            });

        return res.status(200).json({
            success: true,
            assignments,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: `Server error: ${error.message}`,
        });
    }
};

export const updateStaffZoneAssignment = async (req, res) => {
    try {
        const { assignmentId } = req.params;

        const assignment = await StaffZoneAssignment.findById(assignmentId);

        if (!assignment) {
            return res.status(404).json({
                success: false,
                message: "Staff zone assignment not found.",
            });
        }

        if (req.body.assignmentType !== undefined) {
            assignment.assignmentType = normalizeAssignmentType(req.body.assignmentType);
        }

        if (req.body.priorityRank !== undefined) {
            assignment.priorityRank = Math.max(Number(req.body.priorityRank || 1), 1);
        }

        if (req.body.fallbackAllowed !== undefined) {
            assignment.fallbackAllowed = !!req.body.fallbackAllowed;
        }

        if (req.body.isActive !== undefined) {
            assignment.isActive = !!req.body.isActive;
        }

        if (req.body.notes !== undefined) {
            assignment.notes = String(req.body.notes || "").trim();
        }

        await assignment.save();

        await assignment.populate("staffId", "name mobile role operationProfile");
        await assignment.populate("zoneId", "name code city areaTags center areaSqKm");

        return res.status(200).json({
            success: true,
            message: "Staff zone assignment updated successfully.",
            assignment,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: `Server error: ${error.message}`,
        });
    }
};

export const deleteStaffZoneAssignment = async (req, res) => {
    try {
        const { assignmentId } = req.params;

        const assignment = await StaffZoneAssignment.findByIdAndDelete(assignmentId);

        if (!assignment) {
            return res.status(404).json({
                success: false,
                message: "Staff zone assignment not found.",
            });
        }

        return res.status(200).json({
            success: true,
            message: "Staff zone assignment deleted successfully.",
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: `Server error: ${error.message}`,
        });
    }
};