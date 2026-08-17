import dotenv from "dotenv";
import mongoose from "mongoose";
import WorkPackageTemplate from "../models/intelligence/WorkPackageTemplate.js";

dotenv.config();

const MONGO_URI =
    process.env.MONGO_URI ||
    process.env.MONGODB_URI ||
    process.env.DB_URL;

function normalizeKey(value = "") {
    return String(value || "")
        .trim()
        .toLowerCase()
        .replace(/&/g, "and")
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");
}

function titleCase(value = "") {
    return String(value || "")
        .replace(/[-_]+/g, " ")
        .replace(/\w\S*/g, (txt) => txt[0].toUpperCase() + txt.slice(1).toLowerCase());
}

function getPackageMeta(serviceValue, workType) {
    const key = normalizeKey(serviceValue || workType?.slug);

    const map = {
        shuttering: { packageType: "SHUTTERING", tradeKey: "SHUTTERING", productivityPerDay: 350 },
        bar_bending: { packageType: "BAR_BENDING", tradeKey: "BAR_BENDING", productivityPerDay: 500 },
        deshuttering: { packageType: "DESHUTTERING", tradeKey: "DESHUTTERING", productivityPerDay: 700 },
        concrete: { packageType: "CONCRETE", tradeKey: "CONCRETE", productivityPerDay: 1000 },
        concrete_pouring: { packageType: "CONCRETE", tradeKey: "CONCRETE", productivityPerDay: 1000 },

        floor_tiling: { packageType: "TILING", tradeKey: "TILING", productivityPerDay: 250 },
        wall_tiling: { packageType: "TILING", tradeKey: "TILING", productivityPerDay: 220 },
        bathroom_tiling: { packageType: "TILING", tradeKey: "TILING", productivityPerDay: 180 },
        kitchen_dado: { packageType: "TILING", tradeKey: "TILING", productivityPerDay: 180 },
        kitchen_platform: { packageType: "TILING", tradeKey: "TILING", productivityPerDay: 60 },
        skirting: { packageType: "TILING", tradeKey: "TILING", productivityPerDay: 150 },
        door_frame_patti: { packageType: "TILING", tradeKey: "TILING", productivityPerDay: 20 },
        window_frame_patti: { packageType: "TILING", tradeKey: "TILING", productivityPerDay: 20 },

        app_membrane: { packageType: "WATERPROOFING", tradeKey: "WATERPROOFING", productivityPerDay: 350 },
        chemical: { packageType: "WATERPROOFING", tradeKey: "WATERPROOFING", productivityPerDay: 350 },
        liquid_coating: { packageType: "WATERPROOFING", tradeKey: "WATERPROOFING", productivityPerDay: 350 },
        pu_coating: { packageType: "WATERPROOFING", tradeKey: "WATERPROOFING", productivityPerDay: 350 },

        gypsum_pop: { packageType: "FALSE_CEILING", tradeKey: "FALSE_CEILING", productivityPerDay: 250 },
        pvc_panel: { packageType: "FALSE_CEILING", tradeKey: "FALSE_CEILING", productivityPerDay: 300 },

        brickwork: { packageType: "MASONRY", tradeKey: "MASONRY", productivityPerDay: 350 },
        aac_blockwork: { packageType: "MASONRY", tradeKey: "MASONRY", productivityPerDay: 400 },
        compound_wall: { packageType: "MASONRY", tradeKey: "MASONRY", productivityPerDay: 300 },
        repair_masonry: { packageType: "MASONRY", tradeKey: "MASONRY", productivityPerDay: 250 },

        slab_conduit: { packageType: "ELECTRICAL", tradeKey: "ELECTRICAL", productivityPerDay: 80 },
        wall_conduit: { packageType: "ELECTRICAL", tradeKey: "ELECTRICAL", productivityPerDay: 80 },
        wiring: { packageType: "ELECTRICAL", tradeKey: "ELECTRICAL", productivityPerDay: 80 },
        db_connection: { packageType: "ELECTRICAL", tradeKey: "ELECTRICAL", productivityPerDay: 5 },
        earthing: { packageType: "ELECTRICAL", tradeKey: "ELECTRICAL", productivityPerDay: 5 },

        cpvc_water_line: { packageType: "PLUMBING", tradeKey: "PLUMBING", productivityPerDay: 30 },
        upvc_drainage: { packageType: "PLUMBING", tradeKey: "PLUMBING", productivityPerDay: 30 },
        bathroom_plumbing: { packageType: "PLUMBING", tradeKey: "PLUMBING", productivityPerDay: 3 },
        kitchen_plumbing: { packageType: "PLUMBING", tradeKey: "PLUMBING", productivityPerDay: 5 },
        repair_leakage: { packageType: "PLUMBING", tradeKey: "PLUMBING", productivityPerDay: 5 },

        interior: { packageType: "PAINTING", tradeKey: "PAINTING", productivityPerDay: 500 },
        exterior: { packageType: "PAINTING", tradeKey: "PAINTING", productivityPerDay: 450 },
        primer: { packageType: "PAINTING", tradeKey: "PAINTING", productivityPerDay: 700 },
        putty: { packageType: "PAINTING", tradeKey: "PAINTING", productivityPerDay: 500 },
        texture: { packageType: "PAINTING", tradeKey: "PAINTING", productivityPerDay: 250 },

        material_shifting: { packageType: "HELPER", tradeKey: "HELPER", productivityPerDay: 1 },
        loading_unloading: { packageType: "HELPER", tradeKey: "HELPER", productivityPerDay: 1 },
        site_cleaning: { packageType: "HELPER", tradeKey: "HELPER", productivityPerDay: 1 },
        concrete_mixing: { packageType: "HELPER", tradeKey: "HELPER", productivityPerDay: 1 },
        general_helper: { packageType: "HELPER", tradeKey: "HELPER", productivityPerDay: 1 },
    };

    return map[key] || {
        packageType: normalizeKey(workType?.slug || serviceValue).toUpperCase(),
        tradeKey: normalizeKey(workType?.slug || serviceValue).toUpperCase(),
        productivityPerDay: 300,
    };
}

