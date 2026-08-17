import mongoose from "mongoose";
import VendorUsers from "../../models/VendorUsers.js";
import WorkCategory from "../../models/workCatalog/WorkCategory.js";
import WorkType from "../../models/workCatalog/WorkType.js";

const NORMALIZED_ROLE_BY_CATEGORY = Object.freeze({
  "rcc-work": { skilled: "RCC_WORKER", helper: "RCC_HELPER" },
  tiling: { skilled: "TILING_MASON", helper: "TILE_HELPER" },
  waterproofing: { skilled: "WATERPROOFING_TECHNICIAN", helper: "WATERPROOFING_HELPER" },
  "false-ceiling": { skilled: "FALSE_CEILING_INSTALLER", helper: "FALSE_CEILING_HELPER" },
  masonry: { skilled: "MASON", helper: "MASON_HELPER" },
  electrical: { skilled: "ELECTRICIAN", helper: "ELECTRICAL_HELPER" },
  plumbing: { skilled: "PLUMBER", helper: "PLUMBING_HELPER" },
  painting: { skilled: "PAINTER", helper: "PAINT_HELPER" },
  "helper-work": { skilled: "GENERAL_HELPER", helper: "GENERAL_HELPER" },
});

const CATEGORY_ALIASES = Object.freeze({
  RCC: "rcc-work", RCC_WORK: "rcc-work", SHUTTERING: "rcc-work", BAR_BENDING: "rcc-work",
  TILING: "tiling", TILE: "tiling", TILES: "tiling",
  WATERPROOFING: "waterproofing",
  FALSE_CEILING: "false-ceiling", INTERIOR: "false-ceiling", GYPSUM: "false-ceiling", POP: "false-ceiling",
  MASONRY: "masonry", MASON: "masonry", BRICKWORK: "masonry", BLOCKWORK: "masonry",
  ELECTRICAL: "electrical", ELECTRICIAN: "electrical",
  PLUMBING: "plumbing", PLUMBER: "plumbing",
  PAINTING: "painting", PAINTER: "painting",
  HELPER: "helper-work", GENERAL: "helper-work", GENERAL_HELPER: "helper-work",
});

const upperToken = (value) => String(value || "").trim().toUpperCase().replace(/[\s-]+/g, "_");

const inferSkillLevel = (worker) => {
  const category = String(worker.skillCategory || "").toUpperCase();
  const band = String(worker.externalExperience?.skillBand || "").toUpperCase();
  if (["MASTER", "EXPERT"].includes(band) || category === "EXPERT") return "EXPERT";
  if (["SENIOR", "SKILLED"].includes(band) || category === "SKILLED") return "SKILLED";
  if (band === "SEMI_SKILLED" || category === "SEMISKILLED") return "SEMI_SKILLED";
  return "HELPER";
};

const extractLegacyTokens = (worker) => {
  const tokens = new Set();
  [worker.department, worker.role, worker.skillCategory, worker.externalExperience?.claimedTrade,
   worker.externalExperience?.previousRole].forEach((v) => v && tokens.add(upperToken(v)));
  (worker.skills || []).forEach((v) => tokens.add(upperToken(v)));
  (worker.externalExperience?.claimedSkills || []).forEach((v) => tokens.add(upperToken(v)));
  (worker.externalExperience?.previousWorkTypes || []).forEach((v) => tokens.add(upperToken(v)));
  for (const domain of ["construction", "interior"]) {
    const map = worker.skillsV2?.[domain];
    if (!map) continue;
    const entries = map instanceof Map ? [...map.entries()] : Object.entries(map || {});
    entries.forEach(([main, subs]) => {
      tokens.add(upperToken(main));
      (subs || []).forEach((sub) => tokens.add(upperToken(sub)));
    });
  }
  return [...tokens].filter(Boolean);
};

