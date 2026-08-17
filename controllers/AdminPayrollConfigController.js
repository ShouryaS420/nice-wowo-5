import PayrollConfig from "../models/PayrollConfig.js";

function defaultConfig() {
    return {
        key: "ACTIVE",
        policyVersion: "ATTENDANCE_POLICY_V2",
        calculationVersion: "WORKDAY_CALCULATION_V1",
        shifts: {
            A: {
                code: "A",
                shiftType: "SHIFT_07_19",
                startHHMM: "07:00",
                endHHMM: "19:00",
                lunchStartHHMM: "13:00",
                lunchEndHHMM: "14:00",
                multiplier: 1.5,
                minFullDayMins: 660,
                minHalfDayMins: 330,
            },
            C: {
                code: "C",
                shiftType: "SHIFT_09_18",
                startHHMM: "09:00",
                endHHMM: "18:00",
                lunchStartHHMM: "13:00",
                lunchEndHHMM: "14:00",
                multiplier: 1,
                minFullDayMins: 480,
                minHalfDayMins: 240,
            },
        },
        attendancePolicy: {
            graceInEarlyMins: 60,
            graceInLateMins: 60,
            earlyCheckoutGraceMins: 10,
            checkoutWindowMins: 150,
            deductionMode: "PROPORTIONAL_MINUTES",
            overtimeMode: "APPROVAL_REQUIRED",
            requireAssignment: true,
            allowEmergencyCheckout: false,
        },
        graceMinsLate: 60,
        wageMatrix: {
            HELPER: { L1: 0, L2: 0, L3: 0, L4: 0 },
            SEMISKILLED: { L1: 0, L2: 0, L3: 0, L4: 0 },
            SKILLED: { L1: 0, L2: 0, L3: 0, L4: 0 },
            EXPERT: { L1: 0, L2: 0, L3: 0, L4: 0 },
        },
        dailyComplianceBonusAmount: 50,
        attendanceStreakBonus: { HELPER: 0, SEMISKILLED: 0, SKILLED: 0, EXPERT: 0 },
        safetyBonus: {
            enabled: false,
            defaultAmount: 0,
            requiresSupervisorVerification: true,
        },
        attendance30Bonus: {
            enabled: false,
            qualifyingDays: 30,
            requiresSupervisorVerification: true,
            halfDayQualifies: false,
            cooldownDays: 30,
            amountsBySkill: { HELPER: 0, SEMISKILLED: 0, SKILLED: 0, EXPERT: 0 },
        },
    };
}

export async function getPayrollConfig(req, res) {
    const config = await PayrollConfig.findOne({ key: "ACTIVE" }).lean();
    return res.json(config || defaultConfig());
}

export async function savePayrollConfig(req, res) {
    try {
        const adminId = req.admin?._id || null;
        const body = req.body || {};

        if (!body.shifts?.A || !body.shifts?.C) {
            return res.status(400).json({ success: false, error: "Missing shifts A/C" });
        }
        if (!body.wageMatrix?.HELPER || !body.wageMatrix?.SEMISKILLED || !body.wageMatrix?.SKILLED) {
            return res.status(400).json({ success: false, error: "Missing wageMatrix" });
        }

        const normalizeShift = (code, shift, defaults) => ({
            code,
            shiftType: shift.shiftType || defaults.shiftType,
            startHHMM: shift.startHHMM || shift.start || defaults.startHHMM,
            endHHMM: shift.endHHMM || shift.end || defaults.endHHMM,
            lunchStartHHMM: shift.lunchStartHHMM || defaults.lunchStartHHMM,
            lunchEndHHMM: shift.lunchEndHHMM || defaults.lunchEndHHMM,
            multiplier: Number(shift.multiplier ?? defaults.multiplier),
            minFullDayMins: Number(shift.minFullDayMins ?? defaults.minFullDayMins),
            minHalfDayMins: Number(shift.minHalfDayMins ?? defaults.minHalfDayMins),
        });

        const defaults = defaultConfig();
        const attendancePolicy = {
            ...defaults.attendancePolicy,
            ...(body.attendancePolicy || {}),
        };
        attendancePolicy.graceInEarlyMins = Number(attendancePolicy.graceInEarlyMins);
        attendancePolicy.graceInLateMins = Number(attendancePolicy.graceInLateMins);
        attendancePolicy.earlyCheckoutGraceMins = Number(attendancePolicy.earlyCheckoutGraceMins);
        attendancePolicy.checkoutWindowMins = Number(attendancePolicy.checkoutWindowMins);
        attendancePolicy.allowEmergencyCheckout = false;

        const normalized = {
            key: "ACTIVE",
            policyVersion: body.policyVersion || defaults.policyVersion,
            calculationVersion: body.calculationVersion || defaults.calculationVersion,
            graceMinsLate: Number(body.graceMinsLate ?? attendancePolicy.graceInLateMins),
            dailyComplianceBonusAmount: Number(body.dailyComplianceBonusAmount ?? 50),
            attendancePolicy,
            shifts: {
                A: normalizeShift("A", body.shifts.A, defaults.shifts.A),
                C: normalizeShift("C", body.shifts.C, defaults.shifts.C),
            },
            wageMatrix: {
                HELPER: body.wageMatrix.HELPER,
                SEMISKILLED: body.wageMatrix.SEMISKILLED,
                SKILLED: body.wageMatrix.SKILLED,
                // Backward compatible with dashboards that do not yet send an
                // EXPERT row. Inherit SKILLED until expert rates are configured.
                EXPERT: body.wageMatrix.EXPERT || body.wageMatrix.SKILLED,
            },
            attendanceStreakBonus: {
                ...defaults.attendanceStreakBonus,
                ...(body.attendanceStreakBonus || {}),
            },
            safetyBonus: { ...defaults.safetyBonus, ...(body.safetyBonus || {}) },
            attendance30Bonus: {
                ...defaults.attendance30Bonus,
                ...(body.attendance30Bonus || {}),
                amountsBySkill: {
                    ...defaults.attendance30Bonus.amountsBySkill,
                    ...(body.attendance30Bonus?.amountsBySkill || {}),
                },
            },
            updatedBy: adminId,
        };

        const config = await PayrollConfig.findOneAndUpdate(
            { key: "ACTIVE" },
            { $set: normalized },
            { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
        );

        return res.json({ success: true, config });
    } catch (error) {
        console.error("savePayrollConfig:", error);
        return res.status(500).json({ success: false, error: error?.message || "Server error" });
    }
}
