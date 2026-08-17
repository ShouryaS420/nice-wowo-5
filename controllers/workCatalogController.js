import WorkCategory from "../models/workCatalog/WorkCategory.js";
import WorkType from "../models/workCatalog/WorkType.js";
import RateCard from "../models/workCatalog/RateCard.js";
import MaterialChecklistTemplate from "../models/workCatalog/MaterialChecklistTemplate.js";
import WorkerRoleTemplate from "../models/workCatalog/WorkerRoleTemplate.js";

function sendError(res, error, fallback = "Something went wrong") {
    return res.status(500).json({
        success: false,
        message: error?.message || fallback,
    });
}

function getFileUrl(req, file) {
    if (!file) return null;

    const baseUrl = `${req.protocol}://${req.get("host")}`;

    return {
        url: `${baseUrl}/uploads/work-categories/${file.filename}`,
        path: file.path,
        filename: file.filename,
        mimetype: file.mimetype,
        size: file.size,
    };
}

function parseJsonField(value, fallback) {
    if (value === undefined || value === null || value === "") return fallback;
    if (typeof value === "object") return value;

    try {
        return JSON.parse(value);
    } catch {
        return fallback;
    }
}

function parseBool(value, fallback = false) {
    if (value === undefined || value === null || value === "") return fallback;
    if (value === true || value === "true") return true;
    if (value === false || value === "false") return false;
    return fallback;
}

function getUploadedImage(req) {
    const baseUrl =
        "http://192.168.1.6:9000" ||
        `${req.protocol}://${req.get("host")}`;

    return {
        url: `${baseUrl}/uploads/work-categories/${req.file.filename}`,
        path: req.file.path,
        filename: req.file.filename,
        mimetype: req.file.mimetype,
        size: req.file.size,
    };
}

function normalizeCategoryPayload(req) {
    const body = req.body || {};
    const image = getUploadedImage(req);

    const payload = {
        name: String(body.name || "").trim(),
        slug: String(body.slug || "").trim(),
        shortDescription: String(body.shortDescription || "").trim(),
        description: String(body.description || "").trim(),
        iconKey: String(body.iconKey || "").trim(),
        imageKey: String(body.imageKey || "").trim(),
        themeColor: String(body.themeColor || "#E3324B").trim(),
        bookingModes: parseJsonField(body.bookingModes, {
            labourOnly: true,
            materialAndLabour: false,
        }),
        displayOrder: Number(body.displayOrder || 0),
        isActive: parseBool(body.isActive, true),
        isFeatured: parseBool(body.isFeatured, false),
    };

    if (image) {
        payload.image = image;
        payload.imageKey = image.url;
    }

    return payload;
}

function emitWorkCatalogUpdated(req, type, data) {
    try {
        const io = req.app.get("io");

        if (!io) {
            console.log("Socket.IO not found on app");
            return;
        }

        io.emit("workCatalog:updated", {
            type,
            data,
            updatedAt: new Date().toISOString(),
        });

        console.log("Emitted workCatalog:updated", type);
    } catch (error) {
        console.log("Catalog realtime emit failed:", error.message);
    }
}

export async function listPublicCategories(req, res) {
    try {
        const categories = await WorkCategory.find({ isActive: true })
            .sort({ displayOrder: 1, createdAt: 1 })
            .lean();

        return res.json({
            success: true,
            data: categories,
        });
    } catch (error) {
        return sendError(res, error, "Unable to fetch categories");
    }
}

export async function getCategoryDetails(req, res) {
    try {
        const { categoryId } = req.params;

        const category = await WorkCategory.findOne({
            _id: categoryId,
            isActive: true,
        }).lean();

        if (!category) {
            return res.status(404).json({
                success: false,
                message: "Category not found",
            });
        }

        const [workTypes, rateCards, materialTemplates, workerTemplates] =
            await Promise.all([
                WorkType.find({ categoryId, isActive: true })
                    .sort({ displayOrder: 1, createdAt: 1 })
                    .lean(),

                RateCard.find({ categoryId, isActive: true }).lean(),

                MaterialChecklistTemplate.find({ categoryId, isActive: true }).lean(),

                WorkerRoleTemplate.find({ categoryId, isActive: true }).lean(),
            ]);

        return res.json({
            success: true,
            data: {
                category,
                workTypes,
                rateCards,
                materialTemplates,
                workerTemplates,
            },
        });
    } catch (error) {
        return sendError(res, error, "Unable to fetch category details");
    }
}

export async function getWorkTypeDetails(req, res) {
    try {
        const { workTypeId } = req.params;

        const workType = await WorkType.findOne({
            _id: workTypeId,
            isActive: true,
        }).lean();

        if (!workType) {
            return res.status(404).json({
                success: false,
                message: "Work type not found",
            });
        }

        const [rateCards, materialTemplate, workerTemplate] = await Promise.all([
            RateCard.find({
                workTypeId,
                isActive: true,
            }).lean(),

            MaterialChecklistTemplate.findOne({
                workTypeId,
                isActive: true,
            }).lean(),

            WorkerRoleTemplate.findOne({
                workTypeId,
                isActive: true,
            }).lean(),
        ]);

        return res.json({
            success: true,
            data: {
                workType,
                rateCards,
                materialTemplate,
                workerTemplate,
            },
        });
    } catch (error) {
        return sendError(res, error, "Unable to fetch work type details");
    }
}