const categoryCandidatesFromTokens = (tokens) => {
  const candidates = new Set();
  for (const token of tokens) {
    const direct = CATEGORY_ALIASES[token];
    if (direct) candidates.add(direct);
    for (const [alias, slug] of Object.entries(CATEGORY_ALIASES)) {
      if (token.includes(alias) || alias.includes(token)) candidates.add(slug);
    }
  }
  return [...candidates];
};

const matchingWorkTypes = (workTypes, tokens) => workTypes.filter((wt) => {
  const slugToken = upperToken(wt.slug);
  const titleToken = upperToken(wt.title);
  return tokens.some((token) => token === slugToken || token === titleToken || token.includes(slugToken) || slugToken.includes(token));
});

export async function buildCapabilitiesFromLegacy(worker) {
  const tokens = extractLegacyTokens(worker);
  const categorySlugs = categoryCandidatesFromTokens(tokens);
  if (!categorySlugs.length) {
    return { capabilities: [], status: "CAPABILITY_REVIEW_REQUIRED", note: "No reliable category could be inferred from legacy worker fields." };
  }

  const categories = await WorkCategory.find({ slug: { $in: categorySlugs }, isActive: true }).lean();
  const workTypes = await WorkType.find({ categoryId: { $in: categories.map((c) => c._id) }, isActive: true }).lean();
  const inferredLevel = inferSkillLevel(worker);
  const helperLike = inferredLevel === "HELPER" || tokens.some((t) => t.includes("HELPER"));

  const capabilities = categories.map((category) => {
    const categoryWorkTypes = workTypes.filter((wt) => String(wt.categoryId) === String(category._id));
    const exactWorkTypes = matchingWorkTypes(categoryWorkTypes, tokens);
    const roles = NORMALIZED_ROLE_BY_CATEGORY[category.slug] || { skilled: `${upperToken(category.slug)}_WORKER`, helper: `${upperToken(category.slug)}_HELPER` };
    const selectedWorkTypes = exactWorkTypes.length ? exactWorkTypes : categoryWorkTypes;
    const needsReview = !exactWorkTypes.length || categories.length > 1;
    return {
      categoryId: category._id,
      categorySlug: category.slug,
      categoryName: category.name,
      workTypeIds: selectedWorkTypes.map((wt) => wt._id),
      workTypeSlugs: selectedWorkTypes.map((wt) => wt.slug),
      workTypeNames: selectedWorkTypes.map((wt) => wt.title),
      roleKey: helperLike ? roles.helper : roles.skilled,
      roleName: (helperLike ? roles.helper : roles.skilled).replaceAll("_", " "),
      workerType: helperLike ? "HELPER" : "SKILLED",
      skillLevel: inferredLevel,
      experienceYears: Number(worker.externalExperience?.claimedExperienceYears || 0),
      verified: false,
      active: true,
      source: "MIGRATION",
      reviewStatus: needsReview ? "CAPABILITY_REVIEW_REQUIRED" : "PENDING_REVIEW",
      confidence: needsReview ? "MEDIUM" : "HIGH",
      evidence: tokens.slice(0, 30),
      note: needsReview ? "Review inferred WorkTypes before enabling exact automatic matching." : "Inferred from legacy worker profile.",
    };
  });

  const reviewRequired = capabilities.some((c) => c.reviewStatus === "CAPABILITY_REVIEW_REQUIRED");
  return {
    capabilities,
    status: reviewRequired ? "CAPABILITY_REVIEW_REQUIRED" : "MIGRATED",
    note: reviewRequired ? "One or more inferred capabilities require admin review." : "Legacy worker skills migrated successfully.",
  };
}

export async function migrateWorkerCapabilities(workerId, { force = false } = {}) {
  const worker = await VendorUsers.findById(workerId);
  if (!worker) throw Object.assign(new Error("WORKER_NOT_FOUND"), { code: "WORKER_NOT_FOUND", statusCode: 404 });
  if (!force && worker.capabilityMigration?.version >= 1 && worker.workCapabilities?.length) return worker;

  const result = await buildCapabilitiesFromLegacy(worker.toObject());
  worker.workCapabilities = result.capabilities;
  worker.capabilityMigration = { version: 1, status: result.status, migratedAt: new Date(), note: result.note };
  await worker.save();
  return worker;
}

