import PackageProgress from "../../models/intelligence/PackageProgress.js";
import WorkerRequirementPlan from "../../models/intelligence/WorkerRequirementPlan.js";
import WorkerAllocation from "../../models/intelligence/WorkerAllocation.js";
import WorkerJob from "../../models/intelligence/WorkerJob.js";

export async function recalculatePackageProgress(
    workOrderId
) {
    const plan =
        await WorkerRequirementPlan.findOne({
            workOrderId,
            isActive: true,
        }).lean();

    if (!plan) return [];

    const packageMap = {};

    for (const role of plan.roles || []) {
        const packageId =
            String(role.packageId);

        if (!packageMap[packageId]) {
            packageMap[packageId] = {
                packageId: role.packageId,
                packageType:
                    role.packageType,
                packageTitle:
                    role.packageTitle,
                tradeKey:
                    role.tradeKey,
                required: 0,
            };
        }

        packageMap[
            packageId
        ].required += Number(
            role.requiredWorkers || 0
        );
    }

    const allocations =
        await WorkerAllocation.find({
            workOrderId,
            isActive: true,
        }).lean();

    const jobs =
        await WorkerJob.find({
            workOrderId,
            isActive: true,
        }).lean();

    const results = [];

    for (const packageId of Object.keys(
        packageMap
    )) {
        const pkg =
            packageMap[packageId];

        const assigned =
            allocations.filter(
                (a) =>
                    String(
                        a.packageId
                    ) === packageId
            ).length;

        const completed =
            jobs.filter(
                (j) =>
                    String(
                        j.packageId
                    ) === packageId &&
                    j.status ===
                    "WORK_COMPLETED"
            ).length;

        const progress =
            pkg.required > 0
                ? Math.round(
                    (completed /
                        pkg.required) *
                    100
                )
                : 0;

        const status =
            progress >= 100
                ? "COMPLETED"
                : assigned > 0
                    ? "IN_PROGRESS"
                    : "NOT_STARTED";

        const row =
            await PackageProgress.findOneAndUpdate(
                {
                    workOrderId,
                    packageId:
                        pkg.packageId,
                },
                {
                    $set: {
                        workOrderId,

                        packageId:
                            pkg.packageId,

                        packageType:
                            pkg.packageType,

                        packageTitle:
                            pkg.packageTitle,

                        tradeKey:
                            pkg.tradeKey,

                        totalWorkersRequired:
                            pkg.required,

                        totalWorkersAssigned:
                            assigned,

                        totalWorkersCompleted:
                            completed,

                        progressPercent:
                            progress,

                        status,

                        lastCalculatedAt:
                            new Date(),
                    },
                },
                {
                    upsert: true,
                    new: true,
                }
            );

        results.push(row);
    }

    return results;
}