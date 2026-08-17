import { getActivePayrollConfig, getBasicDailyWageFromMatrix } from "./payrollConfigService.js";

const CALCULATION_VERSION = "ATTENDANCE_SETTLEMENT_V1";

function round2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function positiveNumber(...values) {
  for (const value of values) {
    const number = Number(value);
    if (Number.isFinite(number) && number > 0) return number;
  }
  return 0;
}

function minutesFromHHMM(value) {
  if (!value) return null;
  const [hours, minutes] = String(value).split(":").map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
  return hours * 60 + minutes;
}

function istMinutesOfDay(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const hour = Number(parts.find((part) => part.type === "hour")?.value);
  const minute = Number(parts.find((part) => part.type === "minute")?.value);
  return Number.isFinite(hour) && Number.isFinite(minute) ? hour * 60 + minute : null;
}

function plannedWorkMinutes(shift) {
  const start = minutesFromHHMM(shift?.startHHMM);
  const end = minutesFromHHMM(shift?.endHHMM);
  if (start == null || end == null || end <= start) return 0;
  let total = end - start;
  const lunchStart = minutesFromHHMM(shift?.lunchStartHHMM);
  const lunchEnd = minutesFromHHMM(shift?.lunchEndHHMM);
  if (lunchStart != null && lunchEnd != null && lunchEnd > lunchStart) total -= lunchEnd - lunchStart;
  return Math.max(0, total);
}

function resolveWorkerMatrixRate(cfg, worker) {
  try {
    return getBasicDailyWageFromMatrix(cfg, worker?.skillCategory, worker?.skillLevel);
  } catch {
    return 0;
  }
}

