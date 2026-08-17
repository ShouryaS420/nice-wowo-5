import AttendanceSession from "../models/AttendanceSession.js";
import WorkerWeeklySettlement from "../models/WorkerWeeklySettlement.js";
import WorkerWorkDay from "../models/WorkerWorkDay.js";
import { computeWeeklySettlement, getCurrentWeekStartKey } from "../services/weeklySettlementService.js";

/**
 * ✅ Loose date parsing:
 *  - "2026-2-3" -> "2026-02-03"
 *  - "2026/02/03" -> "2026-02-03"
 *  - "23-02-2026" -> "2026-02-23"
 *  - Date / timestamp -> IST dateKey
 */
function normalizeDateKeyLoose(input) {
    if (!input) return null;

    // Date instance
    if (input instanceof Date && !isNaN(input.getTime())) {
        return istDateKey(input);
    }

    // number timestamp
    if (typeof input === "number" && Number.isFinite(input)) {
        const d = new Date(input);
        if (!isNaN(d.getTime())) return istDateKey(d);
    }

    const s = String(input).trim();
    if (!s) return null;

    // Replace slashes with dashes
    const t = s.replace(/\//g, "-");

    // YYYY-M-D or YYYY-MM-DD
    let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (m) {
        const yy = m[1];
        const mm = pad2(m[2]);
        const dd = pad2(m[3]);
        return `${yy}-${mm}-${dd}`;
    }

    // DD-MM-YYYY
    m = t.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
    if (m) {
        const dd = pad2(m[1]);
        const mm = pad2(m[2]);
        const yy = m[3];
        return `${yy}-${mm}-${dd}`;
    }

    // ISO datetime string -> Date -> IST dateKey
    const d = new Date(s);
    if (!isNaN(d.getTime())) return istDateKey(d);

    return null;
}

// DateKey is YYYY-MM-DD; use UTC math to avoid TZ shifting
function addDays(dateKey, n) {
    const [y, m, d] = String(dateKey).split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    dt.setUTCDate(dt.getUTCDate() + Number(n || 0));
    return dt.toISOString().slice(0, 10);
}

function daysDiffInclusive(fromKey, toKey) {
    const [fy, fm, fd] = fromKey.split("-").map(Number);
    const [ty, tm, td] = toKey.split("-").map(Number);
    const a = Date.UTC(fy, fm - 1, fd);
    const b = Date.UTC(ty, tm - 1, td);
    const diff = Math.floor((b - a) / (24 * 60 * 60 * 1000));
    return diff + 1; // inclusive
}

function eachKeyInclusive(fromKey, toKey) {
    const out = [];
    if (!fromKey || !toKey || fromKey > toKey) return out;
    let k = fromKey;
    while (k <= toKey) {
        out.push(k);
        k = addDays(k, 1);
    }
    return out;
}

// ---------- Utilities (IST-safe date keys) ----------
const istDateKey = (d = new Date()) => {
    // produces YYYY-MM-DD in Asia/Kolkata
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).formatToParts(d);

    const y = parts.find((p) => p.type === "year")?.value;
    const m = parts.find((p) => p.type === "month")?.value;
    const day = parts.find((p) => p.type === "day")?.value;

    return `${y}-${m}-${day}`;
};

function pad2(n) {
    const x = String(n ?? "");
    return x.length === 1 ? `0${x}` : x;
}

const istMonthRangeKeys = (d = new Date()) => {
    // month start/end keys in IST
    const nowKey = istDateKey(d);
    const [yy, mm] = nowKey.split("-").map((x) => Number(x));

    const start = new Date(Date.UTC(yy, mm - 1, 1, 0, 0, 0));
    const startKey = istDateKey(start);

    // end = last day of month
    const nextMonth = new Date(Date.UTC(yy, mm, 1, 0, 0, 0));
    nextMonth.setUTCDate(nextMonth.getUTCDate() - 1);
    const endKey = istDateKey(nextMonth);

    return { startKey, endKey };
};

// ---------- 1) Current Week (LIVE engine output) ----------
export const getCurrentWeekEarnings = async (req, res) => {
    try {
        const worker = req.vendor; // vendor auth sets req.vendor
        if (!worker?._id) {
            return res.status(401).json({ success: false, message: "Unauthorized" });
        }

        const weekStartKey = getCurrentWeekStartKey(); // already Mon–Sat aligned
        const settlement = await computeWeeklySettlement({ worker, weekStartKey });

        return res.json({
            success: true,
            weekStartKey: settlement.weekStartKey,
            weekEndKey: settlement.weekEndKey,
            daysWorked: Number(settlement.daysWorked || 0),
            grossPay: Number(settlement.grossPay || 0),
            complianceBonusTotal: Number(settlement.complianceBonusTotal || 0),
            attendance30Bonus: Number(settlement.attendance30Bonus || 0),

            incentiveTotal: Number(settlement.incentiveTotal || 0), // ✅ add
            attendanceDeductionTotal: Number(settlement.attendanceDeductionTotal || 0),
            netPay: Number(settlement.netPay || 0),
            verificationStatus: settlement.locked ? "APPROVED" : "PENDING",

            status: settlement.status?.state || "DRAFT",
            locked: !!settlement.locked,
        });
    } catch (e) {
        console.error("getCurrentWeekEarnings error:", e);
        return res.status(500).json({ success: false, message: "Failed to load current week earnings" });
    }
};

