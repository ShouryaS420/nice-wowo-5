import WorkerPayoutSettlement from "../models/WorkerPayoutSettlement.js";

export async function getMyPayoutSettlements(req, res) {
  try {
    const workerId = req.vendor?._id;
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(50, Math.max(1, Number(req.query.limit || 20)));
    const [items, total] = await Promise.all([
      WorkerPayoutSettlement.find({ workerId, status: { $ne: "REVERSED" } }).sort({ weekStartKey: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      WorkerPayoutSettlement.countDocuments({ workerId, status: { $ne: "REVERSED" } }),
    ]);
    return res.json({ success: true, data: { items, page, limit, total } });
  } catch (error) {
    console.error("getMyPayoutSettlements:", error);
    return res.status(500).json({ success: false, message: "Failed to load payout history" });
  }
}

export async function getMyPayoutSettlement(req, res) {
  try {
    const item = await WorkerPayoutSettlement.findOne({ _id: req.params.settlementId, workerId: req.vendor?._id }).lean();
    if (!item) return res.status(404).json({ success: false, message: "Payout settlement not found" });
    return res.json({ success: true, data: item });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to load payout settlement" });
  }
}
