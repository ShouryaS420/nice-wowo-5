import dotenv from "dotenv";
import mongoose from "mongoose";

import WorkCategory from "../models/workCatalog/WorkCategory.js";
import WorkType from "../models/workCatalog/WorkType.js";
import PricingOptionRule from "../models/workCatalog/PricingOptionRule.js";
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

function normalizeUnit(unit = "sqft") {
    const value = String(unit || "sqft").toLowerCase().trim();

    if (["sq.ft", "sqft", "sq ft"].includes(value)) return "sqft";
    if (["rft", "running ft"].includes(value)) return "rft";
    if (["point", "points"].includes(value)) return "point";
    if (["nos", "no", "count", "columns", "footings", "frames", "flights", "bathrooms", "kitchens", "sets"].includes(value)) return "nos";
    if (["day", "days", "helper-days", "helper_days"].includes(value)) return "day";
    if (["job", "jobs"].includes(value)) return "job";

    return "sqft";
}

function getPricingRulesFromOption({ option, categoryKey, categoryName, workTypeKey, workTypeName, optionGroupKey, optionGroupTitle, unit }) {
    const rules = [];

    const optionValue = normalizeKey(option.key || option.value);
    const optionLabel = option.title || option.label || optionValue;

    if (!optionValue) return rules;

    if (Number(option.rate || 0) > 0) {
        rules.push({
            pricingType: "RATE_PER_UNIT",
            amount: Number(option.rate),
        });
    }

    if (Number(option.packageRate || 0) > 0) {
        rules.push({
            pricingType: "PACKAGE_RATE",
            amount: Number(option.packageRate),
        });
    }

    if (Number(option.extraRate || 0) > 0) {
        rules.push({
            pricingType: "RATE_PER_UNIT",
            amount: Number(option.extraRate),
        });
    }

    if (Number(option.extraPercent || 0) > 0) {
        rules.push({
            pricingType: "EXTRA_PERCENT",
            extraPercent: Number(option.extraPercent),
            amount: Number(option.extraPercent),
        });
    }

    if (
        Number(option.wallRate || 0) > 0 ||
        Number(option.floorFixedRate || 0) > 0 ||
        Number(option.floorExtraRate || 0) > 0
    ) {
        rules.push({
            pricingType: "BATHROOM_TILING_COMBO",
            amount: Number(option.wallRate || option.floorFixedRate || 0),
            wallRate: Number(option.wallRate || 0),
            floorFixedRate: Number(option.floorFixedRate || 0),
            floorIncludedArea: Number(option.floorIncludedArea || 0),
            floorExtraRate: Number(option.floorExtraRate || 0),
        });
    }

    return rules.map((rule, index) => ({
        categoryKey,
        categoryName,
        workTypeKey,
        workTypeName,
        optionGroupKey,
        optionGroupTitle,
        optionValue,
        optionLabel,
        unit,
        priority: 100 + index,
        source: "WORK_FLOW_CONFIG",
        isActive: true,
        ...rule,
    }));
}

async function upsertRule(rule, category, workType) {
    await PricingOptionRule.findOneAndUpdate(
        {
            categoryKey: rule.categoryKey,
            workTypeKey: rule.workTypeKey || "",
            optionGroupKey: rule.optionGroupKey,
            optionValue: rule.optionValue,
            pricingType: rule.pricingType,
        },
        {
            $set: {
                ...rule,
                categoryId: category?._id || null,
                workTypeId: workType?._id || null,
            },
        },
        {
            upsert: true,
            new: true,
            runValidators: true,
        }
    );
}

