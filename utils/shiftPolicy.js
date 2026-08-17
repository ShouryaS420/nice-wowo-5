// backend/utils/shiftPolicy.js
// Phase 1 attendance-policy contract. This module is the single source of truth
// for new attendance sessions. Legacy SHIFT_10_18 remains readable.

export const ATTENDANCE_POLICY_VERSION = "ATTENDANCE_POLICY_V2";

export const ATTENDANCE_CONTEXT = Object.freeze({
    NORMAL: "NORMAL",
    JOB: "JOB",
});

export const SHIFT_CODES = Object.freeze({
    SHIFT_07_19: "SHIFT_07_19",
    SHIFT_09_18: "SHIFT_09_18",
    // Historical sessions may still contain this value.
    SHIFT_10_18: "SHIFT_10_18",
});

export const SHIFT_MASTER = Object.freeze({
    SHIFT_07_19: {
        code: "SHIFT_07_19",
        legacyPayrollCode: "A",
        startHHMM: "07:00",
        endHHMM: "19:00",
        lunchStartHHMM: "13:00",
        lunchEndHHMM: "14:00",
        defaultMinFullDayMins: 660,
        defaultMinHalfDayMins: 330,
    },
    SHIFT_09_18: {
        code: "SHIFT_09_18",
        legacyPayrollCode: "C",
        startHHMM: "09:00",
        endHHMM: "18:00",
        lunchStartHHMM: "13:00",
        lunchEndHHMM: "14:00",
        defaultMinFullDayMins: 480,
        defaultMinHalfDayMins: 240,
    },
    // Read-only compatibility policy for existing workers/sessions.
    SHIFT_10_18: {
        code: "SHIFT_10_18",
        legacyPayrollCode: "C",
        startHHMM: "10:00",
        endHHMM: "18:00",
        lunchStartHHMM: "13:00",
        lunchEndHHMM: "14:00",
        defaultMinFullDayMins: 420,
        defaultMinHalfDayMins: 210,
        legacy: true,
    },
});


export const AUTO_CHECK_IN_WINDOWS = Object.freeze({
    SHIFT_07_19: { openHHMM: "06:00", closeHHMM: "08:00" },
    SHIFT_09_18: { openHHMM: "08:00", closeHHMM: "10:00" },
});

export const DEFAULT_ATTENDANCE_RULES = Object.freeze({
    graceInEarlyMins: 60,
    graceInLateMins: 60,
    earlyCheckoutGraceMins: 10,
    checkoutWindowMins: 150,
    allowEmergencyCheckout: false,
    requireAssignment: true,
    deductionMode: "PROPORTIONAL_MINUTES",
    overtimeMode: "APPROVAL_REQUIRED",
});

export function minutesFromHHMM(hhmm) {
    if (!hhmm) return null;
    const [hh, mm] = String(hhmm).split(":").map(Number);
    if (!Number.isFinite(hh) || !Number.isFinite(mm)) return null;
    if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
    return hh * 60 + mm;
}

export function hhmmFromMinutes(totalMins) {
    if (!Number.isFinite(Number(totalMins))) return null;
    const m = ((Number(totalMins) % 1440) + 1440) % 1440;
    const hh = String(Math.floor(m / 60)).padStart(2, "0");
    const mm = String(Math.floor(m % 60)).padStart(2, "0");
    return `${hh}:${mm}`;
}

export function normalizeShiftType(value, { preserveLegacy = true } = {}) {
    const raw = String(value || "").trim().toUpperCase();
    if (raw === SHIFT_CODES.SHIFT_07_19) return SHIFT_CODES.SHIFT_07_19;
    if (raw === SHIFT_CODES.SHIFT_09_18) return SHIFT_CODES.SHIFT_09_18;
    if (raw === SHIFT_CODES.SHIFT_10_18) {
        return preserveLegacy ? SHIFT_CODES.SHIFT_10_18 : SHIFT_CODES.SHIFT_09_18;
    }
    return SHIFT_CODES.SHIFT_09_18;
}

