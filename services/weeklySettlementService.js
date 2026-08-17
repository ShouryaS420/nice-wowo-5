// backend/services/weeklySettlementService.js
import WorkerWorkDay from "../models/WorkerWorkDay.js";
import WorkerWeeklySettlement from "../models/WorkerWeeklySettlement.js";
import { getActivePayrollConfig, getBasicDailyWageFromMatrix } from "./payrollConfigService.js";
import { computeAttendance30Bonus } from "./attendanceBonusService.js";

// ✅ Add this import IF the model exists
// If you don't have this model file yet, follow "Option B" below.
import WorkerIncentiveEvent from "../models/WorkerIncentiveEvent.js";

/**
 * Utility: get Monday of current IST week
 */
export function getCurrentWeekStartKey() {
    const now = new Date();
    const ist = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
    const day = ist.getDay(); // 0=Sun,1=Mon,...6=Sat
    const diff = (day === 0 ? -6 : 1) - day; // move to Monday
    ist.setDate(ist.getDate() + diff);
    return ist.toISOString().slice(0, 10);
}

function addDays(dateKey, n) {
    const d = new Date(dateKey + "T00:00:00");
    d.setDate(d.getDate() + n);
    return d.toISOString().slice(0, 10);
}

export async function computeWeeklySettlement({ worker, weekStartKey }) {
    const cfg = await getActivePayrollConfig();

    const startKey = weekStartKey || getCurrentWeekStartKey();
    const endKey = addDays(startKey, 5); // Monday to Saturday

    // If already finalized/paid, return frozen record
    const existing = await WorkerWeeklySettlement.findOne({
        workerId: worker._id,
        weekStartKey: startKey,
    }).lean();

    if (existing && existing.locked) {
        return existing;
    }

    // ✅ Always lean + only fields you need (reduces memory)
    const days = await WorkerWorkDay.find({
        workerId: worker._id,
        dateKey: { $gte: startKey, $lte: endKey },
        // Target jobs use attendance only and must never enter hajari settlement.
        earningTreatment: { $ne: "TARGET_PARTICIPATION_ONLY" },
    })
        .select({
            actualOutcome: 1,
            dayWage: 1,
            dayBonus: 1,
            OT: 1,
            dayTotal: 1,
            attendanceCalculation: 1,
            earningTreatment: 1,
            dateKey: 1,
        })
        .lean();

    let shiftA_days = 0;
    let shiftC_days = 0;
    let subshift_days = 0;
    let absent_days = 0;

    let grossPay = 0;
    let overtimeTotal = 0;
    let complianceBonusTotal = 0;

    // ✅ Robust outcome parsing (supports ABSENT + *_ABSENT legacy)
    for (const d of days) {
        const out = String(d.actualOutcome || "");
        const isAbsent = out === "ABSENT" || out.endsWith("_ABSENT");

        if (out === "A_FULL") shiftA_days++;
        else if (out === "C_FULL") shiftC_days++;
        else if (out === "SUBSHIFT") subshift_days++;
        else if (isAbsent) absent_days++;

        const calc = d.attendanceCalculation || {};
        grossPay += Number(calc.grossAmount ?? d.dayWage ?? 0);
        overtimeTotal += Number(calc.overtimeAmount ?? d.OT ?? 0);
        complianceBonusTotal += Number(calc.bonusTotal ?? d.dayBonus ?? 0);
    }

    const daysWorked = shiftA_days + shiftC_days + subshift_days;

    // -------------------------
    // ✅ Incentives (FIXED)
    // - Query ONCE per week (not inside daily loop)
    // - Project only needed fields
    // - Lean
    // -------------------------
    let incentiveTotal = 0;
    let incentiveBreakdown = [];

    try {
        if (WorkerIncentiveEvent) {
            const events = await WorkerIncentiveEvent.find({
                workerId: worker._id,
                effectiveDateKey: { $gte: startKey, $lte: endKey },
                status: "APPROVED",
            })
                .select({ amount: 1, title: 1, type: 1, effectiveDateKey: 1 })
                .lean();

            incentiveTotal = events.reduce((acc, e) => acc + Number(e?.amount || 0), 0);

            // keep small snapshot (avoid huge memory)
            incentiveBreakdown = events.slice(0, 20).map((e) => ({
                type: e.type || "INCENTIVE",
                title: e.title || "",
                effectiveDateKey: e.effectiveDateKey,
                amount: Number(e.amount || 0),
            }));
        }
    } catch (e) {
        console.warn("[WeeklySettlement] incentive compute skipped:", e?.message || e);
        incentiveTotal = 0;
        incentiveBreakdown = [];
    }

    // Attendance 30-day bonus
    let attendance30Bonus = 0;
    try {
        const bonusResult = await computeAttendance30Bonus({
            worker,
            uptoDateKey: endKey,
        });

        if (bonusResult.eligible) {
            attendance30Bonus = Number(bonusResult.amount || 0);

            worker.lastAttendanceBonusAwardedAt = new Date();
            worker.attendanceStreakCount = 30;
            await worker.save();
        }
    } catch (e) {
        console.error("[Attendance30Bonus] compute failed:", e?.message || e);
    }

    const attendanceDeductionTotal = days.reduce(
        (sum, day) => sum + Number(day?.attendanceCalculation?.deductionTotal || 0),
        0
    );
    const attendanceNetTotal = days.reduce(
        (sum, day) => sum + Number(day?.attendanceCalculation?.netAmount ?? day?.dayTotal ?? 0),
        0
    );
    const netPay = attendanceNetTotal + attendance30Bonus + incentiveTotal;

    // Snapshot wage config
    const basicDailyWageUsed = getBasicDailyWageFromMatrix(
        cfg,
        worker.skillCategory,
        worker.skillLevel
    );

    const snapshot = {
        skillCategory: worker.skillCategory,
        skillLevel: worker.skillLevel,
        basicDailyWageUsed,
        shiftA_multiplier: cfg.shifts.A.multiplier,
        shiftC_multiplier: cfg.shifts.C.multiplier,
    };

    const doc = await WorkerWeeklySettlement.findOneAndUpdate(
        { workerId: worker._id, weekStartKey: startKey },
        {
            $set: {
                workerId: worker._id,
                weekStartKey: startKey,
                weekEndKey: endKey,

                daysWorked,
                shiftA_days,
                shiftC_days,
                subshift_days,
                absent_days,

                grossPay,
                overtimeTotal,
                complianceBonusTotal,
                attendanceDeductionTotal,
                attendance30Bonus,

                incentiveTotal,
                incentiveBreakdown,

                netPay,

                wageSnapshot: snapshot,
                "status.state": "DRAFT",
                locked: false,
            },
        },
        { new: true, upsert: true }
    ).lean();

    return doc;
}