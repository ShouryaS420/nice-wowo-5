// server/scripts/seedWorkCatalogFromConfig.js

import mongoose from "mongoose";
import dotenv from "dotenv";

import WorkCategory from "../models/workCatalog/WorkCategory.js";
import WorkType from "../models/workCatalog/WorkType.js";
import RateCard from "../models/workCatalog/RateCard.js";
import MaterialChecklistTemplate from "../models/workCatalog/MaterialChecklistTemplate.js";
import WorkerRoleTemplate from "../models/workCatalog/WorkerRoleTemplate.js";

import { WORK_FLOW_CONFIG } from "../config/workFlowConfig.js";

dotenv.config();

const MONGO_URI = process.env.MONGO_URI || process.env.MONGODB_URI;

function slugify(value = "") {
    return String(value || "")
        .toLowerCase()
        .trim()
        .replace(/&/g, "and")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
}

function normalizeKey(value = "") {
    return String(value || "")
        .toLowerCase()
        .trim()
        .replace(/&/g, "and")
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");
}

function normalizeUnit(unit) {
    const value = String(unit || "sqft").toLowerCase().trim();

    if (["sq.ft", "sqft", "sq ft", "sq.ft."].includes(value)) return "sqft";
    if (["rft", "running ft", "running feet"].includes(value)) return "rft";
    if (["points", "point"].includes(value)) return "point";

    if (
        [
            "nos",
            "no",
            "count",
            "columns",
            "footings",
            "frames",
            "flights",
            "bathrooms",
            "kitchens",
            "jobs",
            "sets",
            "db",
            "bath",
            "kitchen",
        ].includes(value)
    ) {
        return "nos";
    }

    if (["day", "days", "helper-days", "helper_days"].includes(value)) return "day";

    return "sqft";
}

function defaultRateForCategory(categoryKey, workTypeKey) {
    const rates = {
        rcc_work: 70,
        tiling: 70,
        waterproofing: 100,
        false_ceiling: 80,
        masonry: 28,
        electrical: 250,
        plumbing: 650,
        painting: 40,
        helper_work: 900,
    };

    if (categoryKey === "rcc_work" && workTypeKey === "bar_bending") return 45;

    return rates[categoryKey] || 100;
}

function getPrimaryRateFromOptions(workTypeConfig, categoryConfig, fallbackRate) {
    const groups = [
        ...(workTypeConfig?.preOptionSteps || []),
        ...(categoryConfig?.optionSteps || []),
        ...(workTypeConfig?.optionSteps || []),
    ];

    for (const group of groups) {
        for (const option of group.options || []) {
            const value =
                Number(option.packageRate || 0) ||
                Number(option.rate || 0) ||
                Number(option.wallRate || 0) ||
                Number(option.floorFixedRate || 0) ||
                Number(option.extraRate || 0);

            if (value > 0) return value;
        }
    }

    return fallbackRate;
}

function normalizeFieldOptions(options = []) {
    if (!Array.isArray(options)) return [];

    return options.map((option, index) => ({
        label: option.title || option.label || "",
        value: option.key || option.value || "",
        extraPercent: Number(option.extraPercent || 0),
        extraRate: Number(option.extraRate || option.rate || 0),
        packageRate: Number(option.packageRate || 0),
        displayOrder: index,
        isActive: option.isActive !== false,
    }));
}

function normalizeMeasurementFields(fields = [], unit = "sqft") {
    if (!Array.isArray(fields) || fields.length === 0) {
        return [
            {
                key: unit === "rft" ? "rft" : unit === "nos" ? "count" : "area",
                label: unit === "rft" ? "Length" : unit === "nos" ? "Count" : "Area",
                unit,
                suffix: unit,
                inputType: "number",
                placeholder: "",
                required: true,
                min: 0,
                max: null,
                options: [],
                extraRules: [],
                displayOrder: 0,
            },
        ];
    }

    return fields.map((field, index) => ({
        key: field.key,
        label: field.label || field.title || field.key,
        unit: normalizeUnit(field.suffix || field.unit || unit),
        suffix: field.suffix || field.unit || unit,
        inputType: field.inputType || "number",
        placeholder: field.placeholder || "",
        required: field.required ?? true,
        min: field.min ?? 0,
        max: field.max ?? null,
        options: normalizeFieldOptions(field.options || []),
        extraRules: Array.isArray(field.extraRules)
            ? field.extraRules.map((rule) => ({
                above: Number(rule.above || 0),
                extraPercent: Number(rule.extraPercent || 0),
                extraRate: Number(rule.extraRate || 0),
            }))
            : [],
        displayOrder: index,
    }));
}

