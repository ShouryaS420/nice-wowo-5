import WorkerWorkDay from "../../models/WorkerWorkDay.js";
import { computeWeeklySettlement } from "../weeklySettlementService.js";

function round2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function getMondayKey(dateKey) {
  const date = new Date(`${dateKey}T00:00:00+05:30`);
  const day = date.getDay();
  const delta = day === 0 ? -6 : 1 - day;
  date.setDate(date.getDate() + delta);
  return date.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

function resolveDayMultiplier(actualOutcome) {
  const outcome = String(actualOutcome || "").toUpperCase();
  if (outcome.endsWith("_FULL") || outcome === "SUBSHIFT") return 1;
  if (outcome.endsWith("_HALF")) return 0.5;
  return 0;
}

/**
 * Finalizes one HAJARI_BASED checkout without creating a second ledger row.
 * WorkerWorkDay's {workerId,dateKey} unique key is the idempotency boundary.
 */
export async function finalizeExecutionJobHajariCheckout({ worker, workDay }) {
  if (!worker?._id || !workDay?._id) {
    throw new Error("worker and workDay are required");
  }

  if (String(workDay.paymentType || "").toUpperCase() !== "HAJARI_BASED") {
    return null;
  }

  const dayMultiplier = resolveDayMultiplier(workDay.actualOutcome);
  const fullDayRate = dayMultiplier > 0
    ? round2(Number(workDay.dayWage || 0) / dayMultiplier)
    : 0;
  const baseAmount = round2(workDay?.attendanceCalculation?.grossAmount ?? workDay.dayWage);
  const overtimeAmount = round2(workDay?.attendanceCalculation?.overtimeAmount ?? workDay.OT);
  const bonusAmount = round2(workDay?.attendanceCalculation?.bonusTotal ?? workDay.dayBonus);
  const deductionAmount = round2(workDay?.attendanceCalculation?.deductionTotal || 0);
  const totalAmount = round2(workDay?.attendanceCalculation?.netAmount ?? (baseAmount + overtimeAmount + bonusAmount - deductionAmount));
  const weekStartKey = getMondayKey(workDay.dateKey);
  const now = new Date();

  const updated = await WorkerWorkDay.findOneAndUpdate(
    { _id: workDay._id, workerId: worker._id },
    {
      $set: {
        earningTreatment: "DAILY_HAJARI",
        dayTotal: totalAmount,
        hajariEarning: {
          ratePerFullDay: fullDayRate,
          dayMultiplier,
          baseAmount,
          overtimeAmount,
          bonusAmount,
          totalAmount,
          status: "CALCULATED",
          calculationVersion: "HAJARI_V1",
          calculatedAt: workDay?.hajariEarning?.calculatedAt || now,
          settlementWeekStartKey: weekStartKey,
          settlementRefreshedAt: null,
        },
      },
    },
    { new: true }
  );

  // Recompute the draft settlement from source workdays. This is idempotent and
  // does not increment money; it replaces the weekly aggregate.
  const settlement = await computeWeeklySettlement({ worker, weekStartKey });

  await WorkerWorkDay.updateOne(
    { _id: updated._id },
    {
      $set: {
        "hajariEarning.status": settlement?.locked ? "LOCKED" : "IN_SETTLEMENT",
        "hajariEarning.settlementRefreshedAt": new Date(),
      },
    }
  );

  return {
    workDayId: updated._id,
    dateKey: updated.dateKey,
    dayStatus: updated.actualOutcome,
    ratePerFullDay: fullDayRate,
    dayMultiplier,
    baseAmount,
    overtimeAmount,
    bonusAmount,
    deductionAmount,
    totalAmount,
    status: settlement?.locked ? "LOCKED" : "IN_SETTLEMENT",
    weekStartKey,
    settlementId: settlement?._id || null,
    settlementNetPay: Number(settlement?.netPay || 0),
  };
}
