const normalizeKey = (value) => String(value || "").trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "");

const asArray = (value) => Array.isArray(value) ? value : [];
const asNumber = (value, fallback = 0) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const BUILTIN_OPTION_ROLE_EFFECTS = {
  SHUTTERING: [
    { roleKey: "SHUTTERING_CARPENTER", roleName: "Shuttering Carpenter", tradeKey: "RCC_WORK", minimumSkillLevel: "SKILLED", referenceDailyRate: 900, countRule: { type: "PER_AREA", divisor: 500, minimum: 2 } },
    { roleKey: "SHUTTERING_HELPER", roleName: "Shuttering Helper", tradeKey: "RCC_WORK", minimumSkillLevel: "HELPER", referenceDailyRate: 800, countRule: { type: "PER_AREA", divisor: 750, minimum: 1 } },
  ],
  BAR_BENDING: [
    { roleKey: "BAR_BENDER_FITTER", roleName: "Bar Bender / Fitter", tradeKey: "RCC_WORK", minimumSkillLevel: "SKILLED", referenceDailyRate: 950, countRule: { type: "PER_AREA", divisor: 650, minimum: 2 } },
    { roleKey: "BAR_BENDING_HELPER", roleName: "Bar Bending Helper", tradeKey: "RCC_WORK", minimumSkillLevel: "HELPER", referenceDailyRate: 750, countRule: { type: "PER_AREA", divisor: 1000, minimum: 1 } },
  ],
  DESHUTTERING: [
    { roleKey: "DESHUTTERING_WORKER", roleName: "De-shuttering Worker", tradeKey: "RCC_WORK", minimumSkillLevel: "SKILLED", referenceDailyRate: 850, countRule: { type: "PER_AREA", divisor: 700, minimum: 1 } },
    { roleKey: "DESHUTTERING_HELPER", roleName: "De-shuttering Helper", tradeKey: "RCC_WORK", minimumSkillLevel: "HELPER", referenceDailyRate: 700, countRule: { type: "PER_AREA", divisor: 1200, minimum: 1 } },
  ],
  FLOOR_TILING: [
    { roleKey: "TILING_MASON", roleName: "Tiling Mason", tradeKey: "TILING", minimumSkillLevel: "SKILLED", referenceDailyRate: 900, countRule: { type: "PER_AREA", divisor: 450, minimum: 1 } },
    { roleKey: "TILE_HELPER", roleName: "Tile Helper", tradeKey: "TILING", minimumSkillLevel: "HELPER", referenceDailyRate: 700, countRule: { type: "PER_AREA", divisor: 800, minimum: 1 } },
  ],
  WALL_TILING: [
    { roleKey: "WALL_TILE_MASON", roleName: "Wall Tile Mason", tradeKey: "TILING", minimumSkillLevel: "SKILLED", referenceDailyRate: 950, countRule: { type: "PER_AREA", divisor: 350, minimum: 1 } },
    { roleKey: "TILE_HELPER", roleName: "Tile Helper", tradeKey: "TILING", minimumSkillLevel: "HELPER", referenceDailyRate: 700, countRule: { type: "PER_AREA", divisor: 700, minimum: 1 } },
  ],
};

function selectedValueMap(selectedOptions = []) {
  const map = new Map();
  for (const item of asArray(selectedOptions)) {
    const key = normalizeKey(item?.optionCode || item?.groupKey || item?.key);
    if (!key) continue;
    const raw = item?.value;
    const incoming = Array.isArray(raw) ? raw.map(normalizeKey).filter(Boolean) : [normalizeKey(raw)].filter(Boolean);
    const current = map.get(key) || [];
    map.set(key, Array.from(new Set([...current, ...incoming])));
  }
  return map;
}

function calculateCount(rule = {}, context = {}) {
  const type = normalizeKey(rule?.type || "FIXED");
  const minimum = Math.max(0, asNumber(rule?.minimum, 0));
  const maximum = asNumber(rule?.maximum, 0);
  let count = 0;

  if (type === "PER_AREA" || type === "PER_QUANTITY") {
    count = Math.ceil(asNumber(context.quantity, 0) / Math.max(1, asNumber(rule.divisor, 400)));
  } else if (type === "PER_DAY") {
    count = Math.ceil(asNumber(context.durationDays, 1) / Math.max(1, asNumber(rule.divisor, 1)));
  } else if (type === "MULTIPLIER") {
    count = Math.ceil(asNumber(context.baseCount, 1) * Math.max(0, asNumber(rule.multiplier, 1)));
  } else {
    count = Math.round(asNumber(rule.value, 0));
  }

  count = Math.max(minimum, count);
  if (maximum > 0) count = Math.min(maximum, count);
  return Math.max(0, count);
}

