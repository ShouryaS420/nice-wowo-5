import JobTemplate from "../../models/jobTemplates/JobTemplate.js";
import JobTemplateMaster from "../../models/jobTemplates/JobTemplateMaster.js";

const cleanKey = (v) => String(v || "").trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "");
const actorId = (actor) => actor?.id || null;

export async function listMasters({ type, parentKey, status = "ACTIVE" }) {
  const filter = {};
  if (type) filter.type = cleanKey(type);
  if (parentKey) filter.parentKey = cleanKey(parentKey);
  if (status) filter.status = status;
  return JobTemplateMaster.find(filter).sort({ sortOrder: 1, name: 1 }).lean();
}
export async function upsertMaster({ payload, actor }) {
  const type = cleanKey(payload.type); const key = cleanKey(payload.key || payload.name);
  if (!type || !key || !payload.name) throw Object.assign(new Error("Invalid master"), { code: "MASTER_FIELDS_REQUIRED" });
  return JobTemplateMaster.findOneAndUpdate({ type, key }, { $set: { name: String(payload.name).trim(), description: String(payload.description || "").trim(), parentKey: cleanKey(payload.parentKey), metadata: payload.metadata || {}, status: payload.status || "ACTIVE", sortOrder: Number(payload.sortOrder || 0), updatedBy: actorId(actor) }, $setOnInsert: { type, key, createdBy: actorId(actor) } }, { upsert: true, new: true, runValidators: true }).lean();
}
export async function listTemplates({ search = "", status = "ACTIVE" }) {
  const filter = {};
  if (status) filter.status = status;
  if (search) filter.$or = [{ name: new RegExp(search, "i") }, { templateCode: new RegExp(search, "i") }];
  return JobTemplate.find(filter).sort({ updatedAt: -1 }).lean();
}
export async function createTemplate({ payload, actor }) {
  const code = cleanKey(payload.templateCode || payload.name);
  const version = normalizeVersion(payload.version || payload, 1, actor);
  return JobTemplate.create({ templateCode: code, name: payload.name, description: payload.description || "", versions: [version], createdBy: actorId(actor), updatedBy: actorId(actor) });
}
export async function getTemplate(id) { return JobTemplate.findById(id).lean(); }
export async function addVersion({ templateId, payload, actor }) {
  const template = await JobTemplate.findById(templateId);
  if (!template) return null;
  const next = Math.max(0, ...template.versions.map(v => Number(v.version || 0))) + 1;
  template.versions.push(normalizeVersion(payload, next, actor)); template.updatedBy = actorId(actor); await template.save(); return template.toObject();
}
export async function publishVersion({ templateId, version, actor }) {
  const template = await JobTemplate.findById(templateId); if (!template) return null;
  const target = template.versions.find(v => Number(v.version) === Number(version)); if (!target) throw Object.assign(new Error("Version not found"), { code: "TEMPLATE_VERSION_NOT_FOUND" });
  for (const v of template.versions) if (v.status === "PUBLISHED") v.status = "ARCHIVED";
  target.status = "PUBLISHED"; target.publishedAt = new Date(); target.publishedBy = actorId(actor); template.currentPublishedVersion = target.version; template.status = "ACTIVE"; template.updatedBy = actorId(actor); await template.save(); return template.toObject();
}
export function buildTemplateSnapshot(template, requestedVersion) {
  const version = template.versions.find(v => Number(v.version) === Number(requestedVersion || template.currentPublishedVersion) && v.status === "PUBLISHED");
  if (!version) throw Object.assign(new Error("Published version required"), { code: "PUBLISHED_TEMPLATE_VERSION_REQUIRED" });
  return { templateId: template._id, templateCode: template.templateCode, templateName: template.name, version: version.version, snapshotAt: new Date(), definition: version.toObject ? version.toObject() : version };
}
function normalizeVersion(payload, version, actor) {
  const fields = Array.isArray(payload.fields) ? payload.fields : [];
  const keys = fields.map(x => String(x.key || "").trim()).filter(Boolean);
  if (new Set(keys).size !== keys.length) throw Object.assign(new Error("Duplicate field keys"), { code: "DUPLICATE_TEMPLATE_FIELD_KEY" });
  return { version, status: "DRAFT", category: payload.category || {}, workType: payload.workType || {}, supportedUnits: payload.supportedUnits || [], defaultUnit: payload.defaultUnit || "", fields, teamRequirements: payload.teamRequirements || [], qualityChecklist: payload.qualityChecklist || [], safetyChecklist: payload.safetyChecklist || [], materialRequirements: payload.materialRequirements || [], toolRequirements: payload.toolRequirements || [], proofRequirements: payload.proofRequirements || [], paymentDefaults: payload.paymentDefaults || {}, productivityRules: payload.productivityRules || {}, approvalRules: payload.approvalRules || {}, createdBy: actorId(actor), createdAt: new Date() };
}