export async function migrateAllWorkerCapabilities({ force = false, limit = 0 } = {}) {
  const query = force ? {} : { $or: [{ "capabilityMigration.version": { $lt: 1 } }, { "capabilityMigration.version": { $exists: false } }] };
  const cursor = VendorUsers.find(query).sort({ _id: 1 }).cursor();
  const summary = { checked: 0, migrated: 0, reviewRequired: 0, failed: 0, errors: [] };
  for await (const worker of cursor) {
    if (limit > 0 && summary.checked >= limit) break;
    summary.checked += 1;
    try {
      const updated = await migrateWorkerCapabilities(worker._id, { force });
      if (updated.capabilityMigration?.status === "CAPABILITY_REVIEW_REQUIRED") summary.reviewRequired += 1;
      else summary.migrated += 1;
    } catch (error) {
      summary.failed += 1;
      summary.errors.push({ workerId: String(worker._id), message: error.message });
    }
  }
  return summary;
}

export function normalizeCapabilityPayload(input = {}) {
  if (!mongoose.isValidObjectId(input.categoryId)) throw Object.assign(new Error("VALID_CATEGORY_ID_REQUIRED"), { statusCode: 400, code: "VALID_CATEGORY_ID_REQUIRED" });
  const workTypeIds = [...new Set((input.workTypeIds || []).map(String).filter(mongoose.isValidObjectId))];
  const roleKey = upperToken(input.roleKey);
  if (!roleKey) throw Object.assign(new Error("ROLE_KEY_REQUIRED"), { statusCode: 400, code: "ROLE_KEY_REQUIRED" });
  return {
    categoryId: input.categoryId,
    workTypeIds,
    roleKey,
    roleName: String(input.roleName || roleKey.replaceAll("_", " ")).trim(),
    workerType: ["SKILLED", "HELPER", "SUPPORT"].includes(input.workerType) ? input.workerType : "SKILLED",
    skillLevel: ["HELPER", "SEMI_SKILLED", "SKILLED", "EXPERT", "MASTER"].includes(input.skillLevel) ? input.skillLevel : "HELPER",
    experienceYears: Math.max(0, Math.min(60, Number(input.experienceYears || 0))),
    verified: Boolean(input.verified),
    active: input.active !== false,
    source: "ADMIN",
    reviewStatus: input.verified ? "VERIFIED" : "PENDING_REVIEW",
    confidence: input.verified ? "HIGH" : "MEDIUM",
    note: String(input.note || "").trim(),
  };
}

export async function hydrateCapabilityReferences(capability) {
  const category = await WorkCategory.findById(capability.categoryId).lean();
  if (!category || !category.isActive) throw Object.assign(new Error("WORK_CATEGORY_NOT_FOUND"), { statusCode: 404, code: "WORK_CATEGORY_NOT_FOUND" });
  const workTypes = capability.workTypeIds.length
    ? await WorkType.find({ _id: { $in: capability.workTypeIds }, categoryId: category._id, isActive: true }).lean()
    : await WorkType.find({ categoryId: category._id, isActive: true }).lean();
  if (capability.workTypeIds.length && workTypes.length != capability.workTypeIds.length) {
    throw Object.assign(new Error("WORK_TYPE_CATEGORY_MISMATCH"), { statusCode: 400, code: "WORK_TYPE_CATEGORY_MISMATCH" });
  }
  return {
    ...capability,
    categorySlug: category.slug,
    categoryName: category.name,
    workTypeIds: workTypes.map((wt) => wt._id),
    workTypeSlugs: workTypes.map((wt) => wt.slug),
    workTypeNames: workTypes.map((wt) => wt.title),
    verifiedAt: capability.verified ? new Date() : null,
  };
}