// ---------- 2) TODAY (Home screen) ----------
export const getTodayEarnings = async (req, res) => {
    try {
        const workerId = req.vendor?._id;
        if (!workerId) return res.status(401).json({ success: false, message: "Unauthorized" });

        const dateKey = istDateKey(new Date());

        const day = await WorkerWorkDay.findOne({
            workerId,
            dateKey,
        }).lean();

        if (!day) {
            return res.json({
                success: true,
                dateKey,
                status: "NO_RECORD",
                todayEarning: 0,
                // Keep UI contract stable (Phase 4 can update these with real supervisor inputs)
                dailyAttendanceBonus: 0,
                safetyBonus: 0,
                workedDays: 0,
                onTime: null,
                safetyCompliant: null,
                actualOutcome: null,
                checkInAt: null,
                checkOutAt: null,
            });
        }

        const workedDays = day.actualOutcome === "ABSENT" ? 0 : 1;

        // Base earning = wage + any generic dayBonus your system already calculates
        const baseEarning = Number(day.dayWage || 0) + Number(day.dayBonus || 0);

        // If your schema already contains explicit bonuses, use them.
        // If not present, they safely default to 0 (truthful).
        const dailyAttendanceBonus =
            Number(day.attendanceBonus || 0) ||
            Number(day.attendance30Bonus || 0) ||
            0;

        const safetyBonus =
            Number(day.safetyBonus || 0) ||
            0;

        // Final today total shown to worker = base + explicit bonuses (if they exist)
        // If your dayBonus already includes attendance/safety, then keep them as 0 to avoid double count.
        // Here we assume explicit fields are separate; if not used, they remain 0.
        const todayEarning = baseEarning + dailyAttendanceBonus + safetyBonus;

        // --- derive proper UI status ---
        let status = "NO_RECORD";

        if (day.actualOutcome === "ABSENT") {
            status = "ABSENT";
        } else if (!day.checkOutAt) {
            status = "IN_PROGRESS";
        } else if (day.checkoutType === "EMERGENCY" && !day.locked) {
            status = "PENDING";
        } else {
            // Decide FULL vs HALF using shift minutes
            const fullMinutes =
                day.expectedShift === "A" ? 720 :
                    day.expectedShift === "C" ? 480 :
                        480;

            status = day.workedMinutes >= fullMinutes ? "FULL" : "HALF";
        }

        return res.json({
            success: true,
            dateKey,
            status,
            todayEarning,
            // For now these are 0 until supervisor bonus modules are added (later phase)
            dailyAttendanceBonus,
            safetyBonus,
            workedDays,
            onTime: day.onTime ?? null,
            safetyCompliant: day.safetyCompliant ?? null,
            actualOutcome: day.actualOutcome ?? null,
            checkInAt: day.checkInAt || null,
            checkOutAt: day.checkOutAt || null,
            locked: !!day.locked,
        });
    } catch (e) {
        console.error("getTodayEarnings error:", e);
        return res.status(500).json({ success: false, message: "Failed to load today's earnings" });
    }
};

// ---------- 3) CURRENT MONTH SUMMARY (Pocket screen) ----------
export const getCurrentMonthEarnings = async (req, res) => {
    try {
        const workerId = req.vendor?._id;
        if (!workerId) return res.status(401).json({ success: false, message: "Unauthorized" });

        const { startKey, endKey } = istMonthRangeKeys(new Date());

        const days = await WorkerWorkDay.find({
            workerId,
            dateKey: { $gte: startKey, $lte: endKey },
        }).lean();

        let daysWorked = 0;
        let absentDays = 0;

        let grossPay = 0; // dayWage sum
        let complianceBonusTotal = 0; // dayBonus sum

        for (const d of days) {
            const outcome = d.actualOutcome;
            if (outcome === "ABSENT") absentDays++;
            else daysWorked++;

            grossPay += Number(d.dayWage || 0);
            complianceBonusTotal += Number(d.dayBonus || 0);
        }

        const netEarned = grossPay + complianceBonusTotal;

        return res.json({
            success: true,
            monthStartKey: startKey,
            monthEndKey: endKey,
            daysWorked,
            absentDays,
            grossPay,
            complianceBonusTotal,
            netEarned,
        });
    } catch (e) {
        console.error("getCurrentMonthEarnings error:", e);
        return res.status(500).json({ success: false, message: "Failed to load current month earnings" });
    }
};

