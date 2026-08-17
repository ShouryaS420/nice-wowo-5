import StaffAttendance from "../models/StaffAttendance.js";
import Staff from "../models/Staff.js";
import StaffPayrollMonth from "../models/StaffPayrollMonth.js";

export const generatePayrollMonth = async (staffId, year, month) => {
    const staff = await Staff.findById(staffId);

    const monthlySalary = staff.salaryMonthly;

    const daysInMonth = new Date(year, month, 0).getDate();

    const perDaySalary = monthlySalary / daysInMonth;

    const startDate = `${year}-${String(month).padStart(2, "0")}-01`;
    const endDate = `${year}-${String(month).padStart(2, "0")}-${daysInMonth}`;

    const attendance = await StaffAttendance.find({
        staffId,
        dateKey: { $gte: startDate, $lte: endDate },
    });

    let presentDays = 0;
    let halfDays = 0;
    let weekOffDays = 0;
    let holidays = 0;

    attendance.forEach((a) => {
        if (a.attendanceStatus === "PRESENT") presentDays++;
        if (a.attendanceStatus === "HALF_DAY") halfDays++;
        if (a.attendanceStatus === "WEEK_OFF") weekOffDays++;
    });

    const paidDays =
        presentDays +
        weekOffDays +
        holidays +
        halfDays * 0.5;

    const lopDays = daysInMonth - paidDays;

    const grossSalary = paidDays * perDaySalary;

    const payroll = await StaffPayrollMonth.findOneAndUpdate(
        {
            staffId,
            year,
            month,
        },
        {
            staffId,
            year,
            month,
            monthlySalary,
            perDaySalary,
            presentDays,
            halfDays,
            weekOffDays,
            holidays,
            lopDays,
            grossSalary,
            netPayable: grossSalary,
        },
        {
            upsert: true,
            new: true,
        }
    );

    return payroll;
};