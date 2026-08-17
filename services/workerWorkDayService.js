import WorkerWorkDay from "../models/WorkerWorkDay.js";
import AttendanceSession from "../models/AttendanceSession.js";
import { toDateKey } from "../utils/geo.js";
import { calculateProvisionalAttendanceSettlement } from "./attendanceProvisionalSettlement.service.js";

/*
==================================================
CONSTRUCTION WORKER WAGE CONFIG
==================================================

IMPORTANT:
Set these fallback values according to your business.

If worker has no explicit wage field,
system will use these shift-based defaults.
*/
const CONSTRUCTION_WAGE_FALLBACK = {
    SHIFT_07_19: {
        fullDayWage: 900,   // <-- change as needed
        halfDayWage: 450,
    },
    SHIFT_09_18: {
        fullDayWage: 700,
        halfDayWage: 350,
    },
    SHIFT_10_18: {
        fullDayWage: 700,   // legacy compatibility
        halfDayWage: 350,
    },
};

/*
==================================================
HELPERS
==================================================
*/

function num(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
}

function round2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
}

function firstValidNumber(...vals) {
    for (const v of vals) {
        const n = Number(v);
        if (Number.isFinite(n) && n > 0) return n;
    }
    return null;
}

function minutesFromHHMM(hhmm) {
    if (!hhmm) return null;
    const [h, m] = String(hhmm).split(":").map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
    return h * 60 + m;
}

function shiftTypeToExpectedShift(shiftType) {
    if (shiftType === "SHIFT_07_19") return "A";
    return "C";
}

function getDefaultFullDayMinsByShift(shiftType) {
    // Construction rule:
    // SHIFT_07_19 => 12 hrs minus 1 hr lunch = 660 mins
    // SHIFT_09_18 => 9 hrs minus 1 hr lunch = 480 mins
    // legacy SHIFT_10_18 => 8 hrs minus 1 hr lunch = 420 mins
    if (shiftType === "SHIFT_07_19") return 660;
    if (shiftType === "SHIFT_10_18") return 420;
    return 480;
}

function getPlannedWorkMins(shift) {
    const s = minutesFromHHMM(shift?.startHHMM);
    const e = minutesFromHHMM(shift?.endHHMM);
    if (s == null || e == null) return null;

    let planned = e - s;

    const ls = minutesFromHHMM(shift?.lunchStartHHMM);
    const le = minutesFromHHMM(shift?.lunchEndHHMM);

    if (ls != null && le != null && le > ls) {
        planned -= (le - ls);
    }

    return planned;
}

function computeDayStatus({ workMins, minFullDayMins, minHalfDayMins }) {
    const w = Math.max(0, Number(workMins) || 0);
    const full = Number(minFullDayMins) || 0;
    const half = Number(minHalfDayMins) || Math.floor(full / 2);

    if (w >= full) return "FULL";
    if (w >= half) return "HALF";
    return "ABSENT";
}

/*
==================================================
CONSTRUCTION WAGE RESOLUTION
==================================================

DO NOT USE monthly payroll here.
This is construction-worker attendance wage logic.
*/
function resolveConstructionWage(worker, shiftType) {
    const payroll = worker?.payroll || {};

    // Try to resolve wage from worker-level fields first
    const resolvedPerDayWage = firstValidNumber(
        worker?.perDayWage,
        worker?.dailyWage,
        worker?.wagePerDay,
        worker?.baseWage,
        worker?.dayWage,
        worker?.ratePerDay,

        payroll?.constructionPerDayWage,
        payroll?.workerPerDayWage,
        payroll?.dailyWage,
        payroll?.dayWage,
        payroll?.perDayRate
    );

    const resolvedHalfDayWage = firstValidNumber(
        worker?.halfDayWage,
        worker?.halfWage,
        payroll?.halfDayWage
    );

    const resolvedOtRate = firstValidNumber(
        worker?.overtimeHourlyRate,
        worker?.otRatePerHour,
        worker?.hourlyOvertimeRate,

        payroll?.overtimeHourlyRate,
        payroll?.overtimeRatePerHour,
        payroll?.otRatePerHour
    ) || 0;

    const fallback = CONSTRUCTION_WAGE_FALLBACK[shiftType] || CONSTRUCTION_WAGE_FALLBACK.SHIFT_09_18;

    const fullDayWage = resolvedPerDayWage || fallback.fullDayWage;
    const halfDayWage = resolvedHalfDayWage || round2(fullDayWage / 2);

    return {
        fullDayWage,
        halfDayWage,
        overtimeRatePerHour: resolvedOtRate,
        source: resolvedPerDayWage ? "WORKER_FIELD" : "SHIFT_FALLBACK",
    };
}

function computeBasePay({ dayStatus, fullDayWage, halfDayWage }) {
    if (dayStatus === "FULL") return round2(fullDayWage);
    if (dayStatus === "HALF") return round2(halfDayWage);
    return 0;
}

