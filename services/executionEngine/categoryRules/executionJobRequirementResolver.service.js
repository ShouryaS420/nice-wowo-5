const normalizeKey = (value) => String(value || "").trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "");

const asArray = (value) => Array.isArray(value) ? value : [];
const asNumber = (value, fallback = 0) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

function selectedValueMap(selectedOptions = []) {
  const map = new Map();

  for (const item of asArray(selectedOptions)) {
    const key = normalizeKey(item?.optionCode || item?.groupKey || item?.key);
    if (!key) continue;

    const incoming = asArray(item?.value).length
      ? item.value.map(normalizeKey).filter(Boolean)
      : [normalizeKey(item?.value)].filter(Boolean);

    const existing = asArray(map.get(key));
    map.set(key, Array.from(new Set([...existing, ...incoming])));
  }

  return map;
}

function allSelectedValues(optionMap) {
  return new Set(
    Array.from(optionMap.values())
      .flatMap((value) => asArray(value))
      .map(normalizeKey)
      .filter(Boolean)
  );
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
  const roleKey = normalizeKey(role?.roleKey || role?.roleCode || role?.roleName || role?.tradeKey);
  if (!roleKey || count <= 0) return;

  const current = roleMap.get(roleKey) || {
    roleKey,
    roleName: role?.roleName || role?.name || roleKey.replaceAll("_", " "),
    tradeKey: normalizeKey(role?.tradeKey),
    requiredCount: 0,
    minimumSkillLevel: normalizeKey(role?.minimumSkillLevel || role?.skillLevel || "SKILLED"),
    referenceDailyRate: asNumber(role?.referenceDailyRate, 0),
    hajariRate: asNumber(role?.hajariRate || role?.referenceDailyRate, 0),
    targetAmountPerWorker: 0,
    rolePoolAmount: 0,
    derivedFrom: [],
  };

  current.requiredCount += count;
  current.derivedFrom = Array.from(new Set([...current.derivedFrom, source].filter(Boolean)));
  roleMap.set(roleKey, current);
}

function applyBuiltInServiceRoles({ roleMap, selectedValues, quantity, durationDays, category, workType }) {
  const categoryKey = normalizeKey(category?.slug || category?.name);
  const workTypeKey = normalizeKey(workType?.slug || workType?.title);
  const isRcc = categoryKey === "RCC_WORK" || categoryKey === "RCC";
  if (!isRcc) return false;

  let applied = false;
  const sourceBase = `WORK_TYPE:${workTypeKey || "RCC"}`;

  if (selectedValues.has("SHUTTERING")) {
    const carpenters = Math.max(1, Math.ceil(asNumber(quantity, 0) / 400));
    const helpers = Math.max(1, Math.ceil(carpenters * 0.67));

    mergeRole(roleMap, {
      roleKey: "SHUTTERING_CARPENTER",
      roleName: "Shuttering Carpenter",
      tradeKey: "RCC_WORK",
      minimumSkillLevel: "SKILLED",
      referenceDailyRate: 900,
    }, carpenters, `${sourceBase}:OPTION:SHUTTERING`);

    mergeRole(roleMap, {
      roleKey: "SHUTTERING_HELPER",
      roleName: "Shuttering Helper",
      tradeKey: "RCC_WORK",
      minimumSkillLevel: "HELPER",
      referenceDailyRate: 800,
    }, helpers, `${sourceBase}:OPTION:SHUTTERING`);

    applied = true;
  }

  if (selectedValues.has("BAR_BENDING")) {
    const benders = Math.max(1, Math.ceil(asNumber(quantity, 0) / 500));
    const helpers = Math.max(1, Math.ceil(benders * 0.5));

    mergeRole(roleMap, {
      roleKey: "BAR_BENDER_FITTER",
      roleName: "Bar Bender / Fitter",
      tradeKey: "RCC_WORK",
      minimumSkillLevel: "SKILLED",
      referenceDailyRate: 950,
    }, benders, `${sourceBase}:OPTION:BAR_BENDING`);

    mergeRole(roleMap, {
      roleKey: "BAR_BENDING_HELPER",
      roleName: "Bar Bending Helper",
      tradeKey: "RCC_WORK",
      minimumSkillLevel: "HELPER",
      referenceDailyRate: 750,
    }, helpers, `${sourceBase}:OPTION:BAR_BENDING`);

    applied = true;
  }

  if (selectedValues.has("DESHUTTERING")) {
    const workers = Math.max(1, Math.ceil(asNumber(quantity, 0) / 600));

    mergeRole(roleMap, {
      roleKey: "DESHUTTERING_WORKER",
      roleName: "De-shuttering Worker",
      tradeKey: "RCC_WORK",
      minimumSkillLevel: "SEMI_SKILLED",
      referenceDailyRate: 800,
    }, workers, `${sourceBase}:OPTION:DESHUTTERING`);

    applied = true;
  }

  return applied;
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
  const selectedValues = allSelectedValues(optionMap);

  // First apply configured option effects from the work catalog.
  for (const group of asArray(workType?.optionGroups)) {
    const groupKey = normalizeKey(group?.key);
    const selected = asArray(optionMap.get(groupKey));

    for (const option of asArray(group?.options)) {
      const optionValue = normalizeKey(option?.value);
      if (!selected.includes(optionValue)) continue;

      const source = `OPTION:${groupKey}:${optionValue}`;
      for (const code of asArray(option?.readinessQuestionCodes)) {
        questionCodes.add(normalizeKey(code));
      }

      for (const effect of asArray(option?.workerRoleEffects)) {
        const operation = normalizeKey(effect?.operation || "ADD");
        const count = calculateCount(effect?.countRule, {
          quantity,
          durationDays,
          baseCount: 1,
        });

        if (operation === "REMOVE") {
          roleMap.delete(normalizeKey(effect?.roleKey));
          continue;
        }

        if (operation === "SET") {
          roleMap.delete(normalizeKey(effect?.roleKey));
        }

        mergeRole(roleMap, effect, count, source);
      }
    }
  }

  // Existing RCC catalog rows may not yet contain workerRoleEffects.
  // These safe fallbacks make the selected service produce the correct team.
  const builtInApplied = applyBuiltInServiceRoles({
    roleMap,
    selectedValues,
    quantity,
    durationDays,
    category,
    workType,
  });

  // Use template/category fallback roles only when no specific option-driven role exists.
  if (!roleMap.size || !builtInApplied) {
    for (const role of asArray(baseRoles)) {
      const configured = asNumber(role?.defaultWorkers, 0);
      const count = configured > 0
        ? Math.max(1, Math.round(configured))
        : Math.max(1, Math.ceil(asNumber(quantity, 0) / (400 * Math.max(1, asNumber(durationDays, 1)))));

      mergeRole(
        roleMap,
        role,
        count,
        `WORK_TYPE:${normalizeKey(workType?.slug || workType?.title)}`
      );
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
