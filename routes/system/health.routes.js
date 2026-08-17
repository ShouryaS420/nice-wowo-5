import express from "express";
import mongoose from "mongoose";
const router = express.Router();
router.get("/live", (_req, res) => res.json({ success: true, status: "live", timestamp: new Date().toISOString(), uptimeSeconds: Math.round(process.uptime()) }));
router.get("/ready", (_req, res) => {
  const mongoReady = mongoose.connection.readyState === 1;
  res.status(mongoReady ? 200 : 503).json({ success: mongoReady, status: mongoReady ? "ready" : "not_ready", dependencies: { mongodb: mongoose.connection.readyState }, timestamp: new Date().toISOString() });
});
export default router;