function normalizeOptionGroups(workTypeConfig = {}, categoryOptionSteps = []) {
    const groups = [
        ...(workTypeConfig.preOptionSteps || []),
        ...(categoryOptionSteps || []),
        ...(workTypeConfig.optionSteps || []),
    ];

    return groups
        .filter(Boolean)
        .map((group, groupIndex) => ({
            key: group.key,
            title: group.title,
            helperText: group.helperText || "",
            required: group.required ?? true,
            selectionType: group.multiSelect ? "multiple" : "single",
            displayOrder: groupIndex,
            isActive: true,
            source: "WORK_FLOW_CONFIG",

            options: (group.options || []).map((option, optionIndex) => ({
                label: option.title || option.label || "",
                value: option.key || option.value || "",
                description: option.sub || option.description || "",
                icon: option.icon || "",

                rateMultiplier: Number(option.rateMultiplier || 1),

                extraRate: Number(option.extraRate || option.rate || 0),
                rate: Number(option.rate || option.extraRate || 0),
                packageRate: Number(option.packageRate || 0),
                extraPercent: Number(option.extraPercent || 0),

                wallRate: Number(option.wallRate || 0),
                floorFixedRate: Number(option.floorFixedRate || 0),
                floorIncludedArea: Number(option.floorIncludedArea || 0),
                floorExtraRate: Number(option.floorExtraRate || 0),

                isDefault: option.isDefault || false,
                displayOrder: optionIndex,
                isActive: option.isActive !== false,
            })),
        }));
}

function normalizeConditionalFields(conditionalFields = {}) {
    if (!conditionalFields || typeof conditionalFields !== "object") return {};

    const output = {};

    Object.entries(conditionalFields).forEach(([conditionKey, config]) => {
        output[conditionKey] = {
            measurementTitle: config.measurementTitle || "",
            unit: normalizeUnit(config.unit || "sqft"),
            formula: config.formula || "",
            fields: normalizeMeasurementFields(config.fields || [], config.unit || "sqft"),
        };
    });

    return output;
}

function getWorkTypeConfig(row) {
    if (!row) return null;

    if (Array.isArray(row)) {
        return {
            key: row[0] || "",
            title: row[1] || "",
            unit: row[2] || "sq.ft",
            description: row[3] || "",
            fields: [],
            preOptionSteps: [],
            optionSteps: [],
            conditionalFields: {},
            measurementType: "",
            measurementTitle: "",
        };
    }

    return {
        key: row.key || "",
        title: row.title || "",
        unit: row.unit || "sq.ft",
        description: row.description || "",
        fields: row.fields || [],
        preOptionSteps: row.preOptionSteps || [],
        optionSteps: row.optionSteps || [],
        conditionalFields: row.conditionalFields || {},
        measurementType: row.measurementType || "",
        measurementTitle: row.measurementTitle || "",
    };
}

function readinessOptions() {
    return [
        {
            label: "Available",
            value: "AVAILABLE",
            isBlocking: false,
        },
        {
            label: "Partial",
            value: "PARTIAL",
            isBlocking: false,
        },
        {
            label: "Missing",
            value: "MISSING",
            isBlocking: true,
        },
    ];
}

function yesNoOptions() {
    return [
        {
            label: "Yes",
            value: "YES",
            isBlocking: false,
        },
        {
            label: "No",
            value: "NO",
            isBlocking: true,
        },
    ];
}