function getServiceOptions(workType) {
    const groups = Array.isArray(workType.optionGroups) ? workType.optionGroups : [];
    const servicesGroup = groups.find((group) => group.key === "services");
    return Array.isArray(servicesGroup?.options)
        ? servicesGroup.options.filter((option) => option.isActive !== false)
        : [];
}

async function run() {
    if (!MONGO_URI) throw new Error("MongoDB URI missing.");

    await mongoose.connect(MONGO_URI);
    console.log("Connected to MongoDB");

    const categories = await mongoose.connection
        .collection("work-categories")
        .find({ isActive: true })
        .toArray();

    const workTypes = await mongoose.connection
        .collection("work-types")
        .find({ isActive: true })
        .toArray();

    const categoryMap = new Map(categories.map((cat) => [String(cat._id), cat]));

    let count = 0;

    for (const workType of workTypes) {
        const category = categoryMap.get(String(workType.categoryId));
        if (!category) continue;

        const categoryKey = normalizeKey(category.slug || category.name);
        const workTypeSlug = normalizeKey(workType.slug || workType.title);
        const workTypeKey = `${categoryKey}_${workTypeSlug}`;

        const serviceOptions = getServiceOptions(workType);

        const packages = serviceOptions.length
            ? serviceOptions.map((option, index) => {
                const meta = getPackageMeta(option.value, workType);

                return {
                    sequenceNo: index + 1,
                    packageType: meta.packageType,
                    title: option.label || titleCase(option.value),
                    tradeKey: meta.tradeKey,
                    serviceValue: normalizeKey(option.value),
                    serviceLabel: option.label || titleCase(option.value),
                    defaultUnit: workType.unit || "sqft",
                    productivityPerDay: meta.productivityPerDay,
                };
            })
            : [
                {
                    sequenceNo: 1,
                    packageType: getPackageMeta(workType.slug, workType).packageType,
                    title: workType.title || titleCase(workType.slug),
                    tradeKey: getPackageMeta(workType.slug, workType).tradeKey,
                    serviceValue: normalizeKey(workType.slug),
                    serviceLabel: workType.title || titleCase(workType.slug),
                    defaultUnit: workType.unit || "sqft",
                    productivityPerDay: getPackageMeta(workType.slug, workType).productivityPerDay,
                },
            ];

        await WorkPackageTemplate.findOneAndUpdate(
            { workTypeKey },
            {
                $set: {
                    workTypeKey,
                    workTypeName: `${category.name} - ${workType.title}`,
                    categorySlug: category.slug,
                    workTypeSlug: workType.slug,
                    packages,
                    isActive: true,
                },
            },
            { upsert: true, new: true, runValidators: true }
        );

        count += 1;
    }

    console.log(`Seeded/updated ${count} work package templates.`);
    await mongoose.disconnect();
    process.exit(0);
}

run().catch(async (error) => {
    console.error("Seed failed:", error);
    await mongoose.disconnect();
    process.exit(1);
});