import WorkerPayoutSettlement from "../models/WorkerPayoutSettlement.js";
import { previewWorkerSettlement, lockWorkerSettlement, markWorkerSettlementPaid } from "../services/workerPayoutSettlement.service.js";

const adminId = (req) => req.admin?._id || req.user?._id || null;
const fail = (res, error) => res.status(error.code?.includes("NOT_FOUND") ? 404 : 400).json({ success: false, code: error.code || "SETTLEMENT_ERROR", message: error.message });

export async function previewSettlement(req, res) {
  try { return res.json({ success: true, data: await previewWorkerSettlement({ workerId: req.body.workerId, weekStartKey: req.body.weekStartKey }) }); }
  catch (error) { return fail(res, error); }
}
export async function lockSettlement(req, res) {
  try { return res.json({ success: true, data: await lockWorkerSettlement({ workerId: req.body.workerId, weekStartKey: req.body.weekStartKey, adminId: adminId(req) }) }); }
  catch (error) { return fail(res, error); }
}
export async function paySettlement(req, res) {
  try { return res.json({ success: true, data: await markWorkerSettlementPaid({ settlementId: req.params.settlementId, payment: req.body, adminId: adminId(req) }) }); }
  catch (error) { return fail(res, error); }
}
export async function listSettlements(req, res) {
  const filter = {};
  if (req.query.workerId) filter.workerId = req.query.workerId;
  if (req.query.status) filter.status = req.query.status;
  const items = await WorkerPayoutSettlement.find(filter).sort({ createdAt: -1 }).limit(100).lean();
  return res.json({ success: true, data: items });
}
