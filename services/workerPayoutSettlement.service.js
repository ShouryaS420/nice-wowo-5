import mongoose from "mongoose";
import WorkerPayoutSettlement from "../models/WorkerPayoutSettlement.js";
import WorkerWeeklySettlement from "../models/WorkerWeeklySettlement.js";
import WorkerPocketLedger from "../models/WorkerPocketLedger.js";

const money = (value) => {
  const n = Number(value || 0);
  return Number.isFinite(n) ? Math.round((n + Number.EPSILON) * 100) / 100 : 0;
};

const addDays = (dateKey, count) => {
  const d = new Date(`${dateKey}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + count);
  return d.toISOString().slice(0, 10);
};

const bonusTypes = new Set(["EARLY_COMPLETION_BONUS", "QUALITY_BONUS", "SAFETY_BONUS", "ATTENDANCE_BONUS"]);
const adjustmentTypes = new Set(["REWORK_ADJUSTMENT", "CONTRIBUTION_ADJUSTMENT", "DISCIPLINE_ADJUSTMENT", "MANUAL_ADJUSTMENT"]);

function buildCode(workerId, weekStartKey) {
  return `WPS-${weekStartKey.replaceAll("-", "")}-${String(workerId).slice(-8).toUpperCase()}`;
}

export async function previewWorkerSettlement({ workerId, weekStartKey }) {
  const weekEndKey = addDays(weekStartKey, 5);
  const weekly = await WorkerWeeklySettlement.findOne({ workerId, weekStartKey }).lean();
  const rangeStart = new Date(`${weekStartKey}T00:00:00.000Z`);
  const rangeEnd = new Date(`${addDays(weekEndKey, 1)}T00:00:00.000Z`);
  const ledger = await WorkerPocketLedger.find({
    workerId,
    status: "CREDITED",
    sourceType: { $ne: "PAYOUT" },
    $or: [
      { weekStartKey },
      { dateKey: { $gte: weekStartKey, $lte: weekEndKey } },
      { weekStartKey: "", dateKey: "", creditedAt: { $gte: rangeStart, $lt: rangeEnd } },
    ],
  }).sort({ createdAt: 1 }).lean();

  let targetJobs = 0;
  let bonuses = 0;
  let adjustments = 0;
  let deductions = 0;

  for (const entry of ledger) {
    const signed = entry.direction === "DEBIT" ? -money(entry.amount) : money(entry.amount);
    if (entry.sourceType === "TARGET_JOB_EARNING") targetJobs += signed;
    else if (bonusTypes.has(entry.sourceType)) bonuses += signed;
    else if (adjustmentTypes.has(entry.sourceType)) adjustments += signed;
    if (entry.direction === "DEBIT") deductions += money(entry.amount);
  }

  const hajari = money(weekly?.netPay || 0);
  const grossAmount = money(hajari + Math.max(0, targetJobs) + Math.max(0, bonuses) + Math.max(0, adjustments));
  const deductionAmount = money(deductions + Math.abs(Math.min(0, targetJobs)) + Math.abs(Math.min(0, bonuses)) + Math.abs(Math.min(0, adjustments)));
  const netAmount = money(grossAmount - deductionAmount);

  return {
    workerId,
    weekStartKey,
    weekEndKey,
    weeklySettlementId: weekly?._id || null,
    pocketLedgerEntryIds: ledger.map((entry) => entry._id),
    entries: ledger,
    totals: { hajari, targetJobs: money(targetJobs), bonuses: money(bonuses), adjustments: money(adjustments), grossAmount, deductionAmount, netAmount },
  };
}

export async function lockWorkerSettlement({ workerId, weekStartKey, adminId }) {
  const session = await mongoose.startSession();
  try {
    let output;
    await session.withTransaction(async () => {
      const existing = await WorkerPayoutSettlement.findOne({ workerId, weekStartKey }).session(session);
      if (existing?.status === "PAID") throw Object.assign(new Error("Settlement is already paid."), { code: "SETTLEMENT_ALREADY_PAID" });
      if (existing?.status === "LOCKED") { output = existing.toObject(); return; }

      const preview = await previewWorkerSettlement({ workerId, weekStartKey });
      if (preview.totals.netAmount <= 0) throw Object.assign(new Error("No payable earnings found for this settlement."), { code: "NO_PAYABLE_EARNINGS" });
      const recomputedNet = money(preview.totals.grossAmount - preview.totals.deductionAmount);
      if (Math.abs(recomputedNet - preview.totals.netAmount) > 0.01) {
        throw Object.assign(new Error("Settlement reconciliation failed."), {
          code: "SETTLEMENT_RECONCILIATION_FAILED",
          details: { recomputedNet, netAmount: preview.totals.netAmount },
        });
      }

      const now = new Date();
      const doc = await WorkerPayoutSettlement.findOneAndUpdate(
        { workerId, weekStartKey },
        {
          $set: {
            settlementCode: buildCode(workerId, weekStartKey),
            workerId,
            weekStartKey,
            weekEndKey: preview.weekEndKey,
            weeklySettlementId: preview.weeklySettlementId,
            pocketLedgerEntryIds: preview.pocketLedgerEntryIds,
            totals: preview.totals,
            status: "LOCKED",
            lockedAt: now,
            lockedBy: adminId,
            snapshot: { entries: preview.entries.map((entry) => ({ id: entry._id, sourceType: entry.sourceType, title: entry.title, amount: entry.amount, direction: entry.direction })) },
          },
        },
        { new: true, upsert: true, session, setDefaultsOnInsert: true }
      );

      if (preview.weeklySettlementId) {
        await WorkerWeeklySettlement.updateOne(
          { _id: preview.weeklySettlementId, "status.state": { $ne: "PAID" } },
          { $set: { locked: true, "status.state": "FINAL" } },
          { session }
        );
      }
      if (preview.pocketLedgerEntryIds.length) {
        await WorkerPocketLedger.updateMany(
          { _id: { $in: preview.pocketLedgerEntryIds }, status: "CREDITED" },
          { $set: { status: "SETTLED", weeklySettlementId: preview.weeklySettlementId, settledAt: now } },
          { session }
        );
      }
      output = doc.toObject();
    });
    return output;
  } finally { await session.endSession(); }
}

export async function markWorkerSettlementPaid({ settlementId, payment, adminId }) {
  const session = await mongoose.startSession();
  try {
    let output;
    await session.withTransaction(async () => {
      const doc = await WorkerPayoutSettlement.findById(settlementId).session(session);
      if (!doc) throw Object.assign(new Error("Settlement not found."), { code: "SETTLEMENT_NOT_FOUND" });
      if (doc.status === "PAID") { output = doc.toObject(); return; }
      if (doc.status !== "LOCKED") throw Object.assign(new Error("Settlement must be locked before payment."), { code: "SETTLEMENT_NOT_LOCKED" });
      if (!String(payment?.reference || payment?.utr || "").trim()) throw Object.assign(new Error("Payment reference or UTR is required."), { code: "PAYMENT_REFERENCE_REQUIRED" });

      const now = new Date();
      doc.status = "PAID";
      doc.paidAt = now;
      doc.paidBy = adminId;
      const paymentReference = String(payment.reference || payment.utr || "").trim();
      doc.payment = {
        method: payment.method || "BANK_TRANSFER",
        reference: paymentReference,
        utr: String(payment.utr || payment.reference || "").trim(),
        note: String(payment.note || "").trim(),
      };
      await doc.save({ session });

      if (doc.weeklySettlementId) {
        await WorkerWeeklySettlement.updateOne(
          { _id: doc.weeklySettlementId },
          { $set: { locked: true, "status.state": "PAID", "status.paidAt": now } },
          { session }
        );
      }
      if (doc.pocketLedgerEntryIds.length) {
        await WorkerPocketLedger.updateMany(
          { _id: { $in: doc.pocketLedgerEntryIds }, status: "SETTLED" },
          { $set: { status: "PAID", paidAt: now } },
          { session }
        );
      }

      await WorkerPocketLedger.findOneAndUpdate(
        { sourceKey: `PAYOUT:${doc._id}` },
        {
          $setOnInsert: {
            workerId: doc.workerId,
            sourceType: "PAYOUT",
            sourceKey: `PAYOUT:${doc._id}`,
            weeklySettlementId: doc.weeklySettlementId,
            weekStartKey: doc.weekStartKey,
            dateKey: now.toISOString().slice(0, 10),
            title: `Payout ${doc.settlementCode}`,
            description: payment.note || "Worker settlement paid",
            currency: "INR",
            amount: doc.totals.netAmount,
            direction: "DEBIT",
            status: "PAID",
            paidAt: now,
            metadata: { payoutSettlementId: doc._id, reference: doc.payment.reference, utr: doc.payment.utr },
          },
        },
        { upsert: true, new: true, session }
      );
      output = doc.toObject();
    });
    return output;
  } finally { await session.endSession(); }
}
