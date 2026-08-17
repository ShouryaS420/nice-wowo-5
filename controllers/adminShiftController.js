import StaffShift from "../models/StaffShift.js";

const normalizeShiftPayload = (body = {}) => ({
    name: body.name?.trim(),
    shiftStartMin: Number(body.shiftStartMin),
    shiftEndMin: Number(body.shiftEndMin),
    checkInEarlyWindowMin: Number(body.checkInEarlyWindowMin ?? 120),
    checkInLateGraceMin: Number(body.checkInLateGraceMin ?? 40),
    checkOutLateWindowMin: Number(body.checkOutLateWindowMin ?? 45),
    minFullDayMinutes: Number(body.minFullDayMinutes ?? 480),
    minHalfDayMinutes: Number(body.minHalfDayMinutes ?? 240),
    weeklyOffDays: Array.isArray(body.weeklyOffDays)
        ? body.weeklyOffDays.map(Number)
        : [],
    isNightShift: !!body.isNightShift,
    isActive: typeof body.isActive === "boolean" ? body.isActive : true,
});

const validateShiftPayload = (payload) => {
    if (!payload.name) return "Shift name is required";

    if (!Number.isFinite(payload.shiftStartMin)) {
        return "Shift start time is required";
    }

    if (!Number.isFinite(payload.shiftEndMin)) {
        return "Shift end time is required";
    }

    if (payload.shiftStartMin < 0 || payload.shiftStartMin > 1439) {
        return "Invalid shift start time";
    }

    if (payload.shiftEndMin < 0 || payload.shiftEndMin > 1439) {
        return "Invalid shift end time";
    }

    if (payload.checkInEarlyWindowMin < 0) {
        return "Invalid early check-in window";
    }

    if (payload.checkInLateGraceMin < 0) {
        return "Invalid late check-in grace";
    }

    if (payload.checkOutLateWindowMin < 0) {
        return "Invalid late check-out window";
    }

    if (payload.minFullDayMinutes < 0) {
        return "Invalid full day minutes";
    }

    if (payload.minHalfDayMinutes < 0) {
        return "Invalid half day minutes";
    }

    return null;
};

export const createShift = async (req, res) => {
    try {
        const payload = normalizeShiftPayload(req.body);
        const error = validateShiftPayload(payload);

        if (error) {
            return res.status(400).json({ message: error });
        }

        const shift = await StaffShift.create(payload);
        return res.status(201).json(shift);
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

export const listShifts = async (req, res) => {
    try {
        const shifts = await StaffShift.find().sort({ createdAt: -1 });
        return res.json(shifts);
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

export const updateShift = async (req, res) => {
    try {
        const existing = await StaffShift.findById(req.params.id);

        if (!existing) {
            return res.status(404).json({ message: "Shift not found" });
        }

        const payload = normalizeShiftPayload(req.body);
        const error = validateShiftPayload(payload);

        if (error) {
            return res.status(400).json({ message: error });
        }

        Object.assign(existing, payload);
        await existing.save();

        return res.json(existing);
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

export const toggleShiftStatus = async (req, res) => {
    try {
        const shift = await StaffShift.findById(req.params.id);

        if (!shift) {
            return res.status(404).json({ message: "Shift not found" });
        }

        shift.isActive = !shift.isActive;
        await shift.save();

        return res.json(shift);
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};