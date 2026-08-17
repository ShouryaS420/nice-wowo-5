import RiskAlert from "../../models/intelligence/RiskAlert.js";
import WorkerRequirementPlan from "../../models/intelligence/WorkerRequirementPlan.js";
import PackageProgress from "../../models/intelligence/PackageProgress.js";
import DemandForecastSnapshot from "../../models/intelligence/DemandForecastSnapshot.js";
import SupervisorProductivityLog from "../../models/intelligence/SupervisorProductivityLog.js";

async function createRisk(payload) {
    return RiskAlert.create(payload);
}

export async function detectWorkerShortageRisk(
    workOrderId
) {
    const plan =
        await WorkerRequirementPlan.findOne({
            workOrderId,
            isActive: true,
        }).lean();

    if (!plan) return null;

    const shortage =
        (plan.summary?.totalWorkersRequired || 0) -
        (plan.summary?.totalWorkersFilled || 0);

    if (shortage <= 0) return null;

    return createRisk({
        workOrderId,

        riskType: "WORKER_SHORTAGE",

        severity:
            shortage > 10
                ? "CRITICAL"
                : shortage > 5
                    ? "HIGH"
                    : "MEDIUM",

        title: "Worker shortage detected",

        description:
            `${shortage} workers still required.`,

        recommendation:
            "Increase recruitment or open worker pool.",
    });
}

export async function detectPackageDelayRisk(
    workOrderId
) {
    const packages =
        await PackageProgress.find({
            workOrderId,
            isActive: true,
        }).lean();

    const risks = [];

    for (const pkg of packages) {
        if (
            pkg.status === "IN_PROGRESS" &&
            pkg.progressPercent < 30
        ) {
            risks.push(
                await createRisk({
                    workOrderId,

                    packageId:
                        pkg.packageId,

                    riskType:
                        "PACKAGE_DELAY",

                    severity:
                        "HIGH",

                    title:
                        `${pkg.packageTitle} delayed`,

                    description:
                        `Package progress only ${pkg.progressPercent}%`,

                    recommendation:
                        "Increase manpower or supervisor monitoring.",
                })
            );
        }
    }

    return risks;
}

export async function detectSupervisorRisk(
    workOrderId
) {
    const row =
        await SupervisorProductivityLog.findOne({
            workOrderId,
        })
            .sort({
                dateKey: -1,
            })
            .lean();

    if (!row) return null;

    if (
        row.overallScore >= 60
    ) {
        return null;
    }

    return createRisk({
        workOrderId,

        supervisorId:
            row.supervisorId,

        riskType:
            "SUPERVISOR_RISK",

        severity:
            row.overallScore < 40
                ? "CRITICAL"
                : "HIGH",

        title:
            "Supervisor productivity low",

        description:
            `Score dropped to ${row.overallScore}`,

        recommendation:
            "Review supervisor performance.",
    });
}

export async function detectDemandSurgeRisk(
    cityKey
) {
    const forecast =
        await DemandForecastSnapshot.findOne({
            cityKey,
            windowDays: 7,
        })
            .sort({
                generatedAt: -1,
            })
            .lean();

    if (!forecast) return null;

    if (
        forecast.forecastStatus !==
        "CRITICAL"
    ) {
        return null;
    }

    return createRisk({
        cityKey,

        riskType:
            "DEMAND_SURGE",

        severity:
            "CRITICAL",

        title:
            "Demand surge expected",

        description:
            `${forecast.totalShortageWorkers} worker shortage predicted.`,

        recommendation:
            "Increase worker onboarding immediately.",
    });
}