async function normalizeArgs(args) {
    const worker = args?.worker;
    const dateKey = args?.dateKey || (args?.checkInAt ? toDateKey(args.checkInAt) : null);

    if (!worker || !dateKey) {
        throw new Error("upsertWorkerWorkDayFromAttendance: worker and dateKey are required");
    }

    let session = args?.session;

    if (!session && args?.attendanceSessionId) {
        session = await AttendanceSession.findById(args.attendanceSessionId).lean();
    }

    if (!session) {
        session = {
            checkInAt: args?.checkInAt ? new Date(args.checkInAt) : null,
            checkOutAt: args?.checkOutAt ? new Date(args.checkOutAt) : null,
            workMins: null,
            durationMins: null,
            shift: null,
            status: args?.checkOutAt ? "CLOSED" : "OPEN",
            checkoutType: args?.checkoutType || null,
            locationId: args?.locationId || null,
            dayStatus: args?.dayStatus || null,
            activeLocationId: args?.locationId || null,
        };
    }

    const location = args?.location || null;
    const dayStatusOverride = args?.dayStatusOverride || null;
    const dayBonusOverride =
        args?.dayBonusOverride != null ? Number(args.dayBonusOverride) : null;

    return {
        worker,
        session,
        location,
        dateKey,
        dayStatusOverride,
        dayBonusOverride,
    };
}

