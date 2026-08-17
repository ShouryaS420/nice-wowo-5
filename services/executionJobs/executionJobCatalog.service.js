import mongoose from "mongoose";
import WorkCategory from "../../models/workCatalog/WorkCategory.js";
import WorkType from "../../models/workCatalog/WorkType.js";
import WorkerRoleTemplate from "../../models/workCatalog/WorkerRoleTemplate.js";
import { resolveExecutionJobRequirements, getBuiltInRoleOptions } from "../executionEngine/executionJobRequirementResolver.service.js";

const ROLE_FALLBACKS = {
  tiling: [
    { roleKey: "TILING_MASON", roleName: "Tiling Mason", tradeKey: "TILING", minimumSkillLevel: "SKILLED", referenceDailyRate: 900 },
    { roleKey: "TILE_HELPER", roleName: "Tile Helper", tradeKey: "TILING", minimumSkillLevel: "HELPER", referenceDailyRate: 700 },
  ],
  "rcc-work": [
    { roleKey: "RCC_SKILLED_WORKER", roleName: "RCC Skilled Worker", tradeKey: "RCC", minimumSkillLevel: "SKILLED", referenceDailyRate: 1000 },
    { roleKey: "RCC_HELPER", roleName: "RCC Helper", tradeKey: "RCC", minimumSkillLevel: "HELPER", referenceDailyRate: 700 },
  ],
  waterproofing: [
    { roleKey: "WATERPROOFING_TECHNICIAN", roleName: "Waterproofing Technician", tradeKey: "WATERPROOFING", minimumSkillLevel: "SKILLED", referenceDailyRate: 900 },
    { roleKey: "WATERPROOFING_HELPER", roleName: "Waterproofing Helper", tradeKey: "WATERPROOFING", minimumSkillLevel: "HELPER", referenceDailyRate: 700 },
  ],
  "false-ceiling": [
    { roleKey: "FALSE_CEILING_INSTALLER", roleName: "False Ceiling Installer", tradeKey: "FALSE_CEILING", minimumSkillLevel: "SKILLED", referenceDailyRate: 950 },
    { roleKey: "FALSE_CEILING_HELPER", roleName: "False Ceiling Helper", tradeKey: "FALSE_CEILING", minimumSkillLevel: "HELPER", referenceDailyRate: 700 },
  ],
  masonry: [
    { roleKey: "MASON", roleName: "Mason", tradeKey: "MASONRY", minimumSkillLevel: "SKILLED", referenceDailyRate: 900 },
    { roleKey: "MASON_HELPER", roleName: "Mason Helper", tradeKey: "MASONRY", minimumSkillLevel: "HELPER", referenceDailyRate: 700 },
  ],
  electrical: [
    { roleKey: "ELECTRICIAN", roleName: "Electrician", tradeKey: "ELECTRICAL", minimumSkillLevel: "SKILLED", referenceDailyRate: 1000 },
    { roleKey: "ELECTRICAL_HELPER", roleName: "Electrical Helper", tradeKey: "ELECTRICAL", minimumSkillLevel: "HELPER", referenceDailyRate: 700 },
  ],
  plumbing: [
    { roleKey: "PLUMBER", roleName: "Plumber", tradeKey: "PLUMBING", minimumSkillLevel: "SKILLED", referenceDailyRate: 1000 },
    { roleKey: "PLUMBING_HELPER", roleName: "Plumbing Helper", tradeKey: "PLUMBING", minimumSkillLevel: "HELPER", referenceDailyRate: 700 },
  ],
  painting: [
    { roleKey: "PAINTER", roleName: "Painter", tradeKey: "PAINTING", minimumSkillLevel: "SKILLED", referenceDailyRate: 850 },
    { roleKey: "PAINT_HELPER", roleName: "Paint Helper", tradeKey: "PAINTING", minimumSkillLevel: "HELPER", referenceDailyRate: 650 },
  ],
  "helper-work": [
    { roleKey: "GENERAL_HELPER", roleName: "General Site Helper", tradeKey: "HELPER", minimumSkillLevel: "HELPER", referenceDailyRate: 700 },
  ],
};

const normalizeKey = (value) => String(value || "").trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "");


function normalizeTemplateRole(role, category) {
  const roleKey = normalizeKey(role?.roleKey || role?.roleCode || role?.trade || role?.roleName);
  return {
    ...role,
    roleKey,
    roleName: role?.roleName || role?.name || role?.trade || roleKey.replaceAll("_", " "),
    tradeKey: normalizeKey(role?.tradeKey || category?.slug || role?.trade || roleKey),
    minimumSkillLevel: normalizeKey(role?.minimumSkillLevel || role?.skillLevel || "SKILLED"),
    defaultWorkers: Number(role?.defaultWorkers || 0),
    referenceDailyRate: Number(role?.referenceDailyRate || 0),
  };
}

function uniqueRoleOptions(...groups) {
  const map = new Map();
  for (const role of groups.flat()) {
    const normalized = normalizeTemplateRole(role || {}, {});
    if (!normalized.roleKey) continue;
    const current = map.get(normalized.roleKey) || {};
    map.set(normalized.roleKey, { ...current, ...normalized });
  }
  return Array.from(map.values()).sort((a, b) => a.roleName.localeCompare(b.roleName));
}

function makeError(code, statusCode = 400, details) {
  const error = new Error(code);
  error.code = code;
  error.statusCode = statusCode;
  if (details) error.details = details;
  return error;
}

