import WorkPackage from "../../models/intelligence/WorkPackage.js";
import WorkerRequirementTemplate from "../../models/intelligence/WorkerRequirementTemplate.js";
import WorkerRequirementPlan from "../../models/intelligence/WorkerRequirementPlan.js";

function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
}

function calculateRequiredWorkers(role, quantity) {
    if (role.ratioType === "FIXED" || role.ratioType === "PER_PACKAGE") {
        return clamp(
            Math.ceil(role.workersPerUnit || role.minWorkers || 1),
            role.minWorkers || 1,
            role.maxWorkers || 50
        );
    }

    const unitSize = Math.max(1, Number(role.unitSize || 1));
    const workersPerUnit = Math.max(1, Number(role.workersPerUnit || 1));

    const calculated = Math.ceil((Number(quantity || 0) / unitSize) * workersPerUnit);

    return clamp(
        calculated,
        role.minWorkers || 1,
        role.maxWorkers || 50
    );
}

function buildSummary(roles, packages) {
    const totalWorkersRequired = roles.reduce(
        (sum, role) => sum + Number(role.requiredWorkers || 0),
        0
    );

    const totalWorkersFilled = roles.reduce(
        (sum, role) => sum + Number(role.filledWorkers || 0),
        0
    );

    const mandatoryWorkersRequired = roles
        .filter((role) => role.priority === "MANDATORY")
        .reduce((sum, role) => sum + Number(role.requiredWorkers || 0), 0);

    const optionalWorkersRequired = roles
        .filter((role) => role.priority === "OPTIONAL")
        .reduce((sum, role) => sum + Number(role.requiredWorkers || 0), 0);

    return {
        totalPackages: packages.length,
        totalRoles: roles.length,
        totalWorkersRequired,
        totalWorkersFilled,
        mandatoryWorkersRequired,
        optionalWorkersRequired,
    };
}

export async function generateWorkerRequirementPlan({ workOrderId }) {
    const packages = await WorkPackage.find({
        workOrderId,
        isActive: true,
    })
        .sort({ sequenceNo: 1 })
        .lean();

    if (!packages.length) {
        throw new Error("No work packages found. Generate work packages first.");
    }

    const packageTypes = [...new Set(packages.map((pkg) => pkg.packageType))];

    const templates = await WorkerRequirementTemplate.find({
        packageType: { $in: packageTypes },
        isActive: true,
    }).lean();

    const templateMap = new Map(
        templates.map((template) => [template.packageType, template])
    );

    const roles = [];

    packages.forEach((pkg) => {
        const template = templateMap.get(pkg.packageType);

        if (!template) return;

        template.roles.forEach((role) => {
            const requiredWorkers = calculateRequiredWorkers(role, pkg.quantity);

            roles.push({
                packageId: pkg._id,
                packageType: pkg.packageType,
                packageTitle: pkg.title,
                tradeKey: role.tradeKey,
                roleKey: role.roleKey,
                roleName: role.roleName,
                requiredWorkers,
                filledWorkers: 0,
                priority: role.priority || "MANDATORY",
                status: "PENDING",
            });
        });
    });

    if (!roles.length) {
        throw new Error("No worker requirement roles found for generated packages.");
    }

    const summary = buildSummary(roles, packages);

    const plan = await WorkerRequirementPlan.findOneAndUpdate(
        { workOrderId },
        {
            $set: {
                roles,
                summary,
                status: "PENDING",
                generatedAt: new Date(),
                isActive: true,
            },
        },
        {
            new: true,
            upsert: true,
            runValidators: true,
        }
    );

    return plan;
}