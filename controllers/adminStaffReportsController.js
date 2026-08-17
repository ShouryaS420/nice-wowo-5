import StaffAttendance from "../models/StaffAttendance.js";
import StaffPayrollMonth from "../models/StaffPayrollMonth.js";
import Staff from "../models/Staff.js";

export const getStaffReports = async (req, res) => {
    try {
        const { id } = req.params;
        const { year, month } = req.query;

        const staff = await Staff.findById(id);
        if (!staff) {
            return res.status(404).json({ message: "Staff not found" });
        }

        const mm = String(month).padStart(2, "0");

        const attendanceQuery = {
            staffId: id,
            dateKey: {
                $gte: `${year}-${mm}-01`,
                $lte: `${year}-${mm}-31`,
            },
        };

        const dailyRows = await StaffAttendance.find(attendanceQuery)
            .populate("siteId")
            .sort({ dateKey: -1 });

        const attendance = {
            present: 0,
            latePresent: 0,
            halfDay: 0,
            absent: 0,
            weekOff: 0,
            exceptions: 0,
            totalWorkedMinutes: 0,
        };

        dailyRows.forEach((row) => {
            if (row.attendanceStatus === "PRESENT") attendance.present += 1;
            if (row.attendanceStatus === "LATE_PRESENT") attendance.latePresent += 1;
            if (row.attendanceStatus === "HALF_DAY") attendance.halfDay += 1;
            if (row.attendanceStatus === "ABSENT") attendance.absent += 1;
            if (row.attendanceStatus === "WEEK_OFF") attendance.weekOff += 1;
            if (Array.isArray(row.flags) && row.flags.length) attendance.exceptions += 1;
            attendance.totalWorkedMinutes += Number(row.workedMinutes || 0);
        });

        const payroll = await StaffPayrollMonth.findOne({
            staffId: id,
            year: Number(year),
            month: Number(month),
        });

        const paidDays =
            (payroll?.presentDays || 0) +
            (payroll?.weekOffDays || 0) +
            (payroll?.holidays || 0) +
            ((payroll?.halfDays || 0) * 0.5);

        res.json({
            attendance,
            payroll: payroll
                ? {
                    monthlySalary: payroll.monthlySalary || staff.salaryMonthly || 0,
                    paidDays,
                    lopDays: payroll.lopDays || 0,
                    adjustmentTotal: payroll.adjustmentTotal || 0,
                    grossSalary: payroll.grossSalary || 0,
                    netPayable: payroll.netPayable || 0,
                }
                : {
                    monthlySalary: staff.salaryMonthly || 0,
                    paidDays: 0,
                    lopDays: 0,
                    adjustmentTotal: 0,
                    grossSalary: 0,
                    netPayable: 0,
                },
            dailyRows,
        });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};