function calculateCount({ role, quantity, durationDays }) {
  const configured = Number(role.defaultWorkers || 0);
  if (configured > 0) return Math.max(1, Math.round(configured));
  const planned = Number(quantity || 0);
  const days = Math.max(1, Number(durationDays || 1));
  return Math.max(1, Math.ceil(planned / (400 * days)));
}

export async function resolveExecutionJobCatalog(payload, { generateTeam = true } = {}) {
  if (!mongoose.isValidObjectId(payload?.categoryId)) throw makeError("CATEGORY_ID_REQUIRED");
  if (!mongoose.isValidObjectId(payload?.workTypeId)) throw makeError("WORK_TYPE_ID_REQUIRED");

  const [category, workType] = await Promise.all([
    WorkCategory.findOne({ _id: payload.categoryId, isActive: true }).lean(),
    WorkType.findOne({ _id: payload.workTypeId, isActive: true }).lean(),
  ]);
  if (!category) throw makeError("WORK_CATEGORY_NOT_FOUND", 404);
  if (!workType) throw makeError("WORK_TYPE_NOT_FOUND", 404);
  if (String(workType.categoryId) !== String(category._id)) throw makeError("WORK_TYPE_CATEGORY_MISMATCH");

  const selectedOptions = Array.isArray(payload?.catalogSelection?.options)
    ? payload.catalogSelection.options
    : Array.isArray(payload?.selectedOptions) ? payload.selectedOptions : [];

  const result = {
    ...payload,
    categoryId: category._id,
    workTypeId: workType._id,
    category: { key: normalizeKey(category.slug), name: category.name },
    workType: { key: normalizeKey(workType.slug), name: workType.title },
    categorySnapshot: { id: category._id, slug: category.slug, name: category.name, iconKey: category.iconKey || "", image: category.image || null, version: Number(category.__v || 0) },
    workTypeSnapshot: { id: workType._id, categoryId: category._id, slug: workType.slug, title: workType.title, unit: workType.unit, measurementFields: workType.measurementFields || [], optionGroups: workType.optionGroups || [], readinessQuestionCodes: workType.readinessQuestionCodes || [], version: Number(workType.__v || 0) },
  };

  if (!result.quantity?.unit && workType.unit) result.quantity = { ...(result.quantity || {}), unit: normalizeKey(workType.unit) };

  const template = await WorkerRoleTemplate.findOne({ categoryId: category._id, $or: [{ workTypeId: workType._id }, { workTypeId: null }], isActive: true })
    .sort({ workTypeId: -1, updatedAt: -1 }).lean();
  const templateRoles = (template?.roles || [])
    .filter((item) => item.isActive !== false)
    .map((item) => normalizeTemplateRole(item, category));
  const fallbackRoles = (ROLE_FALLBACKS[category.slug] || []).map((item) => normalizeTemplateRole(item, category));
  // Prefer option-specific roles when options are selected. Generic category fallback
  // roles are used only when no template/option-specific role can be resolved.
  const sourceRoles = templateRoles.length ? templateRoles : (selectedOptions.length ? [] : fallbackRoles);

  let resolved = resolveExecutionJobRequirements({
    category,
    workType,
    selectedOptions,
    baseRoles: sourceRoles,
    quantity: Number(result.quantity?.planned || 0),
    durationDays: Number(result.target?.targetDurationDays || 1),
  });

  if (!resolved.roles.length && fallbackRoles.length) {
    resolved = resolveExecutionJobRequirements({
      category,
      workType,
      selectedOptions,
      baseRoles: fallbackRoles,
      quantity: Number(result.quantity?.planned || 0),
      durationDays: Number(result.target?.targetDurationDays || 1),
    });
  }

  result.catalogSelection = {
    categoryId: category._id,
    categoryCode: normalizeKey(category.slug),
    categoryName: category.name,
    workTypeId: workType._id,
    workTypeCode: normalizeKey(workType.slug),
    workTypeName: workType.title,
    options: selectedOptions,
    readinessQuestionCodes: resolved.readinessQuestionCodes,
    resolverVersion: resolved.resolverVersion,
    catalogVersion: Math.max(Number(category.__v || 0), Number(workType.__v || 0)) + 1,
  };
  result.readinessQuestionCodes = resolved.readinessQuestionCodes;
  const optionEffectRoles = (workType.optionGroups || []).flatMap((group) =>
    (group.options || []).flatMap((option) => option.workerRoleEffects || [])
  );
  result.availableRoles = uniqueRoleOptions(
    resolved.roles,
    templateRoles,
    fallbackRoles,
    optionEffectRoles,
    getBuiltInRoleOptions()
  );

  if (!generateTeam || (Array.isArray(payload.teamRequirements) && payload.teamRequirements.length > 0 && payload.teamSource === "ADMIN_OVERRIDE")) return result;
  if (!resolved.roles.length) throw makeError("WORK_TYPE_STAFFING_NOT_CONFIGURED", 409);
  result.teamRequirements = resolved.roles;
  result.teamSource = template ? "WORKER_ROLE_TEMPLATE" : "CATEGORY_FALLBACK";
  result.staffingBlueprintVersion = Number(template?.__v || 1);
  return result;
}

export async function getExecutionJobCatalogRecommendation({ categoryId, workTypeId, quantity, targetDurationDays, selectedOptions = [] }) {
  return resolveExecutionJobCatalog({ categoryId, workTypeId, catalogSelection: { options: selectedOptions }, quantity: { planned: Number(quantity || 0) }, target: { targetDurationDays: Number(targetDurationDays || 1) } });
}