export function getShiftDefinition(shiftType, options) {
    const normalized = normalizeShiftType(shiftType, options);
    return SHIFT_MASTER[normalized] || SHIFT_MASTER.SHIFT_09_18;
}

/**
 * Selects the shift for a new check-in from the worker's IST check-in time.
 * 06:00 <= time < 08:00  => SHIFT_07_19
 * 08:00 <= time <= 10:00 => SHIFT_09_18
 *
 * 08:00 belongs to SHIFT_09_18 so the two windows never overlap. Existing
 * open/historical sessions keep their stored shift and are not reclassified.
 */
export function resolveAutoShiftTypeForCheckInMinutes(nowMins) {
    const current = Number(nowMins);
    if (!Number.isFinite(current)) return null;

    const sevenOpen = minutesFromHHMM(AUTO_CHECK_IN_WINDOWS.SHIFT_07_19.openHHMM);
    const sevenClose = minutesFromHHMM(AUTO_CHECK_IN_WINDOWS.SHIFT_07_19.closeHHMM);
    const nineOpen = minutesFromHHMM(AUTO_CHECK_IN_WINDOWS.SHIFT_09_18.openHHMM);
    const nineClose = minutesFromHHMM(AUTO_CHECK_IN_WINDOWS.SHIFT_09_18.closeHHMM);

    if (current >= sevenOpen && current < sevenClose) return SHIFT_CODES.SHIFT_07_19;
    if (current >= nineOpen && current <= nineClose) return SHIFT_CODES.SHIFT_09_18;
    return null;
}

export function getAutomaticCheckInWindows() {
    return {
        SHIFT_07_19: {
            ...AUTO_CHECK_IN_WINDOWS.SHIFT_07_19,
            openMins: minutesFromHHMM(AUTO_CHECK_IN_WINDOWS.SHIFT_07_19.openHHMM),
            closeMins: minutesFromHHMM(AUTO_CHECK_IN_WINDOWS.SHIFT_07_19.closeHHMM),
        },
        SHIFT_09_18: {
            ...AUTO_CHECK_IN_WINDOWS.SHIFT_09_18,
            openMins: minutesFromHHMM(AUTO_CHECK_IN_WINDOWS.SHIFT_09_18.openHHMM),
            closeMins: minutesFromHHMM(AUTO_CHECK_IN_WINDOWS.SHIFT_09_18.closeHHMM),
        },
    };
}

export function shiftTypeToLegacyPayrollCode(shiftType) {
    return getShiftDefinition(shiftType).legacyPayrollCode;
}

export function getPlannedWorkMinutes(shift) {
    const start = minutesFromHHMM(shift?.startHHMM);
    const end = minutesFromHHMM(shift?.endHHMM);
    if (start == null || end == null) return null;

    let total = end >= start ? end - start : 1440 - start + end;
    const lunchStart = minutesFromHHMM(shift?.lunchStartHHMM);
    const lunchEnd = minutesFromHHMM(shift?.lunchEndHHMM);
    if (lunchStart != null && lunchEnd != null && lunchEnd > lunchStart) {
        total -= lunchEnd - lunchStart;
    }
    return Math.max(0, total);
}