function mergeRole(roleMap, role, count, source) {
  const roleKey = normalizeKey(role?.roleKey || role?.roleCode || role?.trade || role?.roleName || role?.tradeKey);
  if (!roleKey || count <= 0) return;
  const current = roleMap.get(roleKey) || {
    roleKey,
    roleName: role?.roleName || role?.name || role?.trade || roleKey.replaceAll("_", " "),
    tradeKey: normalizeKey(role?.tradeKey || role?.trade || roleKey),
    requiredCount: 0,
    minimumSkillLevel: normalizeKey(role?.minimumSkillLevel || role?.skillLevel || "SKILLED"),
    referenceDailyRate: asNumber(role?.referenceDailyRate, 0),
    hajariRate: asNumber(role?.hajariRate || role?.referenceDailyRate, 0),
    targetAmountPerWorker: 0,
    rolePoolAmount: 0,
    derivedFrom: [],
  };
  current.requiredCount += count;
  if (!current.referenceDailyRate && asNumber(role?.referenceDailyRate, 0)) current.referenceDailyRate = asNumber(role.referenceDailyRate, 0);
  current.derivedFrom = Array.from(new Set([...current.derivedFrom, source].filter(Boolean)));
  roleMap.set(roleKey, current);
}

function applyEffects(roleMap, effects, source, context) {
  for (const effect of asArray(effects)) {
    const operation = normalizeKey(effect?.operation || "ADD");
    const count = calculateCount(effect?.countRule || { type: "FIXED", value: effect?.defaultWorkers || 1, minimum: 1 }, context);
    const key = normalizeKey(effect?.roleKey || effect?.roleCode || effect?.trade || effect?.roleName);
    if (operation === "REMOVE") {
      roleMap.delete(key);
      continue;
    }
    if (operation === "SET") roleMap.delete(key);
    mergeRole(roleMap, effect, count, source);
  }
}

export function resolveExecutionJobRequirements({
  category,
  workType,
  selectedOptions = [],
  baseRoles = [],
  quantity = 0,
  durationDays = 1,
}) {
  const roleMap = new Map();
  const questionCodes = new Set(asArray(workType?.readinessQuestionCodes).map(normalizeKey).filter(Boolean));
  const optionMap = selectedValueMap(selectedOptions);
  const context = { quantity, durationDays, baseCount: 1 };

  for (const role of asArray(baseRoles)) {
    const configured = asNumber(role?.defaultWorkers, 0);
    const count = configured > 0
      ? Math.max(1, Math.round(configured))
      : Math.max(1, Math.ceil(asNumber(quantity, 0) / (400 * Math.max(1, asNumber(durationDays, 1)))));
    mergeRole(roleMap, role, count, `WORK_TYPE:${normalizeKey(workType?.slug || workType?.title)}`);
  }

  for (const group of asArray(workType?.optionGroups)) {
    const groupKey = normalizeKey(group?.key);
    const selectedValues = optionMap.get(groupKey) || [];
    for (const option of asArray(group?.options)) {
      const optionValue = normalizeKey(option?.value);
      if (!selectedValues.includes(optionValue)) continue;
      const source = `OPTION:${groupKey}:${optionValue}`;
      for (const code of asArray(option?.readinessQuestionCodes)) questionCodes.add(normalizeKey(code));

      const configuredEffects = asArray(option?.workerRoleEffects);
      if (configuredEffects.length) {
        applyEffects(roleMap, configuredEffects, source, context);
      } else if (BUILTIN_OPTION_ROLE_EFFECTS[optionValue]) {
        applyEffects(roleMap, BUILTIN_OPTION_ROLE_EFFECTS[optionValue], `${source}:BUILTIN`, context);
      }
    }
  }

  const roles = Array.from(roleMap.values()).map((role) => {
    const rate = asNumber(role.referenceDailyRate, 0);
    const requiredCount = Math.max(1, Math.round(role.requiredCount));
    return {
      ...role,
      requiredCount,
      targetAmountPerWorker: rate * Math.max(1, asNumber(durationDays, 1)),
      rolePoolAmount: rate * Math.max(1, asNumber(durationDays, 1)) * requiredCount,
    };
  });

  return {
    roles,
    readinessQuestionCodes: Array.from(questionCodes).filter(Boolean),
    selectedOptions: asArray(selectedOptions),
    assumptions: [],
    warnings: roles.length ? [] : ["NO_WORKER_ROLES_RESOLVED"],
    resolverVersion: 2,
    categoryCode: normalizeKey(category?.slug || category?.name),
    workTypeCode: normalizeKey(workType?.slug || workType?.title),
  };
}

export function getBuiltInRoleOptions() {
  const map = new Map();
  for (const effects of Object.values(BUILTIN_OPTION_ROLE_EFFECTS)) {
    for (const role of effects) {
      const roleKey = normalizeKey(role.roleKey || role.roleName);
      if (!roleKey || map.has(roleKey)) continue;
      map.set(roleKey, {
        roleKey,
        roleName: role.roleName,
        tradeKey: normalizeKey(role.tradeKey || roleKey),
        minimumSkillLevel: normalizeKey(role.minimumSkillLevel || "SKILLED"),
        referenceDailyRate: asNumber(role.referenceDailyRate, 0),
      });
    }
  }
  return Array.from(map.values());
}