// GET /api/vendor/worker/earnings/history?from=YYYY-MM-DD&to=YYYY-MM-DD&type=daily|weekly
export const getEarningsHistory = async (req, res) => {
    try {
        const worker = req.vendor;
        const workerId = worker?._id;
        if (!workerId) return res.status(401).json({ success: false, message: "Unauthorized" });

        const mode = String(req.query.type || "daily").toLowerCase();

        // Defaults: last 30 days (IST)
        const now = new Date();
        const defaultTo = istDateKey(now);
        const d30 = new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000);
        const defaultFrom = istDateKey(d30);

        // ✅ Normalize from/to loosely (NO hard 400)
        let fromKey = normalizeDateKeyLoose(req.query.from) || defaultFrom;
        let toKey = normalizeDateKeyLoose(req.query.to) || defaultTo;

        // If swapped, auto-fix
        if (fromKey > toKey) {
            const tmp = fromKey;
            fromKey = toKey;
            toKey = tmp;
        }

        // ✅ Safety cap (prevents OOM / massive ranges)
        const MAX_DAYS = 120; // adjust if needed
        if (daysDiffInclusive(fromKey, toKey) > MAX_DAYS) {
            // clamp to last MAX_DAYS ending at toKey
            const clampedFrom = addDays(toKey, -(MAX_DAYS - 1));
            fromKey = clampedFrom;
        }

        // --------------------
        // WEEKLY
        // --------------------
        if (mode === "weekly") {
            // ✅ correct fields: weekStartKey (NOT dateKey)
            const items = await WorkerWeeklySettlement.find({
                workerId,
                weekStartKey: { $lte: toKey },
                weekEndKey: { $gte: fromKey },
            })
                .sort({ weekStartKey: -1 })
                .limit(80)
                .lean();

            return res.json({
                success: true,
                type: "weekly",
                fromKey,
                toKey,
                businessWeek: {
                    startDay: "MONDAY",
                    endDay: "SATURDAY",
                    workingDays: 6,
                    sundayCheckInAllowed: false,
                },
                items,
            });
        }

        // --------------------
        // DAILY
        // --------------------
        let items = await WorkerWorkDay.find({
            workerId,
            dateKey: { $gte: fromKey, $lte: toKey },
        })
            .sort({ dateKey: -1 })
            .limit(400)
            .lean();

        // Backfill missing days from CLOSED AttendanceSession
        const have = new Set(items.map((d) => d.dateKey));
        const needKeys = eachKeyInclusive(fromKey, toKey).filter((k) => !have.has(k));

        if (needKeys.length > 0) {
            const sessions = await AttendanceSession.find({
                vendorId: workerId, // AttendanceSession uses vendorId
                dateKey: { $gte: fromKey, $lte: toKey },
                status: "CLOSED",
            })
                .sort({ dateKey: -1 })
                .lean();

            // best session per day (latest checkout)
            const bestByDay = new Map();
            for (const s of sessions) {
                const k = s?.dateKey;
                if (!k) continue;
                const prev = bestByDay.get(k);
                if (!prev) bestByDay.set(k, s);
                else {
                    const prevOut = prev?.checkOutAt ? new Date(prev.checkOutAt).getTime() : 0;
                    const curOut = s?.checkOutAt ? new Date(s.checkOutAt).getTime() : 0;
                    if (curOut >= prevOut) bestByDay.set(k, s);
                }
            }

            for (const k of needKeys) {
                const sess = bestByDay.get(k);
                if (!sess?.checkInAt || !sess?.checkOutAt) continue;

                try {
                    await upsertWorkerWorkDayFromAttendance({
                        worker,
                        dateKey: k,
                        attendanceSessionId: sess._id,
                        checkInAt: sess.checkInAt,
                        checkOutAt: sess.checkOutAt,
                    });
                } catch (e) {
                    console.error("[HistoryBackfill] failed for", k, e?.message || e);
                }
            }

            // reload after backfill
            items = await WorkerWorkDay.find({
                workerId,
                dateKey: { $gte: fromKey, $lte: toKey },
            })
                .sort({ dateKey: -1 })
                .limit(400)
                .lean();
        }

        const mapped = items.map((d) => {
            const dayWage = Number(d?.dayWage || 0);
            const dayBonus = Number(d?.dayBonus || 0);
            const OT = Number(d?.OT || 0);

            const minutesWorked =
                Number(d?.minutesWorked || 0) ||
                Number(d?.workedMinutes || 0) ||
                0;

            const attendanceCalculation = d?.attendanceCalculation || {};
            const grossPayout = Number(attendanceCalculation.grossAmount || 0) || (dayWage + OT);
            const deductionTotal = Number(attendanceCalculation.deductionTotal || 0);
            const bonusTotal = Number(attendanceCalculation.bonusTotal || 0) || dayBonus;
            const netPayout = Number(attendanceCalculation.netAmount || 0) || Math.max(0, grossPayout + bonusTotal - deductionTotal);
            const dayTotal = Number(d?.dayTotal || 0) || netPayout;

            let status = "NO_RECORD";
            if (d?.actualOutcome === "ABSENT" || String(d?.actualOutcome || "").includes("ABSENT")) status = "ABSENT";
            else if (!d?.checkOutAt) status = "IN_PROGRESS";
            else status = "DONE";

            return {
                _id: d?._id,
                workerId: d?.workerId,
                dateKey: d?.dateKey,

                expectedShift: d?.expectedShift || null,
                actualOutcome: d?.actualOutcome || null,

                checkInAt: d?.checkInAt || null,
                checkOutAt: d?.checkOutAt || null,

                minutesWorked,
                workedMinutes: minutesWorked,

                dayWage,
                dayBonus,
                OT,
                grossPayout,
                deductionTotal,
                bonusTotal,
                lateCheckInMins: Number(attendanceCalculation.lateCheckInMins || 0),
                earlyCheckOutMins: Number(attendanceCalculation.earlyCheckOutMins || 0),
                adjustments: Array.isArray(attendanceCalculation.adjustments) ? attendanceCalculation.adjustments : [],
                calculationStatus: attendanceCalculation.status || "NOT_CALCULATED",
                verificationStatus: d?.verification?.status || "PENDING",
                attendanceContext: d?.attendanceContext || "NORMAL",
                executionJobId: d?.executionJobId || null,

                dayTotal,
                netPayout,

                locked: !!d?.locked,
                onTime: d?.onTime ?? null,
                safetyCompliant: d?.safetyCompliant ?? null,

                status,
                createdAt: d?.createdAt || null,
                updatedAt: d?.updatedAt || null,
            };
        });

        return res.json({
            success: true,
            type: "daily",
            fromKey,
            toKey,
            count: mapped.length,
            items: mapped,
        });
    } catch (e) {
        console.error("getEarningsHistory error:", e);
        return res.status(500).json({ success: false, message: "Failed to load earnings history" });
    }
};