function checklistItem({
    itemKey,
    title,
    sub = "",
    requiredHint = "",
    proofRequired = false,
    answerType = "YES_NO_PARTIAL",
    options = readinessOptions(),
    displayOrder = 0,
}) {
    return {
        itemKey,
        title,
        sub,
        requiredHint: requiredHint || sub,
        answerType,
        options,
        proofRequired,
        displayOrder,
        isActive: true,
    };
}

function getMaterialItems(categoryKey) {
    const common = {
        rcc_work: [
            checklistItem({
                itemKey: "drawing_available",
                title: "Structural Drawing Available",
                sub: "Verify latest slab/column/footing drawing is available on site.",
                proofRequired: true,
                options: yesNoOptions(),
            }),
            checklistItem({
                itemKey: "shuttering_material",
                title: "Shuttering Material Available",
                sub: "Check plywood, props, plates, channels and supports are available.",
                proofRequired: true,
            }),
            checklistItem({
                itemKey: "steel_rebar",
                title: "Steel / Rebar Available",
                sub: "Required steel diameter and quantity available as per drawing.",
                proofRequired: true,
            }),
            checklistItem({
                itemKey: "binding_wire",
                title: "Binding Wire Available",
                sub: "Binding wire available for steel fixing.",
                proofRequired: true,
            }),
            checklistItem({
                itemKey: "cover_blocks",
                title: "Cover Blocks Available",
                sub: "Required cover blocks available for correct concrete cover.",
                proofRequired: true,
            }),
            checklistItem({
                itemKey: "concrete_access",
                title: "Concrete Pour Access Ready",
                sub: "RMC pump/manual concrete access path is clear.",
                proofRequired: true,
            }),
            checklistItem({
                itemKey: "water_available",
                title: "Water Available",
                sub: "Water available for curing and site work.",
            }),
            checklistItem({
                itemKey: "electricity_available",
                title: "Electricity Available",
                sub: "Electricity available for cutting, vibrator and tools.",
            }),
            checklistItem({
                itemKey: "working_space_clear",
                title: "Working Space Clear",
                sub: "Area is clear and safe for labour movement.",
            }),
        ],

        tiling: [
            checklistItem({
                itemKey: "tiles_available",
                title: "Tiles Available On Site",
                sub: "Required tile quantity available at site.",
                proofRequired: true,
            }),
            checklistItem({
                itemKey: "tile_shade_confirmed",
                title: "Tile Shade / Batch Confirmed",
                sub: "Tile shade, size and batch are confirmed before fixing.",
                proofRequired: true,
            }),
            checklistItem({
                itemKey: "adhesive_cement_available",
                title: "Adhesive / Cement Available",
                sub: "Tile adhesive or cement material available for fixing.",
                proofRequired: true,
            }),
            checklistItem({
                itemKey: "grout_available",
                title: "Grout / Joint Filling Material Available",
                sub: "Grout or joint filling material is available.",
            }),
            checklistItem({
                itemKey: "surface_ready",
                title: "Surface Ready For Tiling",
                sub: "Surface is level, clean and ready for tile fixing.",
                proofRequired: true,
            }),
            checklistItem({
                itemKey: "water_available",
                title: "Water Available",
                sub: "Water available for tile work and cleaning.",
            }),
            checklistItem({
                itemKey: "electricity_available",
                title: "Electricity Available",
                sub: "Electricity available for tile cutter and tools.",
            }),
            checklistItem({
                itemKey: "material_access",
                title: "Material Access Available",
                sub: "Tiles can be moved safely to the working area.",
            }),
        ],

        waterproofing: [
            checklistItem({
                itemKey: "chemical_material_available",
                title: "Waterproofing Chemical / Membrane Available",
                sub: "Required waterproofing material available as per scope.",
                proofRequired: true,
            }),
            checklistItem({
                itemKey: "surface_clean",
                title: "Surface Clean And Ready",
                sub: "Surface is cleaned, dust-free and ready for application.",
                proofRequired: true,
            }),
            checklistItem({
                itemKey: "crack_repair_material",
                title: "Crack Repair Material Available",
                sub: "Crack filling or repair material available if required.",
                proofRequired: true,
            }),
            checklistItem({
                itemKey: "slope_drainage_ready",
                title: "Slope / Drainage Checked",
                sub: "Slope and drainage outlet condition checked.",
                options: yesNoOptions(),
            }),
            checklistItem({
                itemKey: "water_testing_available",
                title: "Water Available For Testing",
                sub: "Water available for ponding/leakage testing.",
            }),
        ],

        false_ceiling: [
            checklistItem({
                itemKey: "boards_panels_available",
                title: "Boards / Panels Available",
                sub: "Gypsum, POP or PVC panels available as per scope.",
                proofRequired: true,
            }),
            checklistItem({
                itemKey: "channels_frame_available",
                title: "Channels / Frame Material Available",
                sub: "GI channels, frame sections and support material available.",
                proofRequired: true,
            }),
            checklistItem({
                itemKey: "screws_fasteners_available",
                title: "Screws & Fasteners Available",
                sub: "Required screws, anchors and fixing accessories available.",
                proofRequired: true,
            }),
            checklistItem({
                itemKey: "level_marking_done",
                title: "Ceiling Level Marking Done",
                sub: "Ceiling level and layout marking available.",
                options: yesNoOptions(),
                proofRequired: true,
            }),
            checklistItem({
                itemKey: "working_height_access",
                title: "Working Height Access Available",
                sub: "Ladder/scaffolding available for ceiling height.",
            }),
            checklistItem({
                itemKey: "electricity_available",
                title: "Electricity Available",
                sub: "Electricity available for drill and cutting tools.",
            }),
        ],

        masonry: [
            checklistItem({
                itemKey: "bricks_blocks_available",
                title: "Bricks / Blocks Available",
                sub: "Required bricks, AAC blocks or masonry units available.",
                proofRequired: true,
            }),
            checklistItem({
                itemKey: "cement_sand_available",
                title: "Cement & Sand Available",
                sub: "Mortar material available for masonry work.",
                proofRequired: true,
            }),
            checklistItem({
                itemKey: "line_level_available",
                title: "Line & Level Marking Available",
                sub: "Wall line, level and layout marking completed.",
                proofRequired: true,
                options: yesNoOptions(),
            }),
            checklistItem({
                itemKey: "water_available",
                title: "Water Available",
                sub: "Water available for mortar and curing.",
            }),
            checklistItem({
                itemKey: "working_area_clear",
                title: "Working Area Clear",
                sub: "Masonry area is clear and accessible.",
            }),
            checklistItem({
                itemKey: "height_access_available",
                title: "Height Access Available",
                sub: "Scaffolding/working platform available if height work is required.",
            }),
        ],

        electrical: [
            checklistItem({
                itemKey: "electrical_layout_available",
                title: "Electrical Layout Available",
                sub: "Point layout or electrical drawing available.",
                proofRequired: true,
                options: yesNoOptions(),
            }),
            checklistItem({
                itemKey: "conduits_available",
                title: "Conduits Available",
                sub: "Required conduit pipes available.",
                proofRequired: true,
            }),
            checklistItem({
                itemKey: "boxes_available",
                title: "Switch Boxes / DB Material Available",
                sub: "Switch boxes, junction boxes and DB material available.",
                proofRequired: true,
            }),
            checklistItem({
                itemKey: "wires_cables_available",
                title: "Wires / Cables Available",
                sub: "Required wire/cable material available.",
                proofRequired: true,
            }),
            checklistItem({
                itemKey: "point_marking_done",
                title: "Point Marking Completed",
                sub: "Electrical point marking completed on wall/slab.",
                proofRequired: true,
                options: yesNoOptions(),
            }),
            checklistItem({
                itemKey: "wall_slab_ready",
                title: "Wall / Slab Ready",
                sub: "Wall/slab condition ready for electrical work.",
                proofRequired: true,
            }),
        ],

        plumbing: [
            checklistItem({
                itemKey: "pipes_available",
                title: "Pipe Material Available",
                sub: "CPVC, UPVC, SWR or required pipe material available.",
                proofRequired: true,
            }),
            checklistItem({
                itemKey: "fittings_available",
                title: "Fittings Available",
                sub: "Elbows, tees, couplers, valves and required fittings available.",
                proofRequired: true,
            }),
            checklistItem({
                itemKey: "point_marking_available",
                title: "Plumbing Point Marking Available",
                sub: "Bathroom/kitchen/utility point marking available.",
                proofRequired: true,
                options: yesNoOptions(),
            }),
            checklistItem({
                itemKey: "bathroom_area_ready",
                title: "Bathroom / Kitchen Area Ready",
                sub: "Work area is ready for plumbing line installation.",
                proofRequired: true,
            }),
            checklistItem({
                itemKey: "testing_access_available",
                title: "Testing Access Available",
                sub: "Water/testing access available for leakage test.",
            }),
            checklistItem({
                itemKey: "chasing_permission_clear",
                title: "Chasing / Cutting Clearance Available",
                sub: "Client/site has allowed required chasing or cutting.",
                options: yesNoOptions(),
            }),
        ],

        painting: [
            checklistItem({
                itemKey: "paint_primer_available",
                title: "Paint / Primer Available",
                sub: "Required paint, primer and shade material available.",
                proofRequired: true,
            }),
            checklistItem({
                itemKey: "putty_material_available",
                title: "Putty Material Available",
                sub: "Wall putty and surface preparation material available.",
                proofRequired: true,
            }),
            checklistItem({
                itemKey: "surface_ready",
                title: "Surface Ready For Painting",
                sub: "Wall surface is dry, clean and ready for painting.",
                proofRequired: true,
            }),
            checklistItem({
                itemKey: "shade_confirmed",
                title: "Paint Shade Confirmed",
                sub: "Paint shade/code approved by client.",
                proofRequired: true,
                options: yesNoOptions(),
            }),
            checklistItem({
                itemKey: "height_access_available",
                title: "Scaffolding / Ladder Available",
                sub: "Height access available where required.",
            }),
            checklistItem({
                itemKey: "electricity_available",
                title: "Electricity Available",
                sub: "Electricity available for sanding/tools if required.",
            }),
        ],

        helper_work: [
            checklistItem({
                itemKey: "work_instruction_clear",
                title: "Work Instruction Clear",
                sub: "Supervisor/client has clearly explained helper work.",
                options: yesNoOptions(),
            }),
            checklistItem({
                itemKey: "basic_tools_available",
                title: "Basic Tools Available",
                sub: "Required basic handling/cleaning tools available.",
            }),
            checklistItem({
                itemKey: "site_access_clear",
                title: "Site Access Clear",
                sub: "Material movement path and working access available.",
            }),
            checklistItem({
                itemKey: "safety_condition_ok",
                title: "Safety Condition Acceptable",
                sub: "Work area is safe for helper deployment.",
                options: yesNoOptions(),
            }),
        ],
    };

    return (common[categoryKey] || []).map((item, index) => ({
        ...item,
        displayOrder: index,
        isActive: true,
    }));
}