export async function adminCreateCategory(req, res) {
    try {
        const payload = normalizeCategoryPayload(req);

        if (!payload.name || !payload.slug) {
            return res.status(400).json({
                success: false,
                message: "Category name and slug are required",
                debug: req.body,
            });
        }

        const category = await WorkCategory.create(payload);

        emitWorkCatalogUpdated(req, "CATEGORY_CREATED", category);

        return res.status(201).json({
            success: true,
            message: "Category created",
            data: category,
        });
    } catch (error) {
        return sendError(res, error, "Unable to create category");
    }
}

export async function adminUpdateCategory(req, res) {
    try {
        const payload = normalizeCategoryPayload(req);

        const category = await WorkCategory.findByIdAndUpdate(
            req.params.categoryId,
            payload,
            { new: true, runValidators: true }
        );

        if (!category) {
            return res.status(404).json({
                success: false,
                message: "Category not found",
            });
        }

        emitWorkCatalogUpdated(req, "CATEGORY_UPDATED", category);

        return res.json({
            success: true,
            message: "Category updated",
            data: category,
        });
    } catch (error) {
        return sendError(res, error, "Unable to update category");
    }
}

export async function adminCreateWorkType(req, res) {
    try {
        const workType = await WorkType.create(req.body);

        emitWorkCatalogUpdated(req, "WORK_TYPE_CREATED", workType);

        return res.status(201).json({
            success: true,
            message: "Work type created",
            data: workType,
        });
    } catch (error) {
        return sendError(res, error, "Unable to create work type");
    }
}

export async function adminUpdateWorkType(req, res) {
    try {
        const workType = await WorkType.findByIdAndUpdate(
            req.params.workTypeId,
            req.body,
            { new: true, runValidators: true }
        );

        if (!workType) {
            return res.status(404).json({
                success: false,
                message: "Work type not found",
            });
        }

        emitWorkCatalogUpdated(req, "WORK_TYPE_UPDATED", workType);

        return res.json({
            success: true,
            message: "Work type updated",
            data: workType,
        });
    } catch (error) {
        return sendError(res, error, "Unable to update work type");
    }
}

export async function adminCreateRateCard(req, res) {
    try {
        const rateCard = await RateCard.create(req.body);

        emitWorkCatalogUpdated(req, "RATE_CARD_CREATED", rateCard);

        return res.status(201).json({
            success: true,
            message: "Rate card created",
            data: rateCard,
        });
    } catch (error) {
        return sendError(res, error, "Unable to create rate card");
    }
}

export async function adminUpdateRateCard(req, res) {
    try {
        const rateCard = await RateCard.findByIdAndUpdate(
            req.params.rateCardId,
            req.body,
            { new: true, runValidators: true }
        );

        if (!rateCard) {
            return res.status(404).json({
                success: false,
                message: "Rate card not found",
            });
        }

        emitWorkCatalogUpdated(req, "RATE_CARD_UPDATED", rateCard);

        return res.json({
            success: true,
            message: "Rate card updated",
            data: rateCard,
        });
    } catch (error) {
        return sendError(res, error, "Unable to update rate card");
    }
}

export async function adminCreateMaterialTemplate(req, res) {
    try {
        const template = await MaterialChecklistTemplate.create(req.body);

        emitWorkCatalogUpdated(req, "MATERIAL_TEMPLATE_CREATED", template);

        return res.status(201).json({
            success: true,
            message: "Material checklist template created",
            data: template,
        });
    } catch (error) {
        return sendError(res, error, "Unable to create material checklist template");
    }
}

export async function adminUpdateMaterialTemplate(req, res) {
    try {
        const template = await MaterialChecklistTemplate.findByIdAndUpdate(
            req.params.templateId,
            req.body,
            { new: true, runValidators: true }
        );

        if (!template) {
            return res.status(404).json({
                success: false,
                message: "Material checklist template not found",
            });
        }

        emitWorkCatalogUpdated(req, "MATERIAL_TEMPLATE_UPDATED", template);

        return res.json({
            success: true,
            message: "Material checklist template updated",
            data: template,
        });
    } catch (error) {
        return sendError(res, error, "Unable to update material checklist template");
    }
}

export async function adminCreateWorkerRoleTemplate(req, res) {
    try {
        const template = await WorkerRoleTemplate.create(req.body);

        emitWorkCatalogUpdated(req, "WORKER_TEMPLATE_CREATED", template);

        return res.status(201).json({
            success: true,
            message: "Worker role template created",
            data: template,
        });
    } catch (error) {
        return sendError(res, error, "Unable to create worker role template");
    }
}

export async function adminUpdateWorkerRoleTemplate(req, res) {
    try {
        const template = await WorkerRoleTemplate.findByIdAndUpdate(
            req.params.templateId,
            req.body,
            { new: true, runValidators: true }
        );

        if (!template) {
            return res.status(404).json({
                success: false,
                message: "Worker role template not found",
            });
        }

        emitWorkCatalogUpdated(req, "WORKER_TEMPLATE_UPDATED", template);

        return res.json({
            success: true,
            message: "Worker role template updated",
            data: template,
        });
    } catch (error) {
        return sendError(res, error, "Unable to update worker role template");
    }
}