async function seed() {
    if (!MONGO_URI) {
        throw new Error("MONGO_URI / MONGODB_URI missing");
    }

    await mongoose.connect(MONGO_URI);
    console.log("MongoDB connected");

    let count = 0;

    for (const [categoryKey, categoryConfig] of Object.entries(WORK_FLOW_CONFIG || {})) {
        const categorySlug = slugify(categoryKey);

        const category = await WorkCategory.findOne({
            slug: categorySlug,
        });

        const categoryName = categoryConfig.categoryName || categoryKey;

        const categoryLevelGroups = categoryConfig.optionSteps || [];

        for (const group of categoryLevelGroups) {
            for (const option of group.options || []) {
                const rules = getPricingRulesFromOption({
                    option,
                    categoryKey,
                    categoryName,
                    workTypeKey: "",
                    workTypeName: "",
                    optionGroupKey: normalizeKey(group.key),
                    optionGroupTitle: group.title || group.key,
                    unit: normalizeUnit(categoryConfig.unit || "sqft"),
                });

                for (const rule of rules) {
                    await upsertRule(rule, category, null);
                    count += 1;
                }
            }
        }

        const cleanWorkTypes = (categoryConfig.workTypes || []).filter((item) => {
            if (!item) return false;
            if (Array.isArray(item)) return Boolean(item[0] && item[1]);
            return Boolean(item.key && item.title);
        });

        for (const workTypeConfig of cleanWorkTypes) {
            const workTypeKey = Array.isArray(workTypeConfig)
                ? normalizeKey(workTypeConfig[0])
                : normalizeKey(workTypeConfig.key);

            const workTypeName = Array.isArray(workTypeConfig)
                ? workTypeConfig[1]
                : workTypeConfig.title;

            const unit = normalizeUnit(
                Array.isArray(workTypeConfig)
                    ? workTypeConfig[2]
                    : workTypeConfig.unit
            );

            const workType = category
                ? await WorkType.findOne({
                    categoryId: category._id,
                    slug: slugify(workTypeKey),
                })
                : null;

            const groups = [
                ...(workTypeConfig.preOptionSteps || []),
                ...(workTypeConfig.optionSteps || []),
            ];

            for (const group of groups) {
                for (const option of group.options || []) {
                    const rules = getPricingRulesFromOption({
                        option,
                        categoryKey,
                        categoryName,
                        workTypeKey,
                        workTypeName,
                        optionGroupKey: normalizeKey(group.key),
                        optionGroupTitle: group.title || group.key,
                        unit,
                    });

                    for (const rule of rules) {
                        await upsertRule(rule, category, workType);
                        count += 1;
                    }
                }
            }

            const conditionalFields = workTypeConfig.conditionalFields || {};

            for (const [conditionKey, conditionConfig] of Object.entries(conditionalFields)) {
                for (const field of conditionConfig.fields || []) {
                    for (const option of field.options || []) {
                        const rules = getPricingRulesFromOption({
                            option,
                            categoryKey,
                            categoryName,
                            workTypeKey,
                            workTypeName,
                            optionGroupKey: normalizeKey(field.key),
                            optionGroupTitle: field.label || field.key,
                            unit: normalizeUnit(conditionConfig.unit || unit),
                        });

                        for (const rule of rules) {
                            await upsertRule(rule, category, workType);
                            count += 1;
                        }
                    }

                    for (const extraRule of field.extraRules || []) {
                        if (Number(extraRule.extraPercent || 0) <= 0) continue;

                        const optionValue = `${normalizeKey(field.key)}_above_${extraRule.above}`;

                        await upsertRule(
                            {
                                categoryKey,
                                categoryName,
                                workTypeKey,
                                workTypeName,
                                optionGroupKey: normalizeKey(field.key),
                                optionGroupTitle: field.label || field.key,
                                optionValue,
                                optionLabel: `${field.label || field.key} above ${extraRule.above}`,
                                pricingType: "EXTRA_PERCENT",
                                unit: normalizeUnit(conditionConfig.unit || unit),
                                amount: Number(extraRule.extraPercent || 0),
                                extraPercent: Number(extraRule.extraPercent || 0),
                                priority: 200,
                                source: "WORK_FLOW_CONFIG",
                                isActive: true,
                            },
                            category,
                            workType
                        );

                        count += 1;
                    }
                }
            }
        }

        console.log(`Seeded pricing rules for ${categoryName}`);
    }

    await mongoose.disconnect();
    console.log(`✅ Pricing option rules seeded/updated: ${count}`);
}

seed().catch(async (error) => {
    console.error("Pricing seed failed:", error);
    await mongoose.disconnect();
    process.exit(1);
});