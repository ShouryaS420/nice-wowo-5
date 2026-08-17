import StaffAttendance from "../models/StaffAttendance.js";
import Staff from "../models/Staff.js";
import StaffShift from "../models/StaffShift.js";
import { getISTDateKey } from "../services/vendorNotificationService.js";

export const checkIn = async (req, res) => {
    try {
        const { lat, lng, siteId } = req.body;

        const staff = await Staff.findById(req.staff.staffId);

        const dateKey = getISTDateKey();

        const existing = await StaffAttendance.findOne({
            staffId: staff._id,
            dateKey,
        });

        if (existing) {
            return res.status(400).json({
                message: "Already checked in",
            });
        }

        const shift = await StaffShift.findById(staff.defaultShiftId);

        const attendance = await StaffAttendance.create({
            staffId: staff._id,
            dateKey,
            siteId,
            shiftId: shift._id,
            checkInAt: new Date(),
            checkInGeo: {
                lat,
                lng,
            },
        });

        res.json(attendance);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

export const checkOut = async (req, res) => {
    try {
        const { lat, lng } = req.body;

        const dateKey = getISTDateKey();

        const attendance = await StaffAttendance.findOne({
            staffId: req.staff.staffId,
            dateKey,
        });

        if (!attendance) {
            return res.status(400).json({
                message: "Check-in required",
            });
        }

        if (attendance.checkOutAt) {
            return res.status(400).json({
                message: "Already checked out",
            });
        }

        attendance.checkOutAt = new Date();

        attendance.checkOutGeo = {
            lat,
            lng,
        };

        const workedMinutes =
            (attendance.checkOutAt - attendance.checkInAt) / 60000;

        attendance.workedMinutes = workedMinutes;

        if (workedMinutes >= 480) {
            attendance.attendanceStatus = "PRESENT";
        } else if (workedMinutes >= 240) {
            attendance.attendanceStatus = "HALF_DAY";
        } else {
            attendance.attendanceStatus = "ABSENT";
        }

        await attendance.save();

        res.json(attendance);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

export const todayStatus = async (req, res) => {
    try {
        const dateKey = getISTDateKey();

        const attendance = await StaffAttendance.findOne({
            staffId: req.staff.staffId,
            dateKey,
        });

        res.json(attendance);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

export const getStaffAttendance = async (req, res) => {
    try {
        const { id } = req.params;
        const { year, month } = req.query;

        const query = { staffId: id };

        if (year && month) {
            const mm = String(month).padStart(2, "0");
            query.dateKey = {
                $gte: `${year}-${mm}-01`,
                $lte: `${year}-${mm}-31`,
            };
        }

        const rows = await StaffAttendance.find(query)
            .populate("siteId")
            .populate("shiftId")
            .sort({ dateKey: -1 });

        res.json(rows);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

export const getStaffAttendanceSummary = async (req, res) => {
    try {
        const { id } = req.params;
        const { year, month } = req.query;

        const query = { staffId: id };

        if (year && month) {
            const mm = String(month).padStart(2, "0");
            query.dateKey = {
                $gte: `${year}-${mm}-01`,
                $lte: `${year}-${mm}-31`,
            };
        }

        const rows = await StaffAttendance.find(query)
            .populate("siteId")
            .sort({ dateKey: -1 });

        const summary = {
            present: 0,
            latePresent: 0,
            halfDay: 0,
            absent: 0,
            weekOff: 0,
            exceptions: 0,
            totalWorkedMinutes: 0,
            today: rows[0] || null,
        };

        rows.forEach((row) => {
            if (row.attendanceStatus === "PRESENT") summary.present += 1;
            if (row.attendanceStatus === "LATE_PRESENT") summary.latePresent += 1;
            if (row.attendanceStatus === "HALF_DAY") summary.halfDay += 1;
            if (row.attendanceStatus === "ABSENT") summary.absent += 1;
            if (row.attendanceStatus === "WEEK_OFF") summary.weekOff += 1;
            if (Array.isArray(row.flags) && row.flags.length) {
                summary.exceptions += 1;
            }
            summary.totalWorkedMinutes += Number(row.workedMinutes || 0);
        });

        res.json(summary);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};