/**
 * HOME Weekly Summary (Mon→Sat, IST)
 * GET /api/vendor/worker/earnings/home-week
 */
export const getHomeWeekSummary = async (req, res) => {
    try {
        const workerId = req.vendor?._id;
        if (!workerId) return res.status(401).json({ success: false, message: "Unauthorized" });

        const weekStartKey = getCurrentWeekStartKey(); // Mon (IST)
        const weekEndKey = addDays(weekStartKey, 5);   // Sat (IST)

        const days = await WorkerWorkDay.find({
            workerId,
            dateKey: { $gte: weekStartKey, $lte: weekEndKey },
        }).lean();

        let workedDays = 0;

        let weeklyWage = 0;               // sum of dayWage
        let weeklyBonusOther = 0;         // sum of dayBonus (generic compliance bonus)
        let weeklyAttendanceBonus = 0;    // sum attendance bonus field if exists
        let weeklySafetyBonus = 0;        // sum safety bonus field if exists

        for (const d of days) {
            const outcome = d.actualOutcome;
            const isAbsent = outcome === "ABSENT";
            if (!isAbsent) workedDays += 1;

            weeklyWage += Number(d.dayWage || 0);
            weeklyBonusOther += Number(d.dayBonus || 0);

            // If your schema has these, we sum them.
            // If not present, they stay 0 (safe).
            weeklyAttendanceBonus +=
                Number(d.attendanceBonus || 0) ||
                Number(d.attendance30Bonus || 0) ||
                0;

            weeklySafetyBonus += Number(d.safetyBonus || 0) || 0;
        }

        // Weekly total earning shown on card:
        // If dayBonus already includes safety/attendance, keep those fields 0 to avoid double-counting.
        // For now we use: wage + dayBonus + explicitAttendance + explicitSafety.
        const weeklyEarning =
            weeklyWage + weeklyBonusOther + weeklyAttendanceBonus + weeklySafetyBonus;

        return res.json({
            success: true,
            weekStartKey,
            weekEndKey,
            weeklyEarning,
            weeklyAttendanceBonus,
            weeklySafetyBonus,
            workedDays,
        });
    } catch (e) {
        console.error("getHomeWeekSummary error:", e);
        return res.status(500).json({ success: false, message: "Failed to load weekly summary" });
    }
};

