import mongoose from "mongoose";
import { validateExecutionJobPayment } from "../../services/executionJobs/executionJobPayment.service.js";

const PAYMENT_TYPES = new Set(["TARGET_BASED", "HAJARI_BASED"]);
const ASSIGNMENT_MODES = new Set(["MANUAL", "AUTOMATIC"]);

const asText = (value) => String(value ?? "").trim();
const asNumber = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

export function validateExecutionJobPayload(payload, { partial = false } = {}) {
  const errors = [];
  const body = payload && typeof payload === "object" ? payload : {};

  const requireField = (condition, field, code) => {
    if (!condition) errors.push({ field, code });
  };

  if (!partial || Object.hasOwn(body, "title")) {
    requireField(asText(body.title).length >= 3, "title", "TITLE_REQUIRED");
  }

  if (!partial || Object.hasOwn(body, "categoryId")) {
    requireField(mongoose.isValidObjectId(body.categoryId), "categoryId", "CATEGORY_ID_REQUIRED");
  }

  if (!partial || Object.hasOwn(body, "workTypeId")) {
    requireField(mongoose.isValidObjectId(body.workTypeId), "workTypeId", "WORK_TYPE_ID_REQUIRED");
  }

  if (!partial || Object.hasOwn(body, "category")) {
    requireField(asText(body.category?.name).length > 0, "category.name", "CATEGORY_REQUIRED");
  }

  if (!partial || Object.hasOwn(body, "workType")) {
    requireField(asText(body.workType?.name).length > 0, "workType.name", "WORK_TYPE_REQUIRED");
  }

  if (body.siteId && !mongoose.isValidObjectId(body.siteId)) {
    errors.push({ field: "siteId", code: "INVALID_SITE_ID" });
  }

  if (!partial || Object.hasOwn(body, "quantity")) {
    const planned = asNumber(body.quantity?.planned);
    requireField(planned !== null && planned > 0, "quantity.planned", "PLANNED_QUANTITY_MUST_BE_POSITIVE");
    requireField(asText(body.quantity?.unit).length > 0, "quantity.unit", "QUANTITY_UNIT_REQUIRED");
  }

  if (!partial || Object.hasOwn(body, "target")) {
    const duration = asNumber(body.target?.targetDurationDays);
    requireField(duration !== null && duration >= 1, "target.targetDurationDays", "TARGET_DURATION_INVALID");
    if (body.target?.startAt && body.target?.deadlineAt) {
      requireField(
        new Date(body.target.deadlineAt).getTime() >= new Date(body.target.startAt).getTime(),
        "target.deadlineAt",
        "DEADLINE_BEFORE_START"
      );
    }
  }

  if (!partial || Object.hasOwn(body, "assignmentMode")) {
    requireField(ASSIGNMENT_MODES.has(body.assignmentMode), "assignmentMode", "ASSIGNMENT_MODE_INVALID");
  }

  if (!partial || Object.hasOwn(body, "paymentConfig")) {
    requireField(
      PAYMENT_TYPES.has(body.paymentConfig?.paymentType),
      "paymentConfig.paymentType",
      "PAYMENT_TYPE_INVALID"
    );
  }

  if (!partial || Object.hasOwn(body, "teamRequirements")) {
    requireField(Array.isArray(body.teamRequirements) && body.teamRequirements.length > 0, "teamRequirements", "TEAM_REQUIREMENT_REQUIRED");
    for (const [index, item] of (body.teamRequirements || []).entries()) {
      requireField(asText(item.roleKey).length > 0, `teamRequirements.${index}.roleKey`, "ROLE_KEY_REQUIRED");
      requireField(asText(item.roleName).length > 0, `teamRequirements.${index}.roleName`, "ROLE_NAME_REQUIRED");
      const count = asNumber(item.requiredCount);
      requireField(count !== null && Number.isInteger(count) && count > 0, `teamRequirements.${index}.requiredCount`, "ROLE_COUNT_INVALID");
    }
  }


  const paymentFieldsTouched = !partial || ["paymentConfig", "teamRequirements", "target"].some((key) => Object.hasOwn(body, key));
  if (paymentFieldsTouched) {
    const paymentValidation = validateExecutionJobPayment(body, { publishing: false });
    for (const error of paymentValidation.errors) {
      if (!errors.some((item) => item.field === error.field && item.code === error.code)) errors.push(error);
    }
  }

  if (!partial || Object.hasOwn(body, "attendanceConfig")) {
    const checkInRequired = body.attendanceConfig?.checkInRequired !== false;
    const geofenceRequired = body.attendanceConfig?.geofenceRequired === true;
    if (!checkInRequired && geofenceRequired) {
      errors.push({ field: "attendanceConfig.geofenceRequired", code: "GEOFENCE_REQUIRES_CHECKIN" });
    }
  }

  const lat = asNumber(body.geoLocation?.latitude);
  const lng = asNumber(body.geoLocation?.longitude);
  if ((lat === null) !== (lng === null)) {
    errors.push({ field: "geoLocation", code: "LATITUDE_LONGITUDE_REQUIRED_TOGETHER" });
  }
  if (lat !== null && (lat < -90 || lat > 90)) errors.push({ field: "geoLocation.latitude", code: "LATITUDE_INVALID" });
  if (lng !== null && (lng < -180 || lng > 180)) errors.push({ field: "geoLocation.longitude", code: "LONGITUDE_INVALID" });

  return { valid: errors.length === 0, errors };
}