/*
==================================================
MAIN UPSERT
==================================================
*/
export async function upsertWorkerWorkDayFromAttendance(args) {
    const {
        worker,
        session,
        location,
        dateKey,
        dayStatusOverride,
        dayBonusOverride,
    } = await normalizeArgs(args);

    /*
    ----------------------------------------------
    WORK MINUTES
    ----------------------------------------------
    */
    let workMins = num(session?.workMins);

    if (workMins == null) {
        workMins = num(session?.durationMins);
    }

    if (workMins == null) {
        const ci = session?.checkInAt ? new Date(session.checkInAt) : null;
        const co = session?.checkOutAt ? new Date(session.checkOutAt) : null;

        if (ci && co) {
            workMins = Math.max(0, Math.round((co - ci) / 60000));
        } else {
            workMins = 0;
        }
    }

    /*
    ----------------------------------------------
    SHIFT / THRESHOLDS
    ----------------------------------------------
    */
    const shiftType =
        session?.shift?.type ||
        worker?.payroll?.shiftType ||
        "SHIFT_09_18";

    const expectedShift = shiftTypeToExpectedShift(shiftType);

    const plannedWorkMins =
        num(getPlannedWorkMins(session?.shift)) ||
        getDefaultFullDayMinsByShift(shiftType);

    const minFullDayMins =
        firstValidNumber(
            worker?.minFullDayMins,
            worker?.payroll?.minFullDayMins,
            plannedWorkMins
        ) || plannedWorkMins;

    const minHalfDayMins =
        firstValidNumber(
            worker?.minHalfDayMins,
            worker?.payroll?.minHalfDayMins,
            Math.floor(minFullDayMins / 2)
        ) || Math.floor(minFullDayMins / 2);

    /*
    ----------------------------------------------
    DAY STATUS
    ----------------------------------------------
    */
    let dayStatus = String(session?.dayStatus || "").trim().toUpperCase();

    if (!["FULL", "HALF", "ABSENT"].includes(dayStatus)) {
        dayStatus = computeDayStatus({
            workMins,
            minFullDayMins,
            minHalfDayMins,
        });
    }

    if (["FULL", "HALF", "ABSENT"].includes(String(dayStatusOverride || "").toUpperCase())) {
        dayStatus = String(dayStatusOverride).toUpperCase();
    }

    /*
    ----------------------------------------------
    WAGE RESOLUTION
    ----------------------------------------------
    */
    const executionPaymentType = String(session?.executionJob?.paymentType || "").toUpperCase();
    const isTargetJob = executionPaymentType === "TARGET_BASED";
    const isHajariJob = executionPaymentType === "HAJARI_BASED";

    const snapshotHajariRate = firstValidNumber(args?.workerPaymentSnapshot?.hajariRate);
    const wage = resolveConstructionWage(worker, shiftType);
    if (isHajariJob && snapshotHajariRate) {
        wage.fullDayWage = snapshotHajariRate;
        wage.halfDayWage = round2(snapshotHajariRate / 2);
        wage.source = "EXECUTION_JOB_SNAPSHOT";
    }

    const basePay = isTargetJob
        ? 0
        : computeBasePay({
            dayStatus,
            fullDayWage: wage.fullDayWage,
            halfDayWage: wage.halfDayWage,
        });

    /*
    ----------------------------------------------
    OVERTIME
    ----------------------------------------------
    */
    const overtimeMins = Math.max(0, workMins - plannedWorkMins);
    const otPay =
        !isTargetJob && wage.overtimeRatePerHour > 0
            ? (overtimeMins / 60) * wage.overtimeRatePerHour
            : 0;

    const dayWage = round2(basePay);
    const OT = round2(otPay);

    /*
    ----------------------------------------------
    BONUS
    ----------------------------------------------
    */
    let dayBonus = 0;

    if (dayBonusOverride != null && Number.isFinite(dayBonusOverride)) {
        dayBonus = round2(dayBonusOverride);
    } else if (session?.dayBonus != null && Number.isFinite(Number(session.dayBonus))) {
        dayBonus = round2(Number(session.dayBonus));
    } else {
        const prev = await WorkerWorkDay.findOne({ workerId: worker._id, dateKey })
            .select({ dayBonus: 1 })
            .lean();

        dayBonus = round2(Number(prev?.dayBonus || 0));
    }

    const provisionalSettlement = await calculateProvisionalAttendanceSettlement({
        worker,
        session,
        workerPaymentSnapshot: args?.workerPaymentSnapshot,
        dayStatus,
        workedMins: workMins,
    });

    const effectiveDayWage = isTargetJob ? 0 : provisionalSettlement.grossAmount;
    const effectiveOT = provisionalSettlement.overtimeAmount;
    const dayTotal = round2(provisionalSettlement.netAmount + dayBonus);

    /*
    ----------------------------------------------
    OUTCOME
    ----------------------------------------------
    */
    let actualOutcome = "ABSENT";
    if (dayStatus === "FULL") actualOutcome = `${expectedShift}_FULL`;
    else if (dayStatus === "HALF") actualOutcome = `${expectedShift}_HALF`;

    /*
    ----------------------------------------------
    DEBUG
    ----------------------------------------------
    */
    console.log("WORKDAY PAY DEBUG", {
        workerId: String(worker?._id || ""),
        shiftType,
        workMins,
        plannedWorkMins,
        minFullDayMins,
        minHalfDayMins,
        dayStatus,
        wageSource: wage.source,
        fullDayWage: wage.fullDayWage,
        halfDayWage: wage.halfDayWage,
        overtimeRatePerHour: wage.overtimeRatePerHour,
        dayWage: effectiveDayWage,
        OT: effectiveOT,
        dayBonus,
        dayTotal,
        lateCheckInMins: provisionalSettlement.lateCheckInMins,
        earlyCheckOutMins: provisionalSettlement.earlyCheckOutMins,
        deductionTotal: provisionalSettlement.deductionTotal,
        rateSource: provisionalSettlement.rateSource,
    });

    /*
    ----------------------------------------------
    UPSERT
    ----------------------------------------------
    */
    const update = {
        workerId: worker._id,
        dateKey,
        expectedShift,
        actualOutcome,
        onTime: true,
        attendanceContext: session?.attendanceContext || (session?.executionJob?.executionJobId ? "JOB" : "NORMAL"),
        policyVersion: session?.shift?.policyVersion || "ATTENDANCE_POLICY_V1",
        calculationVersion: session?.paymentPolicySnapshot?.calculationVersion || "WORKDAY_CALCULATION_V1",

        dayWage: effectiveDayWage,
        dayBonus,
        OT: effectiveOT,
        dayTotal,

        shiftType,
        minutesWorked: workMins,

        checkInAt: session?.checkInAt || null,
        checkOutAt: session?.checkOutAt || null,

        sourceSessionId: session?._id || undefined,
        locationId:
            location?._id ||
            session?.activeLocationId ||
            session?.locationId ||
            null,
        executionJobId: session?.executionJob?.executionJobId || null,
        executionJobAssignmentId: session?.executionJob?.assignmentId || null,
        paymentType: executionPaymentType,
        earningTreatment: isTargetJob
            ? "TARGET_PARTICIPATION_ONLY"
            : isHajariJob
                ? "DAILY_HAJARI"
                : "STANDARD_ATTENDANCE",
        attendanceCalculation: {
            requiredWorkMins: provisionalSettlement.requiredWorkMins,
            workedMins: provisionalSettlement.workedMins,
            lateCheckInMins: provisionalSettlement.lateCheckInMins,
            earlyCheckOutMins: provisionalSettlement.earlyCheckOutMins,
            grossAmount: provisionalSettlement.grossAmount,
            overtimeAmount: provisionalSettlement.overtimeAmount,
            rateSource: provisionalSettlement.rateSource,
            deductionTotal: provisionalSettlement.deductionTotal,
            bonusTotal: dayBonus,
            netAmount: dayTotal,
            status: provisionalSettlement.status,
            adjustments: provisionalSettlement.adjustments,
            calculatedAt: provisionalSettlement.calculatedAt,
            calculationVersion: provisionalSettlement.calculationVersion,
        },
        verification: {
            status: "PENDING",
            supervisorId: null,
            verifiedAt: null,
            note: "",
        },

        notes: isTargetJob
            ? "TARGET_JOB_ATTENDANCE_ONLY"
            : session?.checkoutType === "EMERGENCY" ? "EMERGENCY_CHECKOUT" : "",
    };

    const doc = await WorkerWorkDay.findOneAndUpdate(
        { workerId: worker._id, dateKey },
        { $set: update },
        { new: true, upsert: true, setDefaultsOnInsert: true }
    );

    return doc;
}