function getWorkerRoles(categoryKey) {
    const roles = {
        rcc_work: [
            ["Shuttering Carpenter", "SKILLED", 4, 2],
            ["Shuttering Helper", "HELPER", 3, 2],
            ["Bar Bender / Fitter", "SKILLED", 3, 2],
            ["Bar Bending Helper", "HELPER", 2, 2],
        ],
        tiling: [
            ["Tile Mason", "SKILLED", 2, 2],
            ["Tile Helper", "HELPER", 2, 2],
        ],
        waterproofing: [
            ["Waterproofing Applicator", "SKILLED", 2, 1],
            ["Waterproofing Helper", "HELPER", 1, 1],
        ],
        false_ceiling: [
            ["False Ceiling Fitter", "SKILLED", 2, 2],
            ["False Ceiling Helper", "HELPER", 2, 2],
        ],
        masonry: [
            ["Mason", "SKILLED", 2, 2],
            ["Mason Helper", "HELPER", 2, 2],
        ],
        electrical: [
            ["Electrician", "SKILLED", 1, 1],
            ["Electrical Helper", "HELPER", 1, 1],
        ],
        plumbing: [
            ["Plumber", "SKILLED", 1, 1],
            ["Plumbing Helper", "HELPER", 1, 1],
        ],
        painting: [
            ["Painter", "SKILLED", 2, 2],
            ["Painting Helper", "HELPER", 1, 2],
        ],
        helper_work: [["General Helper", "HELPER", 3, 1]],
    };

    return (roles[categoryKey] || [["Skilled Worker", "SKILLED", 1, 1]]).map(
        (role, index) => ({
            trade: role[0],
            skillLevel: role[1],
            defaultWorkers: role[2],
            defaultDays: role[3],
            notes: "",
            displayOrder: index,
            isActive: true,
        })
    );
}