export function sanitizeExecutionJobPayload(payload, { partial = false } = {}) {
  const allowed = [
    "title", "description", "sourceType", "catalogSelection", "readinessQuestionCodes", "optionalWorkOrderId", "categoryId", "workTypeId", "category", "workType", "categorySnapshot", "workTypeSnapshot", "staffingBlueprintVersion", "teamSource", "siteId",
    "siteSnapshot", "workLocation", "geoLocation", "quantity", "target", "teamRequirements",
    "assignmentMode", "attendanceConfig", "paymentConfig", "instructions", "safetyInstructions",
    "qualityInstructions", "attachments", "priority", "statusReason",
  ];
  const output = {};
  for (const key of allowed) {
    if (Object.hasOwn(payload || {}, key)) output[key] = payload[key];
  }
  if (!partial) {
    output.instructions = Array.isArray(output.instructions) ? output.instructions : [];
    output.safetyInstructions = Array.isArray(output.safetyInstructions) ? output.safetyInstructions : [];
    output.qualityInstructions = Array.isArray(output.qualityInstructions) ? output.qualityInstructions : [];
    output.attachments = Array.isArray(output.attachments) ? output.attachments : [];
  }

  // Optional ObjectId inputs commonly arrive from dashboard selects as an
  // empty string. Persist them as null instead of letting Mongoose cast "".
  for (const key of ["siteId", "optionalWorkOrderId", "templateId"]) {
    if (Object.hasOwn(output, key) && !asText(output[key])) output[key] = null;
  }

  // Canonicalize bonus toggles. The explicit top-level switch controls the
  // nested rule so old form state cannot accidentally re-enable a bonus.
  if (output.paymentConfig && typeof output.paymentConfig === "object") {
    const config = { ...output.paymentConfig };
    const bonusPairs = [
      ["earlyCompletionBonusEnabled", "earlyCompletionBonus"],
      ["qualityBonusEnabled", "qualityBonus"],
      ["safetyBonusEnabled", "safetyBonus"],
    ];
    for (const [toggleKey, ruleKey] of bonusPairs) {
      if (typeof config[toggleKey] === "boolean") {
        config[ruleKey] = { ...(config[ruleKey] || {}), enabled: config[toggleKey] };
      }
    }
    output.paymentConfig = config;
  }
  return output;
}
