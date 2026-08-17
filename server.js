import "dotenv/config";
import { config } from "dotenv";
import express from "express";
import bodyParser from "body-parser";
import path from "path";
import http from "http";
import cron from "node-cron";

import { app } from "./app.js";
import { connectDatabase } from "./config/database.js";
import { initCron } from "./cron/index.js";
import referralDailyEarningsCron from "./crons/referralDailyEarningsCron.js";
import { runWeeklyCareerEvaluation } from "./crons/weeklyCareerEvalCron.js";
import { runMonthlyCareerEvaluation } from "./crons/monthlyCareerEvalCron.js";
import { seedLeadershipPolicies } from "./seeds/seedLeadershipPolicies.js";
import { runLeadershipLifecycleCron } from "./cron/leadershipLifecycleCron.js";
import { runLeadershipReminders } from "./services/leadershipReminderService.js";
import LeadershipParticipationPolicy from "./models/LeadershipParticipationPolicy.js";
import { initSocket } from "./services/realtime/socket.js";
import { startWorkOrderAssignmentCron } from "./jobs/workOrderAssignmentCron.js";
import { startCapacitySnapshotJob } from "./jobs/capacitySnapshot.job.js";
import { startDemandForecastJob } from "./jobs/demandForecast.job.js";
import {
  startRiskScannerJob,
} from "./jobs/riskScanner.job.js";
import {
  startExecutionHealthJob,
} from "./jobs/executionHealth.job.js";


import {
  initializeFirebaseAdmin,
} from "./services/firebase/firebaseAdmin.js";

initializeFirebaseAdmin();


config({
  path: "./config/config.env",
});

const PORT = process.env.PORT || 5000;
const httpServer = http.createServer(app);

const io = initSocket(httpServer);
app.set("io", io);

startDemandForecastJob();

startRiskScannerJob();

startExecutionHealthJob();

startCapacitySnapshotJob();

// Body parser with rawBody support for signatures
app.use(
  bodyParser.json({
    limit: "25mb",
    strict: true,
    verify: (req, res, buf) => {
      req.rawBody = buf;
    },
  })
);

app.use(
  bodyParser.urlencoded({
    extended: true,
    limit: "25mb",
  })
);

// Nice error for oversized payloads
app.use((err, req, res, next) => {
  if (err?.type === "entity.too.large") {
    return res.status(413).json({
      success: false,
      message: "PDF too large. Try smaller images or a lighter PDF.",
    });
  }

  return next(err);
});

// Static agreements
const AGREEMENTS_DIR = path.join(process.cwd(), "storage", "agreements");
app.use("/agreements", express.static(AGREEMENTS_DIR));
console.log("AGREEMENTS_DIR", AGREEMENTS_DIR);

// Static uploads
app.use("/uploads", express.static("uploads"));

export async function ensureLeadershipParticipationPolicy() {
  const count = await LeadershipParticipationPolicy.countDocuments();

  if (count === 0) {
    await LeadershipParticipationPolicy.create({
      minDaysParticipation: 2,
      enforceNoOverlap: true,
      enforceSameSite: false,
      maxConcurrentPrograms: 1,
    });
  }
}

const startCareerEvaluationCrons = () => {
  const CAREER_EVAL_TEST_MODE = process.env.CAREER_EVAL_TEST_MODE === "true";

  if (CAREER_EVAL_TEST_MODE) {
    cron.schedule(
      "* * * * *",
      async () => {
        try {
          await runWeeklyCareerEvaluation({
            from: process.env.CAREER_EVAL_TEST_FROM || "2026-01-13",
            to: process.env.CAREER_EVAL_TEST_TO || "2026-01-19",
            dryRun: process.env.CAREER_EVAL_DRY_RUN === "true",
            periodLabel: process.env.CAREER_EVAL_TEST_PERIOD || "TEST-WEEK",
          });
        } catch (error) {
          console.error("[CAREER][TEST] weekly evaluation failed:", error);
        }
      },
      { timezone: "Asia/Kolkata" }
    );

    return;
  }

  cron.schedule(
    "30 23 * * 0",
    async () => {
      try {
        await runWeeklyCareerEvaluation();
      } catch (error) {
        console.error("[CAREER][WEEKLY] cron failed:", error);
      }
    },
    { timezone: "Asia/Kolkata" }
  );
};

const startMonthlyCareerEvaluationCron = () => {
  cron.schedule(
    "30 0 1 * *",
    async () => {
      try {
        await runMonthlyCareerEvaluation();
      } catch (error) {
        console.error("[CAREER][MONTHLY] cron failed:", error?.message || error);
      }
    },
    { timezone: "Asia/Kolkata" }
  );
};

const startLeadershipCrons = () => {
  setInterval(async () => {
    try {
      await runLeadershipLifecycleCron();
    } catch (error) {
      console.error("[LEADERSHIP][LIFECYCLE] cron failed:", error?.message || error);
    }
  }, 5 * 60 * 1000);

  setInterval(async () => {
    try {
      await runLeadershipReminders();
    } catch (error) {
      console.error("[LEADERSHIP][REMINDERS] cron failed:", error?.message || error);
    }
  }, 60 * 60 * 1000);
};

const startApp = async () => {
  try {
    await connectDatabase();

    initCron();

    await seedLeadershipPolicies();

    cron.schedule("30 1 * * *", referralDailyEarningsCron, {
      timezone: "Asia/Kolkata",
    });

    startLeadershipCrons();
    startCareerEvaluationCrons();
    startMonthlyCareerEvaluationCron();

    // Phase 7E.6 — Auto supervisor assignment cron
    startWorkOrderAssignmentCron();

    httpServer.listen(PORT, () => {
      console.log(`Server running on ${PORT}`);
    });
  } catch (error) {
    console.error("Server startup failed:", error);
    process.exit(1);
  }
};

startApp();