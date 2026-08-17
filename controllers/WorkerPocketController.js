import WorkerWeeklySettlement from "../models/WorkerWeeklySettlement.js";
import WorkerPocketLedger from "../models/WorkerPocketLedger.js";
import ExecutionJobAssignment from "../models/executionJobs/ExecutionJobAssignment.js";
import ExecutionJob from "../models/executionJobs/ExecutionJob.js";
import { computeWeeklySettlement, getCurrentWeekStartKey } from "../services/weeklySettlementService.js";

const addDaysKey = (dateKey, n) => {
  const d = new Date(`${dateKey}T00:00:00`);
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
};

const money = (value) => {
  const n = Number(value || 0);
  return Number.isFinite(n) ? Math.round((n + Number.EPSILON) * 100) / 100 : 0;
};

const POCKET_LEDGER_RECENT_LIMIT = 20;
const POCKET_LEDGER_LOOKBACK_DAYS = 30;
const CURRENT_SETTLEMENT_STALE_MS = 2 * 60 * 1000;

const addDaysUtc = (dateKey, count) => {
  const d = new Date(`${dateKey}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + Number(count || 0));
  return d.toISOString().slice(0, 10);
};

const dateKeyStartUtc = (dateKey) =>
  new Date(`${dateKey}T00:00:00.000Z`);

const dateKeyEndExclusiveUtc = (dateKey) =>
  new Date(`${addDaysUtc(dateKey, 1)}T00:00:00.000Z`);

async function getCurrentWeekSettlementFast({ worker, weekStartKey }) {
  const existing = await WorkerWeeklySettlement.findOne({
    workerId: worker._id,
    weekStartKey,
  }).lean();

  if (!existing) {
    return computeWeeklySettlement({
      worker,
      weekStartKey,
    });
  }

  if (existing.locked || existing.status?.state === "PAID") {
    return existing;
  }

  const updatedAt = existing.updatedAt
    ? new Date(existing.updatedAt).getTime()
    : 0;

  if (
    updatedAt > 0 &&
    Date.now() - updatedAt < CURRENT_SETTLEMENT_STALE_MS
  ) {
    return existing;
  }

  return computeWeeklySettlement({
    worker,
    weekStartKey,
  });
}

async function getTargetEarningSummary(workerId) {
  const assignments = await ExecutionJobAssignment.find({
    workers: {
      $elemMatch: {
        workerId,
        paymentType: "TARGET_BASED",
        "targetEarning.status": {
          $in: [
            "IN_PROGRESS",
            "PENDING_APPROVAL",
            "APPROVED",
            "CREDITED",
            "ADJUSTED",
          ],
        },
      },
    },
  })
    .select({
      executionJobId: 1,
      earningApproval: 1,
      workers: {
        $elemMatch: {
          workerId,
          paymentType: "TARGET_BASED",
        },
      },
    })
    .lean();

  if (!assignments.length) {
    return {
      pendingApproval: 0,
      approved: 0,
      credited: 0,
      jobs: [],
    };
  }

  const jobIds = assignments
    .map((item) => item.executionJobId)
    .filter(Boolean);

  const jobs = jobIds.length
    ? await ExecutionJob.find({
      _id: { $in: jobIds },
    })
      .select({
        title: 1,
        jobCode: 1,
        status: 1,
        quantity: 1,
        target: 1,
      })
      .lean()
    : [];

  const jobsById = new Map(
    jobs.map((job) => [
      String(job._id),
      job,
    ])
  );

  let pendingApproval = 0;
  let approved = 0;
  let credited = 0;
  const activeJobs = [];

  for (const assignment of assignments) {
    const worker = assignment.workers?.[0];

    if (
      !worker ||
      String(worker.workerId) !== String(workerId) ||
      worker.paymentType !== "TARGET_BASED"
    ) {
      continue;
    }

    const earning = worker.targetEarning || {};
    const earningStatus = String(
      earning.status || "NOT_STARTED"
    ).toUpperCase();

    const agreed = money(
      earning.agreedAmount ||
      worker.agreedTargetAmount
    );

    const approvedAmount = money(
      earning.approvedAmount ||
      worker.earningBreakdown?.finalAmount
    );

    const creditedAmount = money(
      earning.creditedAmount
    );

    if (
      ["NOT_STARTED", "IN_PROGRESS", "PENDING_APPROVAL"].includes(
        earningStatus
      )
    ) {
      pendingApproval += money(
        earning.pendingAmount || agreed
      );
    }

    if (earningStatus === "APPROVED") {
      approved += approvedAmount;
    }

    if (
      ["CREDITED", "ADJUSTED"].includes(
        earningStatus
      )
    ) {
      credited += creditedAmount || approvedAmount;
    }

    const job = jobsById.get(
      String(assignment.executionJobId)
    );

    activeJobs.push({
      executionJobId: assignment.executionJobId,
      assignmentId: assignment._id,
      jobCode: job?.jobCode || "",
      title: job?.title || "Target Job",
      jobStatus: job?.status || "",
      earningStatus,
      agreedAmount: agreed,
      pendingAmount: money(
        earning.pendingAmount
      ),
      approvedAmount,
      creditedAmount,
      daysWorked: Number(
        worker.attendance?.daysWorked || 0
      ),
      targetDays: Number(
        worker.targetDurationDays ||
        job?.target?.targetDurationDays ||
        0
      ),
      quantity: job?.quantity || null,
      roleName: worker.roleName || "",
      breakdown: worker.earningBreakdown || null,
    });
  }

  activeJobs.sort((a, b) => {
    const order = {
      APPROVED: 0,
      IN_PROGRESS: 1,
      PENDING_APPROVAL: 2,
      CREDITED: 3,
      ADJUSTED: 4,
    };

    return (
      (order[a.earningStatus] ?? 9) -
      (order[b.earningStatus] ?? 9)
    );
  });

  return {
    pendingApproval: money(pendingApproval),
    approved: money(approved),
    credited: money(credited),
    jobs: activeJobs.slice(0, 10),
  };
}


export const getPocketSummary = async (req, res) => {
  const startedAt = Date.now();

  try {
    const worker = req.vendor;

    if (!worker?._id) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized",
      });
    }

    const currStartKey = getCurrentWeekStartKey();
    const currEndKey = addDaysKey(currStartKey, 5);
    const prevStartKey = addDaysKey(currStartKey, -7);

    const rolling30EndKey =
      new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date());

    const rolling30StartKey = addDaysUtc(
      rolling30EndKey,
      -(POCKET_LEDGER_LOOKBACK_DAYS - 1)
    );

    const rollingStartAt =
      dateKeyStartUtc(rolling30StartKey);

    const rollingEndExclusive =
      dateKeyEndExclusiveUtc(
        rolling30EndKey
      );

    /*
     * Important:
     * - Current settlement is cached for two minutes while still DRAFT.
     * - Previous settlement is a direct indexed lookup.
     * - Recent ledger is limited.
     * - 30-day totals only aggregate the rolling period instead of the
     *   worker's entire ledger history.
     */
    const [
      currentWeek,
      previousWeek,
      target,
      ledgerEntries,
      rollingLedgerTotals,
      payoutTotals,
    ] = await Promise.all([
      getCurrentWeekSettlementFast({
        worker,
        weekStartKey: currStartKey,
      }),

      WorkerWeeklySettlement.findOne({
        workerId: worker._id,
        weekStartKey: prevStartKey,
        locked: true,
      }).lean(),

      getTargetEarningSummary(
        worker._id
      ),

      WorkerPocketLedger.find({
        workerId: worker._id,
        status: { $ne: "REVERSED" },
      })
        .select({
          sourceType: 1,
          title: 1,
          description: 1,
          amount: 1,
          direction: 1,
          status: 1,
          currency: 1,
          dateKey: 1,
          createdAt: 1,
          executionJobId: 1,
          breakdown: 1,
        })
        .sort({ createdAt: -1 })
        .limit(POCKET_LEDGER_RECENT_LIMIT)
        .lean(),

      WorkerPocketLedger.aggregate([
        {
          $match: {
            workerId: worker._id,
            status: { $ne: "REVERSED" },
            sourceType: { $ne: "PAYOUT" },
            $or: [
              {
                dateKey: {
                  $gte: rolling30StartKey,
                  $lte: rolling30EndKey,
                },
              },
              {
                dateKey: "",
                createdAt: {
                  $gte: rollingStartAt,
                  $lt: rollingEndExclusive,
                },
              },
            ],
          },
        },
        {
          $group: {
            _id: null,
            credits: {
              $sum: {
                $cond: [
                  {
                    $eq: [
                      "$direction",
                      "CREDIT",
                    ],
                  },
                  "$amount",
                  0,
                ],
              },
            },
            debits: {
              $sum: {
                $cond: [
                  {
                    $eq: [
                      "$direction",
                      "DEBIT",
                    ],
                  },
                  "$amount",
                  0,
                ],
              },
            },
            bonuses: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      {
                        $eq: [
                          "$direction",
                          "CREDIT",
                        ],
                      },
                      {
                        $in: [
                          "$sourceType",
                          [
                            "EARLY_COMPLETION_BONUS",
                            "QUALITY_BONUS",
                            "SAFETY_BONUS",
                            "ATTENDANCE_BONUS",
                          ],
                        ],
                      },
                    ],
                  },
                  "$amount",
                  0,
                ],
              },
            },
            deductions: {
              $sum: {
                $cond: [
                  {
                    $eq: [
                      "$direction",
                      "DEBIT",
                    ],
                  },
                  "$amount",
                  0,
                ],
              },
            },
          },
        },
      ]),

      WorkerPocketLedger.aggregate([
        {
          $match: {
            workerId: worker._id,
            status: "PAID",
            sourceType: "PAYOUT",
            direction: "DEBIT",
          },
        },
        {
          $group: {
            _id: null,
            total: { $sum: "$amount" },
          },
        },
      ]),
    ]);

    const rollingTotals =
      rollingLedgerTotals?.[0] || {};

    const rolling30Credits = money(
      rollingTotals.credits || 0
    );

    const rolling30Debits = money(
      rollingTotals.debits || 0
    );

    const rolling30Net = money(
      rolling30Credits -
      rolling30Debits
    );

    const bonuses = money(
      rollingTotals.bonuses || 0
    );

    const deductions = money(
      rollingTotals.deductions || 0
    );

    const hajariAmount = money(
      currentWeek?.netPay || 0
    );

    const attendanceGross = money(
      currentWeek?.grossPay || 0
    );

    const attendanceDeductions = money(
      currentWeek?.attendanceDeductionTotal || 0
    );

    const attendanceOvertime = money(
      currentWeek?.overtimeTotal || 0
    );

    const targetCredited = money(
      target.credited || 0
    );

    const response = {
      success: true,

      businessWeek: {
        startDay: "MONDAY",
        endDay: "SATURDAY",
        workingDays: 6,
        sundayCheckInAllowed: false,
        weekStartKey: currStartKey,
        weekEndKey: currEndKey,
      },

      rolling30: {
        startKey: rolling30StartKey,
        endKey: rolling30EndKey,
        days: 30,
        credits: rolling30Credits,
        deductions: rolling30Debits,
        netAmount: rolling30Net,
        bonuses,
      },

      summary: {
        rolling30Total:
          rolling30Net,

        thisWeekTotal: money(
          hajariAmount +
          targetCredited
        ),

        hajariEarnings:
          hajariAmount,

        targetJobEarnings:
          targetCredited,

        bonuses,

        attendanceGross,

        attendanceDeductions,

        attendanceOvertime,

        pendingApproval:
          target.pendingApproval,

        approvedNotCredited:
          target.approved,

        paid: money(
          payoutTotals?.[0]?.total || 0
        ),
      },

      currentWeek: {
        weekStartKey:
          currentWeek?.weekStartKey ||
          currStartKey,

        weekEndKey:
          currentWeek?.weekEndKey ||
          currEndKey,

        earningsAmount:
          hajariAmount,

        daysWorked: Number(
          currentWeek?.daysWorked || 0
        ),

        overtimeTotal: money(
          currentWeek?.overtimeTotal
        ),

        bonusTotal: money(
          Number(
            currentWeek?.complianceBonusTotal || 0
          ) +
          Number(
            currentWeek?.attendance30Bonus || 0
          ) +
          Number(
            currentWeek?.incentiveTotal || 0
          )
        ),

        grossAmount:
          attendanceGross,

        deductionTotal:
          attendanceDeductions,

        netAmount:
          hajariAmount,

        status:
          currentWeek?.status?.state ||
          "DRAFT",

        locked:
          Boolean(currentWeek?.locked),
      },

      targetJobs:
        target.jobs,

      ledger: ledgerEntries.map(
        (entry) => ({
          id: entry._id,
          sourceType: entry.sourceType,
          title: entry.title,
          description:
            entry.description,
          amount: money(
            entry.amount
          ),
          direction:
            entry.direction,
          status:
            entry.status,
          currency:
            entry.currency,
          dateKey:
            entry.dateKey,
          createdAt:
            entry.createdAt,
          executionJobId:
            entry.executionJobId,
          breakdown:
            entry.breakdown,
        })
      ),

      previousPayout: {
        weekStartKey:
          prevStartKey,

        weekEndKey:
          addDaysKey(
            prevStartKey,
            5
          ),

        amount: money(
          previousWeek?.netPay || 0
        ),

        status:
          previousWeek?.status?.state ||
          "UNPAID",

        locked:
          Boolean(
            previousWeek?.locked
          ),
      },

      meta: {
        generatedAt:
          new Date().toISOString(),

        durationMs:
          Date.now() - startedAt,

        settlementCacheMs:
          CURRENT_SETTLEMENT_STALE_MS,
      },
    };

    return res.json(
      response
    );
  } catch (e) {
    console.error(
      "Pocket summary error:",
      e
    );

    return res.status(500).json({
      success: false,
      message:
        "Failed to load pocket summary",
    });
  }
};

