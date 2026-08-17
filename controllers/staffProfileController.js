import Staff from "../models/Staff.js";

export const getStaffMe = async (req, res) => {
    try {
        const staff = await Staff.findById(req.staff.staffId)
            .populate("defaultShiftId");

        if (!staff || !staff.isActive) {
            return res.status(404).json({ message: "Staff not found" });
        }

        res.json({
            _id: staff._id,
            name: staff.name,
            mobile: staff.mobile,
            employeeCode: staff.employeeCode,
            role: staff.role,
            joiningDate: staff.joiningDate,
            salaryMonthly: staff.salaryMonthly,
            salaryEffectiveFrom: staff.salaryEffectiveFrom,
            isActive: staff.isActive,
            payrollConfig: staff.payrollConfig,
            defaultShiftId: staff.defaultShiftId,
        });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};