export async function resolveAttendanceRateSnapshot({ worker, session, workerPaymentSnapshot }) {
  const cfg = await getActivePayrollConfig();
  const paymentType = String(
    workerPaymentSnapshot?.paymentType ||
      session?.paymentPolicySnapshot?.paymentType ||
      session?.executionJob?.paymentType ||
      "NORMAL_DAILY"
  ).toUpperCase();

  const payroll = worker?.payroll || {};
  const jobRate = positiveNumber(
    workerPaymentSnapshot?.hajariRate,
    workerPaymentSnapshot?.referenceDailyRate,
    session?.paymentPolicySnapshot?.fullDayRate
  );
  const workerRate = positiveNumber(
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
  const matrixRate = resolveWorkerMatrixRate(cfg, worker);
  const fullDayRate = paymentType === "HAJARI_BASED"
    ? positiveNumber(jobRate, workerRate, matrixRate)
    : paymentType === "TARGET_BASED"
      ? 0
      : positiveNumber(workerRate, matrixRate, jobRate);

  return {
    calculationVersion: CALCULATION_VERSION,
    paymentType,
    rateSource: paymentType === "TARGET_BASED"
      ? "TARGET_ATTENDANCE_ONLY"
      : jobRate > 0 && paymentType === "HAJARI_BASED"
        ? "EXECUTION_JOB_SNAPSHOT"
        : workerRate > 0
          ? "WORKER_APPROVED_RATE"
          : matrixRate > 0
            ? "TRADE_SKILL_MATRIX"
            : "UNRESOLVED",
    fullDayRate: round2(fullDayRate),
    halfDayRate: round2(positiveNumber(
      session?.paymentPolicySnapshot?.halfDayRate,
      worker?.halfDayWage,
      payroll?.halfDayWage,
      fullDayRate / 2
    )),
    overtimeRatePerHour: round2(positiveNumber(
      session?.paymentPolicySnapshot?.overtimeRatePerHour,
      worker?.overtimeHourlyRate,
      worker?.otRatePerHour,
      payroll?.overtimeHourlyRate,
      payroll?.overtimeRatePerHour
    )),
    targetAmount: round2(positiveNumber(
      workerPaymentSnapshot?.agreedTargetAmount,
      session?.paymentPolicySnapshot?.targetAmount
    )),
    tradeKey: String(workerPaymentSnapshot?.tradeKey || session?.paymentPolicySnapshot?.tradeKey || ""),
    roleKey: String(workerPaymentSnapshot?.roleKey || session?.paymentPolicySnapshot?.roleKey || ""),
    skillLevel: String(workerPaymentSnapshot?.skillLevel || session?.paymentPolicySnapshot?.skillLevel || worker?.skillLevel || ""),
    policy: cfg?.attendancePolicy || {},
  };
}

export async function calculateProvisionalAttendanceSettlement({
  worker,
  session,
  workerPaymentSnapshot,
  dayStatus,
  workedMins,
}) {
  const rate = await resolveAttendanceRateSnapshot({ worker, session, workerPaymentSnapshot });
  const shift = session?.shift || {};
  const plannedMins = plannedWorkMinutes(shift);
  const checkInMins = istMinutesOfDay(session?.checkInAt);
  const checkOutMins = istMinutesOfDay(session?.checkOutAt);
  const shiftStart = minutesFromHHMM(shift?.startHHMM);
  const shiftEnd = minutesFromHHMM(shift?.endHHMM);
  const lateGrace = Math.max(0, Number(shift?.graceInLateMins ?? rate.policy?.graceInLateMins ?? 0));
  const earlyGrace = Math.max(0, Number(shift?.earlyCheckoutGraceMins ?? rate.policy?.earlyCheckoutGraceMins ?? 0));

  const lateCheckInMins = checkInMins != null && shiftStart != null
    ? Math.max(0, checkInMins - (shiftStart + lateGrace))
    : 0;
  const earlyCheckOutMins = checkOutMins != null && shiftEnd != null
    ? Math.max(0, (shiftEnd - earlyGrace) - checkOutMins)
    : 0;

  const normalizedStatus = String(dayStatus || "ABSENT").toUpperCase();
  const targetAttendanceOnly = rate.paymentType === "TARGET_BASED";
  const grossAmount = targetAttendanceOnly
    ? 0
    : normalizedStatus === "FULL"
      ? rate.fullDayRate
      : normalizedStatus === "HALF"
        ? rate.halfDayRate
        : 0;

  const deductionMode = String(shift?.deductionMode || rate.policy?.deductionMode || "PROPORTIONAL_MINUTES");
  const perMinuteRate = plannedMins > 0 ? rate.fullDayRate / plannedMins : 0;
  const adjustments = [];

  if (!targetAttendanceOnly && deductionMode !== "NONE") {
    if (lateCheckInMins > 0) {
      adjustments.push({
        type: "LATE_CHECK_IN",
        minutes: lateCheckInMins,
        amount: round2(perMinuteRate * lateCheckInMins),
        reasonCode: "ATTENDANCE_LATE_AFTER_GRACE",
        status: "CALCULATED",
      });
    }
    if (earlyCheckOutMins > 0) {
      adjustments.push({
        type: "EARLY_CHECK_OUT",
        minutes: earlyCheckOutMins,
        amount: round2(perMinuteRate * earlyCheckOutMins),
        reasonCode: "ATTENDANCE_EARLY_EXIT_AFTER_GRACE",
        status: "CALCULATED",
      });
    }
  }

  const rawDeduction = adjustments.reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const deductionTotal = round2(Math.min(Math.max(0, grossAmount), rawDeduction));
  let remaining = deductionTotal;
  const cappedAdjustments = adjustments.map((item) => {
    const amount = round2(Math.min(Number(item.amount || 0), remaining));
    remaining = round2(Math.max(0, remaining - amount));
    return { ...item, amount };
  }).filter((item) => item.amount > 0);

  const overtimeMins = Math.max(0, Number(workedMins || 0) - plannedMins);
  const overtimeMode = String(shift?.overtimeMode || rate.policy?.overtimeMode || "APPROVAL_REQUIRED");
  const overtimeAmount = overtimeMode === "AUTO" && rate.overtimeRatePerHour > 0
    ? round2((overtimeMins / 60) * rate.overtimeRatePerHour)
    : 0;

  const netAmount = round2(Math.max(0, grossAmount - deductionTotal + overtimeAmount));
  const now = new Date();

  return {
    calculationVersion: CALCULATION_VERSION,
    paymentType: rate.paymentType,
    rateSource: rate.rateSource,
    requiredWorkMins: plannedMins,
    workedMins: Math.max(0, Number(workedMins || 0)),
    lateCheckInMins,
    earlyCheckOutMins,
    overtimeMins,
    grossAmount: round2(grossAmount),
    deductionTotal,
    bonusTotal: 0,
    overtimeAmount,
    netAmount,
    status: "PENDING_VERIFICATION",
    adjustments: cappedAdjustments,
    calculatedAt: now,
    verificationStatus: "PENDING",
    targetAttendanceOnly,
    rateSnapshot: rate,
  };
}

export { CALCULATION_VERSION };