async function seedWorkCatalog() {
    if (!MONGO_URI) {
        throw new Error("MONGO_URI / MONGODB_URI missing");
    }

    if (!WORK_FLOW_CONFIG || typeof WORK_FLOW_CONFIG !== "object") {
        throw new Error("WORK_FLOW_CONFIG is missing or invalid.");
    }

    await mongoose.connect(MONGO_URI);
    console.log("MongoDB connected");

    for (const [categoryIndex, [categoryKey, categoryConfig]] of Object.entries(
        WORK_FLOW_CONFIG
    ).entries()) {
        const categorySlug = slugify(categoryKey);

        const category = await WorkCategory.findOneAndUpdate(
            { slug: categorySlug },
            {
                name: categoryConfig.categoryName,
                slug: categorySlug,
                shortDescription: categoryConfig.description || "",
                description: categoryConfig.description || "",
                iconKey: categoryConfig.icon || categoryKey,
                imageKey: "",
                themeColor: "#E3324B",
                uploadTitle: categoryConfig.uploadTitle || "",
                uploadSub: categoryConfig.uploadSub || "",
                bookingModes: { labourOnly: true, materialAndLabour: false },
                displayOrder: categoryIndex,
                isActive: true,
                isFeatured: true,
            },
            { upsert: true, new: true, runValidators: true }
        );

        const categoryRate = Number(
            categoryConfig.baseRate || defaultRateForCategory(categoryKey)
        );

        await RateCard.findOneAndUpdate(
            {
                categoryId: category._id,
                workTypeId: null,
                serviceMode: "LABOUR_ONLY",
            },
            {
                categoryId: category._id,
                workTypeId: null,
                serviceMode: "LABOUR_ONLY",
                unit: "sqft",
                baseRate: categoryRate,
                minCharge: 0,
                platformFee: 10,
                gstPercent: 18,
                urgencyRules: {
                    normalPercent: 0,
                    urgentPercent: 10,
                    emergencyPercent: 20,
                },
                surgeRules: { enabled: true, maxPercent: 25 },
                effectiveFrom: new Date(),
                effectiveTo: null,
                isActive: true,
            },
            { upsert: true, new: true, runValidators: true }
        );

        await MaterialChecklistTemplate.findOneAndUpdate(
            {
                categoryId: category._id,
                workTypeId: null,
            },
            {
                categoryId: category._id,
                workTypeId: null,
                title: `${category.name} Material Readiness Checklist`,
                items: getMaterialItems(categoryKey),
                isActive: true,
            },
            { upsert: true, new: true, runValidators: true }
        );

        await WorkerRoleTemplate.findOneAndUpdate(
            {
                categoryId: category._id,
                workTypeId: null,
            },
            {
                categoryId: category._id,
                workTypeId: null,
                title: `${category.name} Worker Requirement Template`,
                roles: getWorkerRoles(categoryKey),
                isActive: true,
            },
            { upsert: true, new: true, runValidators: true }
        );

        const cleanWorkTypes = (categoryConfig.workTypes || []).filter((row) => {
            if (!row) return false;
            if (Array.isArray(row)) return Boolean(row[0] && row[1]);
            return Boolean(row.key && row.title);
        });

        for (const [workTypeIndex, row] of cleanWorkTypes.entries()) {
            const workTypeConfig = getWorkTypeConfig(row);

            if (!workTypeConfig?.key || !workTypeConfig?.title) {
                console.warn("Skipping invalid work type:", row);
                continue;
            }

            const unit = normalizeUnit(workTypeConfig.unit);
            const optionGroups = normalizeOptionGroups(
                workTypeConfig,
                categoryConfig.optionSteps || []
            );

            const measurementFields = normalizeMeasurementFields(
                workTypeConfig.fields || [],
                unit
            );

            const conditionalFields = normalizeConditionalFields(
                workTypeConfig.conditionalFields || {}
            );

            const workType = await WorkType.findOneAndUpdate(
                {
                    categoryId: category._id,
                    slug: slugify(workTypeConfig.key),
                },
                {
                    categoryId: category._id,
                    title: workTypeConfig.title,
                    slug: slugify(workTypeConfig.key),
                    shortDescription: workTypeConfig.description || "",
                    description: workTypeConfig.description || "",
                    iconKey: workTypeConfig.icon || "",
                    unit,
                    measurementType: workTypeConfig.measurementType || "",
                    measurementTitle: workTypeConfig.measurementTitle || "",
                    conditionalFields,
                    serviceModes: { labourOnly: true, materialAndLabour: false },
                    measurementFields,
                    optionGroups,
                    inclusions: [],
                    exclusions: [],
                    bookingSteps: [],
                    faqs: [],
                    displayOrder: workTypeIndex,
                    isActive: true,
                },
                { upsert: true, new: true, runValidators: true }
            );

            const baseRate = getPrimaryRateFromOptions(
                workTypeConfig,
                categoryConfig,
                defaultRateForCategory(categoryKey, workTypeConfig.key)
            );

            await RateCard.findOneAndUpdate(
                {
                    categoryId: category._id,
                    workTypeId: workType._id,
                    serviceMode: "LABOUR_ONLY",
                },
                {
                    categoryId: category._id,
                    workTypeId: workType._id,
                    serviceMode: "LABOUR_ONLY",
                    unit,
                    baseRate,
                    minCharge: 0,
                    platformFee: 10,
                    gstPercent: 18,
                    urgencyRules: {
                        normalPercent: 0,
                        urgentPercent: 10,
                        emergencyPercent: 20,
                    },
                    surgeRules: { enabled: true, maxPercent: 25 },
                    effectiveFrom: new Date(),
                    effectiveTo: null,
                    isActive: true,
                },
                { upsert: true, new: true, runValidators: true }
            );

            await MaterialChecklistTemplate.findOneAndUpdate(
                {
                    categoryId: category._id,
                    workTypeId: workType._id,
                },
                {
                    categoryId: category._id,
                    workTypeId: workType._id,
                    title: `${workTypeConfig.title} Material Readiness Checklist`,
                    items: getMaterialItems(categoryKey),
                    isActive: true,
                },
                { upsert: true, new: true, runValidators: true }
            );

            await WorkerRoleTemplate.findOneAndUpdate(
                {
                    categoryId: category._id,
                    workTypeId: workType._id,
                },
                {
                    categoryId: category._id,
                    workTypeId: workType._id,
                    title: `${workTypeConfig.title} Worker Requirement Template`,
                    roles: getWorkerRoles(categoryKey),
                    isActive: true,
                },
                { upsert: true, new: true, runValidators: true }
            );
        }

        console.log(`Seeded ${category.name}`);
    }

    await mongoose.disconnect();
    console.log("✅ Work catalog + rates + material + worker templates seeded from WORK_FLOW_CONFIG");
}

seedWorkCatalog().catch(async (error) => {
    console.error("Seed failed:", error);
    await mongoose.disconnect();
    process.exit(1);
});