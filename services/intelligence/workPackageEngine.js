import WorkPackage from "../../models/intelligence/WorkPackage.js";
import WorkPackageTemplate from "../../models/intelligence/WorkPackageTemplate.js";

function normalizeKey(value = "") {
    return String(value || "")
        .trim()
        .toLowerCase()
        .replace(/&/g, "and")
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");
}

function packageMatchesSelection(pkg, selectedServiceKeys = []) {
    if (!selectedServiceKeys.length) return true;

    const packageKeys = [
        pkg.serviceValue,
        pkg.serviceLabel,
        pkg.packageType,
        pkg.title,
        pkg.tradeKey,
    ].map(normalizeKey).filter(Boolean);

    return selectedServiceKeys.some((selectedKey) =>
        packageKeys.some((packageKey) => packageKey === selectedKey)
    );
}

export async function generateWorkPackages({
    workOrder,
    workTypeKey,
    quantity,
    selectedServiceKeys = [],
}) {
    const candidateKeys = [
        workTypeKey,
        workTypeKey.replace(/^rcc_work_/, "rcc_"),
        workTypeKey.replace(/^rcc_/, "rcc_work_"),
    ];

    const template = await WorkPackageTemplate.findOne({
        workTypeKey: { $in: candidateKeys },
        isActive: true,
    }).lean();

    if (!template) {
        throw new Error(`No package template found for ${workTypeKey}. Tried: ${candidateKeys.join(", ")}`);
    }

    const resolvedSelectedKeys = Array.isArray(selectedServiceKeys)
        ? selectedServiceKeys.map(normalizeKey).filter(Boolean)
        : [];

    let selectedPackages = (template.packages || []).filter((pkg) =>
        packageMatchesSelection(pkg, resolvedSelectedKeys)
    );

    if (!selectedPackages.length && !resolvedSelectedKeys.length) {
        selectedPackages = template.packages || [];
    }

    if (!selectedPackages.length) {
        throw new Error(
            `No matching service packages found for ${workTypeKey}. Selected: ${resolvedSelectedKeys.join(", ")}`
        );
    }

    const packageTypesInThisPlan = selectedPackages.map((pkg) => pkg.packageType);

    await WorkPackage.updateMany(
        {
            workOrderId: workOrder._id,
            packageType: { $nin: packageTypesInThisPlan },
        },
        {
            $set: {
                isActive: false,
                status: "CANCELLED",
            },
        }
    );

    const packages = [];

    for (const item of selectedPackages) {
        const estimatedDays = Math.max(
            1,
            Math.ceil(Number(quantity || 1) / Math.max(1, Number(item.productivityPerDay || 1)))
        );

        const packageCode = `${workOrder.workOrderNo}-${item.sequenceNo}`;

        const pkg = await WorkPackage.findOneAndUpdate(
            {
                workOrderId: workOrder._id,
                packageType: item.packageType,
            },
            {
                $set: {
                    packageCode,
                    title: item.title,
                    packageType: item.packageType,
                    tradeKey: item.tradeKey,
                    sequenceNo: item.sequenceNo,
                    quantity,
                    unit: item.defaultUnit,
                    estimatedDays,
                    status: "READY",
                    isActive: true,
                    metadata: {
                        workTypeKey,
                        selectedServiceKeys: resolvedSelectedKeys,
                        serviceValue: item.serviceValue || "",
                    },
                },
            },
            { new: true, upsert: true, runValidators: true }
        );

        packages.push(pkg);
    }

    return packages;
}