export function resolveShiftForVendor(vendor, overrides = {}) {
    const vendorType = vendor?.payroll?.shiftType;
    const type = normalizeShiftType(overrides.shiftType || vendorType, {
        preserveLegacy: true,
    });
    const base = getShiftDefinition(type);
    const policy = vendor?.attendancePolicy || {};

    return {
        policyVersion: ATTENDANCE_POLICY_VERSION,
        type,
        legacyPayrollCode: base.legacyPayrollCode,
        startHHMM: overrides.startHHMM || vendor?.payroll?.shiftStart || base.startHHMM,
        endHHMM: overrides.endHHMM || vendor?.payroll?.shiftEnd || base.endHHMM,
        lunchStartHHMM: overrides.lunchStartHHMM || vendor?.payroll?.lunchStart || base.lunchStartHHMM,
        lunchEndHHMM: overrides.lunchEndHHMM || vendor?.payroll?.lunchEnd || base.lunchEndHHMM,
        graceInEarlyMins: Number(overrides.graceInEarlyMins ?? policy.graceInEarlyMins ?? DEFAULT_ATTENDANCE_RULES.graceInEarlyMins),
        graceInLateMins: Number(overrides.graceInLateMins ?? policy.graceInLateMins ?? DEFAULT_ATTENDANCE_RULES.graceInLateMins),
        earlyCheckoutGraceMins: Number(overrides.earlyCheckoutGraceMins ?? policy.earlyCheckoutGraceMins ?? DEFAULT_ATTENDANCE_RULES.earlyCheckoutGraceMins),
        graceOutLateMins: Number(overrides.graceOutLateMins ?? policy.graceOutLateMins ?? DEFAULT_ATTENDANCE_RULES.checkoutWindowMins),
        allowEmergencyCheckout: Boolean(overrides.allowEmergencyCheckout ?? policy.allowEmergencyCheckout ?? DEFAULT_ATTENDANCE_RULES.allowEmergencyCheckout),
        requireAssignment: Boolean(overrides.requireAssignment ?? policy.requireAssignment ?? DEFAULT_ATTENDANCE_RULES.requireAssignment),
        deductionMode: String(overrides.deductionMode || policy.deductionMode || DEFAULT_ATTENDANCE_RULES.deductionMode),
        overtimeMode: String(overrides.overtimeMode || policy.overtimeMode || DEFAULT_ATTENDANCE_RULES.overtimeMode),
        defaultMinFullDayMins: Number(vendor?.payroll?.minFullDayMins || base.defaultMinFullDayMins),
        defaultMinHalfDayMins: Number(vendor?.payroll?.minHalfDayMins || base.defaultMinHalfDayMins),
    };
}

export function computeCheckInWindow(shift) {
    const start = minutesFromHHMM(shift?.startHHMM);
    if (start == null) return null;
    const openMins = start - Number(shift?.graceInEarlyMins ?? DEFAULT_ATTENDANCE_RULES.graceInEarlyMins);
    const closeMins = start + Number(shift?.graceInLateMins ?? DEFAULT_ATTENDANCE_RULES.graceInLateMins);
    return {
        openMins,
        closeMins,
        openHHMM: hhmmFromMinutes(openMins),
        closeHHMM: hhmmFromMinutes(closeMins),
    };
}

export function computeCheckOutWindow(shift) {
    const end = minutesFromHHMM(shift?.endHHMM);
    if (end == null) return null;
    const openMins = end - Number(shift?.earlyCheckoutGraceMins ?? 0);
    const closeMins = end + Number(shift?.graceOutLateMins ?? DEFAULT_ATTENDANCE_RULES.checkoutWindowMins);
    return {
        openMins,
        closeMins,
        openHHMM: hhmmFromMinutes(openMins),
        closeHHMM: hhmmFromMinutes(closeMins),
    };
}

export function buildShiftPolicySnapshot(shift) {
    if (!shift) return null;
    return {
        policyVersion: shift.policyVersion || ATTENDANCE_POLICY_VERSION,
        type: shift.type,
        legacyPayrollCode: shift.legacyPayrollCode || shiftTypeToLegacyPayrollCode(shift.type),
        startHHMM: shift.startHHMM,
        endHHMM: shift.endHHMM,
        lunchStartHHMM: shift.lunchStartHHMM,
        lunchEndHHMM: shift.lunchEndHHMM,
        graceInEarlyMins: Number(shift.graceInEarlyMins || 0),
        graceInLateMins: Number(shift.graceInLateMins || 0),
        earlyCheckoutGraceMins: Number(shift.earlyCheckoutGraceMins || 0),
        graceOutLateMins: Number(shift.graceOutLateMins || 0),
        deductionMode: shift.deductionMode || DEFAULT_ATTENDANCE_RULES.deductionMode,
        overtimeMode: shift.overtimeMode || DEFAULT_ATTENDANCE_RULES.overtimeMode,
    };
}
