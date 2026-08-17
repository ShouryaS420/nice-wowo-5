import Staff from "../models/Staff.js";
import StaffShift from "../models/StaffShift.js";
import { buildOperationProfilePayload } from "../utils/staffOperationProfileUtils.js";

const normalizePayrollConfig = (input = {}) => ({
    payrollType: "MONTHLY",
    workingDaysMode: ["CALENDAR", "FIXED_26"].includes(input.workingDaysMode)
        ? input.workingDaysMode
        : "CALENDAR",
    weeklyOffPaid:
        typeof input.weeklyOffPaid === "boolean" ? input.weeklyOffPaid : true,
    holidaysPaid:
        typeof input.holidaysPaid === "boolean" ? input.holidaysPaid : true,
    halfDayDeductionMode: "HALF_DAY",
    latePenaltyEnabled:
        typeof input.latePenaltyEnabled === "boolean"
            ? input.latePenaltyEnabled
            : false,
    latePenaltyEveryCount: Number(input.latePenaltyEveryCount ?? 3),
    latePenaltyDeductionDays: Number(input.latePenaltyDeductionDays ?? 0.5),
    allowManualAdjustments:
        typeof input.allowManualAdjustments === "boolean"
            ? input.allowManualAdjustments
            : true,
    overtimeEligible:
        typeof input.overtimeEligible === "boolean"
            ? input.overtimeEligible
            : false,
});

const validateStaffPayload = async (body, isEdit = false, currentId = null) => {
    const {
        name,
        mobile,
        role,
        joiningDate,
        defaultShiftId,
        salaryMonthly,
        salaryEffectiveFrom,
    } = body;

    if (!name?.trim()) return "Name is required";
    if (!mobile?.trim()) return "Mobile is required";
    if (!/^\d{10}$/.test(String(mobile).trim())) return "Valid 10-digit mobile is required";
    // if (!["SITE_SUPERVISOR", "SITE_ENGINEER"].includes(role)) return "Valid role is required";
    if (!joiningDate) return "Joining date is required";
    if (!defaultShiftId || String(defaultShiftId).trim() === "") {
        return "Default shift is required";
    }
    if (!salaryMonthly || Number(salaryMonthly) <= 0) return "Monthly salary is required";
    if (!salaryEffectiveFrom) return "Salary effective date is required";

    const shift = await StaffShift.findById(defaultShiftId);
    if (!shift) return "Selected default shift not found";

    const existingMobile = await Staff.findOne({
        mobile: String(mobile).trim(),
        ...(isEdit ? { _id: { $ne: currentId } } : {}),
    });

    if (existingMobile) return "Mobile number already exists";

    return null;
};

export const createStaff = async (req, res) => {
    try {
        const validationError = await validateStaffPayload(req.body);
        if (validationError) {
            return res.status(400).json({ message: validationError });
        }

        const payload = {
            name: req.body.name.trim(),
            mobile: String(req.body.mobile).trim(),
            employeeCode: req.body.employeeCode?.trim?.() || "",
            role: req.body.role,
            joiningDate: req.body.joiningDate,
            salaryMonthly: Number(req.body.salaryMonthly),
            salaryEffectiveFrom: req.body.salaryEffectiveFrom,
            defaultShiftId: req.body.defaultShiftId,
            isActive:
                typeof req.body.isActive === "boolean" ? req.body.isActive : true,
            payrollConfig: normalizePayrollConfig(req.body.payrollConfig),
        };

        const staff = await Staff.create(payload);

        const populated = await Staff.findById(staff._id).populate("defaultShiftId");

        return res.status(201).json(populated);
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

export const listStaff = async (req, res) => {
    try {
        const { search = "", role, status } = req.query;
        const query = {};

        if (role) query.role = role;
        if (status === "true") query.isActive = true;
        if (status === "false") query.isActive = false;

        if (search?.trim()) {
            query.$or = [
                { name: { $regex: search.trim(), $options: "i" } },
                { mobile: { $regex: search.trim(), $options: "i" } },
                { employeeCode: { $regex: search.trim(), $options: "i" } },
            ];
        }

        const rows = await Staff.find(query)
            .populate("defaultShiftId")
            .sort({ createdAt: -1 });

        return res.json(rows);
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

export const getStaffById = async (req, res) => {
    try {
        const row = await Staff.findById(req.params.id).populate("defaultShiftId");
        if (!row) return res.status(404).json({ message: "Staff not found" });
        return res.json(row);
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

export const updateStaff = async (req, res) => {
    try {
        const staff = await Staff.findById(req.params.id);
        if (!staff) return res.status(404).json({ message: "Staff not found" });

        const validationError = await validateStaffPayload(
            req.body,
            true,
            req.params.id
        );
        if (validationError) {
            return res.status(400).json({ message: validationError });
        }

        staff.name = req.body.name.trim();
        staff.mobile = String(req.body.mobile).trim();
        staff.employeeCode = req.body.employeeCode?.trim?.() || "";
        staff.role = req.body.role;
        staff.joiningDate = req.body.joiningDate;
        staff.salaryMonthly = Number(req.body.salaryMonthly);
        staff.salaryEffectiveFrom = req.body.salaryEffectiveFrom;
        staff.defaultShiftId = req.body.defaultShiftId;
        staff.isActive =
            typeof req.body.isActive === "boolean" ? req.body.isActive : staff.isActive;
        staff.payrollConfig = normalizePayrollConfig(req.body.payrollConfig);

        await staff.save();

        const populated = await Staff.findById(staff._id).populate("defaultShiftId");
        return res.json(populated);
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

export const toggleStaffStatus = async (req, res) => {
    try {
        const staff = await Staff.findById(req.params.id);
        if (!staff) return res.status(404).json({ message: "Staff not found" });

        staff.isActive = !staff.isActive;
        await staff.save();

        return res.json(staff);
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

export const updateStaffDefaultShift = async (req, res) => {
    try {
        const { id } = req.params;
        const { defaultShiftId } = req.body;

        if (!defaultShiftId) {
            return res.status(400).json({ message: "defaultShiftId is required" });
        }

        const shift = await StaffShift.findById(defaultShiftId);
        if (!shift) {
            return res.status(404).json({ message: "Selected shift not found" });
        }

        const staff = await Staff.findById(id);
        if (!staff) {
            return res.status(404).json({ message: "Staff not found" });
        }

        staff.defaultShiftId = defaultShiftId;
        await staff.save();

        const updated = await Staff.findById(id).populate("defaultShiftId");

        res.json(updated);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

export const updateStaffOperationProfile = async (req, res) => {
    try {
        const { staffId } = req.params;

        const staff = await Staff.findById(staffId);

        if (!staff) {
            return res.status(404).json({
                success: false,
                message: "Staff not found.",
            });
        }

        const nextOperationProfile = buildOperationProfilePayload(req.body || {});

        staff.operationProfile = {
            ...(staff.operationProfile?.toObject?.() || staff.operationProfile || {}),
            ...nextOperationProfile,
        };

        await staff.save();

        return res.status(200).json({
            success: true,
            message: "Staff operation profile updated successfully.",
            staff,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: `Server error: ${error.message}`,
        });
    }
};