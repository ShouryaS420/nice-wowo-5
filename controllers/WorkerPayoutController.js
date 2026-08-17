import WorkerPayoutSettlement from "../models/WorkerPayoutSettlement.js";
import WorkerWeeklySettlement from "../models/WorkerWeeklySettlement.js";
import { getCurrentWeekStartKey } from "../services/weeklySettlementService.js";

const addDays = (dateKey, count) => {
  const d = new Date(`${dateKey}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + count);
  return d.toISOString().slice(0, 10);
};

export const getPreviousWeekPayout = async (req, res) => {
  try {
    const workerId = req.vendor._id;
    const currentWeek = getCurrentWeekStartKey();
    const previousWeekStart = addDays(currentWeek, -7);
    const payout = await WorkerPayoutSettlement.findOne({ workerId, weekStartKey: previousWeekStart }).lean();

    if (payout) {
      return res.json({
        success: true,
        settlementId: payout._id,
        settlementCode: payout.settlementCode,
        payoutRange: `${payout.weekStartKey} – ${payout.weekEndKey}`,
        grossPay: payout.totals?.grossAmount || 0,
        overtimePay: payout.snapshot?.weekly?.overtimeTotal || 0,
        bonuses: payout.totals?.bonuses || 0,
        targetJobEarnings: payout.totals?.targetJobs || 0,
        hajariEarnings: payout.totals?.hajari || 0,
        advances: 0,
        penalties: payout.totals?.deductionAmount || 0,
        netPay: payout.totals?.netAmount || 0,
        status: payout.status,
        paidAt: payout.paidAt,
        paymentMethod: payout.payment?.method || "",
        paymentReference: payout.payment?.reference || "",
        utr: payout.payment?.utr || "",
      });
    }

    const weekly = await WorkerWeeklySettlement.findOne({ workerId, weekStartKey: previousWeekStart }).lean();
    return res.json({
      success: true,
      payoutRange: `${previousWeekStart} – ${addDays(previousWeekStart, 5)}`,
      grossPay: weekly?.grossPay || 0,
      overtimePay: weekly?.overtimeTotal || 0,
      bonuses: Number(weekly?.complianceBonusTotal || 0) + Number(weekly?.attendance30Bonus || 0) + Number(weekly?.incentiveTotal || 0),
      targetJobEarnings: 0,
      hajariEarnings: weekly?.netPay || 0,
      advances: 0,
      penalties: 0,
      netPay: weekly?.netPay || 0,
      status: weekly?.status?.state || "UNPAID",
      paidAt: weekly?.status?.paidAt || null,
      paymentReference: "",
      utr: "",
    });
  } catch (e) {
    console.error("Previous payout error:", e);
    return res.status(500).json({ success: false, message: "Failed to load payout" });
  }
};
