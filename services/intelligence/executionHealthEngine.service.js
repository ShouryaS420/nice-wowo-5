import WorkOrderProgress from "../../models/intelligence/WorkOrderProgress.js";
import WorkerRequirementPlan from "../../models/intelligence/WorkerRequirementPlan.js";
import SupervisorProductivityLog from "../../models/intelligence/SupervisorProductivityLog.js";
import PackageProgress from "../../models/intelligence/PackageProgress.js";
import RiskAlert from "../../models/intelligence/RiskAlert.js";
import ExecutionHealthScore from "../../models/intelligence/ExecutionHealthScore.js";

function clamp(value) {
    return Math.max(
        0,
        Math.min(100, Math.round(value || 0))
    );
}

function getHealthStatus(score) {
    if (score >= 80) return "HEALTHY";
    if (score >= 60) return "WATCH";
    if (score >= 40) return "RISK";
    return "CRITICAL";
}

export async function calculateExecutionHealthScore(
    workOrderId
) {
    const progress =
        await WorkOrderProgress.findOne({
            workOrderId,
        }).lean();

    const workerPlan =
        await WorkerRequirementPlan.findOne({
            workOrderId,
            isActive: true,
        }).lean();

    const supervisor =
        await SupervisorProductivityLog.findOne({
            workOrderId,
        })
            .sort({
                dateKey: -1,
            })
            .lean();

    const packages =
        await PackageProgress.find({
            workOrderId,
            isActive: true,
        }).lean();

    const risks =
        await RiskAlert.find({
            workOrderId,
            isResolved: false,
        }).lean();

    const progressScore =
        progress?.progressPercent || 0;

    let workforceScore = 100;

    if (workerPlan) {
        const required =
            workerPlan.summary
                ?.totalWorkersRequired || 0;

        const filled =
            workerPlan.summary
                ?.totalWorkersFilled || 0;

        workforceScore =
            required > 0
                ? Math.round(
                    (filled / required) *
                    100
                )
                : 100;
    }

    const productivityScore =
        supervisor?.overallScore || 0;

    const packageScore =
        packages.length > 0
            ? Math.round(
                packages.reduce(
                    (sum, item) =>
                        sum +
                        (item.progressPercent || 0),
                    0
                ) / packages.length
            )
            : 0;

    const riskPenaltyScore =
        Math.min(
            risks.length * 10,
            100
        );

    const qualityScore =
        productivityScore;

    const healthScore = clamp(
        progressScore * 0.25 +
        workforceScore * 0.20 +
        productivityScore * 0.20 +
        packageScore * 0.15 +
        qualityScore * 0.05 +
        (100 - riskPenaltyScore) *
        0.15
    );

    const row =
        await ExecutionHealthScore.findOneAndUpdate(
            {
                workOrderId,
            },
            {
                $set: {
                    progressScore,

                    workforceScore,

                    productivityScore,

                    packageScore,

                    riskPenaltyScore,

                    qualityScore,

                    activeRiskCount:
                        risks.length,

                    healthScore,

                    healthStatus:
                        getHealthStatus(
                            healthScore
                        ),

                    lastCalculatedAt:
                        new Date(),
                },
            },
            {
                upsert: true,
                new: true,
            }
        );

    return row;
}