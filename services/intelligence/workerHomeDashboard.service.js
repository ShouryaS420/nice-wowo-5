import WorkerWorkDay from "../../models/WorkerWorkDay.js";
import ExecutionJobAssignment from "../../models/executionJobs/ExecutionJobAssignment.js";
import WorkerPocketLedger from "../../models/WorkerPocketLedger.js";
import { toDateKeyIST } from "../../utils/dateKey.js";

const TERMINAL_STATUSES = new Set([
  "WORK_COMPLETED",
  "COMPLETED",
  "CANCELLED",
  "CANCELED",
  "REJECTED",
  "REMOVED",
  "REPLACED",
  "NOT_SELECTED",
  "WITHDRAWN",
  "NO_SHOW",
  "CLOSED",
  "FINISHED",
  "TERMINATED",
]);

const RUNNING_STATUSES = new Set([
  "WORK_STARTED",
  "CHECKED_IN",
  "WORKING",
  "IN_PROGRESS",
  "RUNNING",
  "ONGOING",
  "ACTIVE",
  "EXECUTION_STARTED",
  "WORK_IN_PROGRESS",
  "REACHED_SITE",
]);

function number(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function status(value) {
  return String(value || "").trim().toUpperCase().replace(/\s+/g, "_");
}

function id(value) {
  return String(value?._id || value || "");
}

function date(value) {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function addDays(dateKey, days) {
  const parsed = new Date(`${dateKey}T00:00:00.000Z`);
  parsed.setUTCDate(parsed.getUTCDate() + Number(days || 0));
  return parsed.toISOString().slice(0, 10);
}

function monthRangeKeys(now = new Date()) {
  const todayKey = toDateKeyIST(now);
  const [year, month] = todayKey.split("-").map(Number);
  const startKey = `${year}-${String(month).padStart(2, "0")}-01`;
  const nextMonth = month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
  const nextStart = `${nextMonth.year}-${String(nextMonth.month).padStart(2, "0")}-01`;
  return { startKey, endKey: addDays(nextStart, -1), todayKey };
}

function weekRangeKeys(now = new Date()) {
  const todayKey = toDateKeyIST(now);

  /*
   * Convert the IST date key to a UTC-safe date only
   * for calendar-day arithmetic.
   */
  const today = new Date(
    `${todayKey}T00:00:00.000Z`
  );

  const weekday = today.getUTCDay();

  /*
   * JavaScript:
   * Sunday = 0
   * Monday = 1
   *
   * Current payroll week:
   * Monday through Sunday.
   */
  const daysFromMonday =
    weekday === 0
      ? 6
      : weekday - 1;

  const startKey = addDays(
    todayKey,
    -daysFromMonday
  );

  const endKey = addDays(
    startKey,
    6
  );

  return {
    startKey,
    endKey,
    todayKey,
  };
}

function rolling30RangeKeys(now = new Date()) {
  const endKey = toDateKeyIST(now);
  return {
    startKey: addDays(endKey, -29),
    endKey,
    todayKey: endKey,
    days: 30,
    periodType: "ROLLING_30_DAYS",
  };
}

function ledgerEntryDateKey(entry = {}) {
  const explicit = String(entry?.dateKey || "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(explicit)) return explicit;

  const timestamp =
    entry?.creditedAt ||
    entry?.approvedAt ||
    entry?.settledAt ||
    entry?.paidAt ||
    entry?.createdAt ||
    null;

  return timestamp ? toDateKeyIST(timestamp) : "";
}

function signedLedgerAmount(entry = {}) {
  const amount = Math.max(0, number(entry?.amount, 0));
  return status(entry?.direction) === "DEBIT" ? -amount : amount;
}

const STANDARD_BONUS_TYPES = new Set([
  "ATTENDANCE_BONUS",
  "SAFETY_BONUS",
]);

const PERFORMANCE_BONUS_TYPES = new Set([
  "EARLY_COMPLETION_BONUS",
  "QUALITY_BONUS",
]);

function dayAmount(day = {}) {
  const hajariAmount = number(day?.hajariEarning?.totalAmount, 0);
  const dayTotal = number(day?.dayTotal, 0);
  if (dayTotal > 0) return dayTotal;
  if (hajariAmount > 0) return hajariAmount;
  return number(day?.dayWage, 0) + number(day?.dayBonus, 0) + number(day?.OT, 0);
}

function isWorkedDay(day = {}) {
  const outcome = status(day.actualOutcome);
  return Boolean(outcome && !outcome.includes("ABSENT"));
}

function targetEarningAmount(worker = {}) {
  const earning = worker.targetEarning || {};
  const breakdown = worker.earningBreakdown || {};
  return Math.max(
    0,
    number(earning.creditedAmount, 0) ||
    number(earning.approvedAmount, 0) ||
    number(breakdown.finalAmount, 0) ||
    number(breakdown.approvedAmount, 0)
  );
}

function targetEarningDate(worker = {}, assignment = {}) {
  return (
    date(worker?.earningBreakdown?.approvedAt) ||
    date(worker?.targetEarning?.updatedAt) ||
    date(assignment?.earningApproval?.approvedAt) ||
    date(assignment?.updatedAt)
  );
}

function dateMatchesKey(value, key) {
  return value ? toDateKeyIST(value) === key : false;
}

function dateInsideKeys(value, startKey, endKey) {
  if (!value) return false;
  const key = toDateKeyIST(value);
  return key >= startKey && key <= endKey;
}

export function isTerminalWorkerWork(item = {}) {
  return TERMINAL_STATUSES.has(status(item.status));
}

export function pickOngoingWork(items = [], attendanceExecutionJobId = "") {
  const active = (items || []).filter((item) => item && !isTerminalWorkerWork(item));
  if (!active.length) return null;

  const attendanceId = id(attendanceExecutionJobId);
  if (attendanceId) {
    const attendanceJob = active.find(
      (item) => id(item.executionJobId || item.id) === attendanceId
    );
    if (attendanceJob) return attendanceJob;
  }

  const running = active.find((item) => RUNNING_STATUSES.has(status(item.status)));
  if (running) return running;

  // The list was loaded as ACTIVE. Do not hide the assignment because its
  // original deadline has passed. Backend status is the lifecycle authority.
  return active[0] || null;
}

export async function buildWorkerEarningsSummary(
  workerId,
  now = new Date()
) {
  const {
    startKey: weekStartKey,
    endKey: weekEndKey,
    todayKey,
  } = weekRangeKeys(now);

  const {
    startKey: last30DaysStartKey,
    endKey: last30DaysEndKey,
    periodType: last30DaysPeriodType,
  } = rolling30RangeKeys(now);

  /*
   * Weekly KPI may extend after today because the payroll week is Monday-
   * Sunday, while the rolling KPI ends exactly today. Query one combined
   * range but only count rows inside each KPI's own date boundaries.
   */
  const queryStartKey =
    weekStartKey < last30DaysStartKey
      ? weekStartKey
      : last30DaysStartKey;

  const queryEndKey =
    weekEndKey > last30DaysEndKey
      ? weekEndKey
      : last30DaysEndKey;

  const [
    workDays,
    targetAssignments,
    bonusLedgerEntries,
  ] = await Promise.all([
    WorkerWorkDay.find({
      workerId,

      dateKey: {
        $gte: queryStartKey,
        $lte: queryEndKey,
      },
    })
      .sort({
        dateKey: 1,
      })
      .lean(),

    ExecutionJobAssignment.find({
      workers: {
        $elemMatch: {
          workerId,

          paymentType:
            "TARGET_BASED",

          "targetEarning.status": {
            $in: [
              "APPROVED",
              "CREDITED",
              "ADJUSTED",
            ],
          },
        },
      },
    })
      .select(
        "workers earningApproval updatedAt"
      )
      .lean(),

    WorkerPocketLedger.find({
      workerId,
      sourceType: {
        $in: [
          ...STANDARD_BONUS_TYPES,
          ...PERFORMANCE_BONUS_TYPES,
        ],
      },
      status: { $ne: "REVERSED" },
    })
      .select(
        "sourceType amount direction status dateKey creditedAt approvedAt settledAt paidAt createdAt"
      )
      .sort({ createdAt: 1 })
      .lean(),
  ]);

  let weeklyAttendanceEarning = 0;
  let last30DaysAttendanceEarning = 0;

  const weeklyWorkedDateKeys =
    new Set();

  const last30DaysWorkedDateKeys =
    new Set();

  for (const day of workDays) {
    const amount =
      Math.max(
        0,
        dayAmount(day)
      );

    const worked =
      isWorkedDay(day);

    const belongsToWeek =
      day.dateKey >=
      weekStartKey &&
      day.dateKey <=
      weekEndKey;

    const belongsToLast30Days =
      day.dateKey >=
      last30DaysStartKey &&
      day.dateKey <=
      last30DaysEndKey;

    if (belongsToWeek) {
      weeklyAttendanceEarning +=
        amount;

      if (worked) {
        weeklyWorkedDateKeys.add(
          day.dateKey
        );
      }
    }

    if (belongsToLast30Days) {
      last30DaysAttendanceEarning +=
        amount;

      if (worked) {
        last30DaysWorkedDateKeys.add(
          day.dateKey
        );
      }
    }
  }

  let weeklyTargetEarning = 0;
  let last30DaysTargetEarning = 0;

  for (
    const assignment of
    targetAssignments
  ) {
    const worker =
      (
        assignment.workers ||
        []
      ).find(
        (entry) =>
          id(
            entry.workerId
          ) ===
          id(workerId) &&
          entry.paymentType ===
          "TARGET_BASED"
      );

    if (!worker) {
      continue;
    }

    const amount =
      targetEarningAmount(
        worker
      );

    if (amount <= 0) {
      continue;
    }

    const earnedAt =
      targetEarningDate(
        worker,
        assignment
      );

    if (
      dateInsideKeys(
        earnedAt,
        weekStartKey,
        weekEndKey
      )
    ) {
      weeklyTargetEarning +=
        amount;
    }

    if (
      dateInsideKeys(
        earnedAt,
        last30DaysStartKey,
        last30DaysEndKey
      )
    ) {
      last30DaysTargetEarning +=
        amount;
    }
  }

  const weeklyEarning =
    weeklyAttendanceEarning +
    weeklyTargetEarning;

  const last30DaysEarning =
    last30DaysAttendanceEarning +
    last30DaysTargetEarning;

  let bonusEarning = 0;
  let safetyBonusEarning = 0;
  let performanceEarning = 0;

  const bonusSourceBreakdown = {
    attendanceBonus: 0,
    safetyBonus: 0,
  };

  const performanceSourceBreakdown = {
    earlyCompletionBonus: 0,
    qualityBonus: 0,
  };

  for (const entry of bonusLedgerEntries) {
    const dateKey = ledgerEntryDateKey(entry);

    if (
      !dateKey ||
      dateKey < last30DaysStartKey ||
      dateKey > last30DaysEndKey
    ) {
      continue;
    }

    const amount = signedLedgerAmount(entry);
    const sourceType = status(entry.sourceType);

    if (STANDARD_BONUS_TYPES.has(sourceType)) {
      if (sourceType === "ATTENDANCE_BONUS") {
        bonusEarning += amount;
        bonusSourceBreakdown.attendanceBonus += amount;
      } else if (sourceType === "SAFETY_BONUS") {
        safetyBonusEarning += amount;
        bonusSourceBreakdown.safetyBonus += amount;
      }
    }

    if (PERFORMANCE_BONUS_TYPES.has(sourceType)) {
      performanceEarning += amount;

      if (sourceType === "EARLY_COMPLETION_BONUS") {
        performanceSourceBreakdown.earlyCompletionBonus += amount;
      } else if (sourceType === "QUALITY_BONUS") {
        performanceSourceBreakdown.qualityBonus += amount;
      }
    }
  }

  /*
   * Keep today's attendance object because the
   * TodayWorkSection uses it for check-in and
   * day-progress information.
   *
   * This is not the earnings-card daily total.
   */
  const todayWorkDay =
    workDays.find(
      (day) =>
        day.dateKey ===
        todayKey
    ) || null;

  return {
    currency: "INR",

    weeklyEarning:
      Number(
        weeklyEarning.toFixed(
          2
        )
      ),

    last30DaysEarning:
      Number(
        last30DaysEarning.toFixed(
          2
        )
      ),

    /*
     * Compatibility alias. Existing clients may still read monthlyEarning,
     * but this value is intentionally a rolling 30-day KPI, not calendar month.
     */
    monthlyEarning:
      Number(
        last30DaysEarning.toFixed(
          2
        )
      ),

    bonusEarning:
      Number(
        bonusEarning.toFixed(
          2
        )
      ),

    safetyBonusEarning:
      Number(
        safetyBonusEarning.toFixed(
          2
        )
      ),

    /*
     * Kept for backward compatibility with older app builds.
     * Current Home UI no longer displays this KPI.
     */
    performanceEarning:
      Number(
        performanceEarning.toFixed(
          2
        )
      ),

    weeklyWorkDays:
      weeklyWorkedDateKeys.size,

    last30DaysWorkDays:
      last30DaysWorkedDateKeys.size,

    monthlyWorkDays:
      last30DaysWorkedDateKeys.size,

    weekStartKey,
    weekEndKey,

    last30DaysStartKey,
    last30DaysEndKey,

    monthStartKey:
      last30DaysStartKey,

    monthEndKey:
      last30DaysEndKey,

    periods: {
      weekly: {
        type: "CURRENT_WEEK",
        startKey: weekStartKey,
        endKey: weekEndKey,
      },
      monthly: {
        type: last30DaysPeriodType,
        days: 30,
        startKey: last30DaysStartKey,
        endKey: last30DaysEndKey,
      },
      bonus: {
        type: last30DaysPeriodType,
        days: 30,
        startKey: last30DaysStartKey,
        endKey: last30DaysEndKey,
      },
      safetyBonus: {
        type: last30DaysPeriodType,
        days: 30,
        startKey: last30DaysStartKey,
        endKey: last30DaysEndKey,
      },
      performance: {
        type: last30DaysPeriodType,
        days: 30,
        startKey: last30DaysStartKey,
        endKey: last30DaysEndKey,
      },
    },

    sources: {
      weekly: {
        attendanceAmount:
          Number(
            weeklyAttendanceEarning.toFixed(
              2
            )
          ),

        targetApprovedAmount:
          Number(
            weeklyTargetEarning.toFixed(
              2
            )
          ),
      },

      last30Days: {
        attendanceAmount:
          Number(
            last30DaysAttendanceEarning.toFixed(
              2
            )
          ),

        targetApprovedAmount:
          Number(
            last30DaysTargetEarning.toFixed(
              2
            )
          ),
      },

      monthly: {
        periodType: last30DaysPeriodType,

        attendanceAmount:
          Number(
            last30DaysAttendanceEarning.toFixed(
              2
            )
          ),

        targetApprovedAmount:
          Number(
            last30DaysTargetEarning.toFixed(
              2
            )
          ),
      },

      bonus: {
        periodType: last30DaysPeriodType,
        attendanceBonus:
          Number(
            bonusSourceBreakdown.attendanceBonus.toFixed(2)
          ),
        safetyBonus:
          Number(
            bonusSourceBreakdown.safetyBonus.toFixed(2)
          ),
      },

      safetyBonus: {
        periodType: last30DaysPeriodType,
        amount:
          Number(
            bonusSourceBreakdown.safetyBonus.toFixed(2)
          ),
      },

      performance: {
        periodType: last30DaysPeriodType,
        earlyCompletionBonus:
          Number(
            performanceSourceBreakdown.earlyCompletionBonus.toFixed(2)
          ),
        qualityBonus:
          Number(
            performanceSourceBreakdown.qualityBonus.toFixed(2)
          ),
      },
    },

    today: todayWorkDay
      ? {
        status:
          todayWorkDay.checkOutAt
            ? "DONE"
            : todayWorkDay.checkInAt
              ? "IN_PROGRESS"
              : "RECORDED",

        checkInAt:
          todayWorkDay.checkInAt ||
          null,

        checkOutAt:
          todayWorkDay.checkOutAt ||
          null,

        minutesWorked:
          number(
            todayWorkDay.minutesWorked,
            0
          ),

        actualOutcome:
          todayWorkDay.actualOutcome ||
          null,
      }
      : {
        status:
          "NO_RECORD",

        checkInAt:
          null,

        checkOutAt:
          null,

        minutesWorked:
          0,

        actualOutcome:
          null,
      },
  };
}
