const PAYMENT_TYPES = new Set(["TARGET_BASED", "HAJARI_BASED"]);
const BONUS_METHODS = new Set(["FIXED", "PERCENT_OF_TARGET"]);

const money = (value) => {
  const number = Number(value || 0);
  return Number.isFinite(number) ? Math.round((number + Number.EPSILON) * 100) / 100 : 0;
};

const positiveInteger = (value) => {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : 0;
};

function normalizeBonusRule(rule = {}, enabled) {
  const method = BONUS_METHODS.has(rule.method) ? rule.method : "FIXED";

  // The explicit dashboard toggle is authoritative. This is important when a
  // user previously enabled a bonus, later switches it off, but the nested
  // rule still contains a stale `enabled: true` value.
  const requestedEnabled =
    typeof enabled === "boolean" ? enabled : Boolean(rule.enabled);
  const amount = money(rule.amount);
  const percent = money(rule.percent);

  // Legacy dashboard drafts could mark a bonus enabled without ever sending
  // an amount/percentage because the old UI only had a checkbox. Treat that
  // incomplete legacy rule as disabled instead of blocking Job publication.
  // The updated dashboard now validates and sends the complete bonus rule.
  const hasConfiguredValue = method === "PERCENT_OF_TARGET" ? percent > 0 : amount > 0;
  const resolvedEnabled = requestedEnabled && hasConfiguredValue;

  return {
    enabled: resolvedEnabled,
    method,
    amount,
    percent,
    maximumAmount: money(rule.maximumAmount),
    approvalRequired: rule.approvalRequired !== false,
  };
}

export function calculateExecutionJobPayment(jobLike = {}) {
  const paymentType = jobLike.paymentConfig?.paymentType;
  const targetDurationDays = positiveInteger(jobLike.target?.targetDurationDays);
  const roles = Array.isArray(jobLike.teamRequirements) ? jobLike.teamRequirements : [];

  const roleBreakdown = roles.map((role) => {
    const requiredCount = positiveInteger(role.requiredCount);
    const referenceDailyRate = money(role.referenceDailyRate);
    const configuredTargetAmount = money(role.targetAmountPerWorker);
    const hajariRate = money(role.hajariRate || referenceDailyRate);

    if (paymentType === "TARGET_BASED") {
      const calculatedTargetAmount = money(referenceDailyRate * targetDurationDays);
      const targetAmountPerWorker = configuredTargetAmount > 0 ? configuredTargetAmount : calculatedTargetAmount;
      return {
        roleKey: String(role.roleKey || "").trim().toUpperCase(),
        roleName: String(role.roleName || "").trim(),
        tradeKey: String(role.tradeKey || "").trim().toUpperCase(),
        requiredCount,
        referenceDailyRate,
        targetDurationDays,
        targetAmountPerWorker,
        rolePoolAmount: money(targetAmountPerWorker * requiredCount),
        hajariRate: 0,
      };
    }

    return {
      roleKey: String(role.roleKey || "").trim().toUpperCase(),
      roleName: String(role.roleName || "").trim(),
      tradeKey: String(role.tradeKey || "").trim().toUpperCase(),
      requiredCount,
      referenceDailyRate: hajariRate,
      targetDurationDays,
      targetAmountPerWorker: 0,
      rolePoolAmount: 0,
      hajariRate,
    };
  });

  const totalRequiredWorkers = roleBreakdown.reduce((sum, role) => sum + role.requiredCount, 0);
  const calculatedWorkerPoolAmount = money(roleBreakdown.reduce((sum, role) => sum + role.rolePoolAmount, 0));

  return {
    paymentType: PAYMENT_TYPES.has(paymentType) ? paymentType : "TARGET_BASED",
    currency: String(jobLike.paymentConfig?.currency || "INR").trim().toUpperCase(),
    targetDurationDays,
    totalRequiredWorkers,
    roleBreakdown,
    calculatedWorkerPoolAmount,
    configuredWorkerPoolAmount: money(jobLike.paymentConfig?.totalWorkerPoolAmount),
    bonusPolicy: {
      earlyCompletion: normalizeBonusRule(
        jobLike.paymentConfig?.earlyCompletionBonus,
        jobLike.paymentConfig?.earlyCompletionBonusEnabled
      ),
      quality: normalizeBonusRule(
        jobLike.paymentConfig?.qualityBonus,
        jobLike.paymentConfig?.qualityBonusEnabled
      ),
      safety: normalizeBonusRule(
        jobLike.paymentConfig?.safetyBonus,
        jobLike.paymentConfig?.safetyBonusEnabled
      ),
    },
    targetPaymentBehavior:
      paymentType === "TARGET_BASED"
        ? {
            createsDailyHajari: false,
            attendanceTracksContributionOnly: true,
            fullTargetAmountPayableAfterApprovedCompletion: true,
          }
        : {
            createsDailyHajari: true,
            attendanceTracksContributionOnly: false,
            fullTargetAmountPayableAfterApprovedCompletion: false,
          },
  };
}

export function validateExecutionJobPayment(jobLike = {}, { publishing = false } = {}) {
  const errors = [];
  const calculation = calculateExecutionJobPayment(jobLike);
  const paymentType = calculation.paymentType;

  if (!PAYMENT_TYPES.has(jobLike.paymentConfig?.paymentType)) {
    errors.push({ field: "paymentConfig.paymentType", code: "PAYMENT_TYPE_INVALID" });
  }

  if (calculation.totalRequiredWorkers < 1) {
    errors.push({ field: "teamRequirements", code: "TEAM_REQUIREMENT_REQUIRED" });
  }

  calculation.roleBreakdown.forEach((role, index) => {
    if (role.requiredCount < 1) {
      errors.push({ field: `teamRequirements.${index}.requiredCount`, code: "ROLE_COUNT_INVALID" });
    }
    if (paymentType === "TARGET_BASED") {
      if (role.referenceDailyRate <= 0) {
        errors.push({ field: `teamRequirements.${index}.referenceDailyRate`, code: "TARGET_REFERENCE_RATE_REQUIRED" });
      }
      if (role.targetAmountPerWorker <= 0) {
        errors.push({ field: `teamRequirements.${index}.targetAmountPerWorker`, code: "TARGET_AMOUNT_REQUIRED" });
      }
    }
    if (paymentType === "HAJARI_BASED" && role.hajariRate <= 0) {
      errors.push({ field: `teamRequirements.${index}.hajariRate`, code: "HAJARI_RATE_REQUIRED" });
    }
  });

  if (paymentType === "TARGET_BASED") {
    const configured = calculation.configuredWorkerPoolAmount;
    const calculated = calculation.calculatedWorkerPoolAmount;
    if (publishing && configured <= 0) {
      errors.push({ field: "paymentConfig.totalWorkerPoolAmount", code: "TARGET_WORKER_POOL_REQUIRED" });
    }
    if (configured > 0 && Math.abs(configured - calculated) > 0.01) {
      errors.push({
        field: "paymentConfig.totalWorkerPoolAmount",
        code: "TARGET_WORKER_POOL_MISMATCH",
        configuredAmount: configured,
        calculatedAmount: calculated,
      });
    }
  }

  if (publishing) {
    const bonusEntries = Object.entries(calculation.bonusPolicy);
    for (const [key, rule] of bonusEntries) {
      if (!rule.enabled) continue;
      if (rule.method === "FIXED" && rule.amount <= 0) {
        errors.push({ field: `paymentConfig.${key}Bonus.amount`, code: "BONUS_AMOUNT_REQUIRED" });
      }
      if (rule.method === "PERCENT_OF_TARGET" && (rule.percent <= 0 || rule.percent > 100)) {
        errors.push({ field: `paymentConfig.${key}Bonus.percent`, code: "BONUS_PERCENT_INVALID" });
      }
    }
  }

  return { valid: errors.length === 0, errors, calculation };
}

export function applyCalculatedPaymentToJob(jobLike = {}) {
  const calculation = calculateExecutionJobPayment(jobLike);
  const normalizedRoles = calculation.roleBreakdown.map((role, index) => ({
    ...(jobLike.teamRequirements?.[index]?.toObject?.() || jobLike.teamRequirements?.[index] || {}),
    referenceDailyRate: role.referenceDailyRate,
    targetAmountPerWorker: role.targetAmountPerWorker,
    hajariRate: role.hajariRate,
    rolePoolAmount: role.rolePoolAmount,
  }));

  return {
    teamRequirements: normalizedRoles,
    paymentConfig: {
      ...(jobLike.paymentConfig?.toObject?.() || jobLike.paymentConfig || {}),
      totalWorkerPoolAmount:
        calculation.paymentType === "TARGET_BASED" ? calculation.calculatedWorkerPoolAmount : 0,
      totalRequiredWorkers: calculation.totalRequiredWorkers,

      // Persist one canonical bonus state so draft updates and publish
      // validation cannot disagree about whether a bonus is enabled.
      earlyCompletionBonusEnabled: calculation.bonusPolicy.earlyCompletion.enabled,
      earlyCompletionBonus: calculation.bonusPolicy.earlyCompletion,
      qualityBonusEnabled: calculation.bonusPolicy.quality.enabled,
      qualityBonus: calculation.bonusPolicy.quality,
      safetyBonusEnabled: calculation.bonusPolicy.safety.enabled,
      safetyBonus: calculation.bonusPolicy.safety,

      calculationVersion: 1,
      calculatedAt: new Date(),
    },
  };
}

export function buildWorkerPaymentSnapshot({ job, worker, roleRequirement }) {
  if (!job || !worker || !roleRequirement) {
    const error = new Error("PAYMENT_SNAPSHOT_INPUT_REQUIRED");
    error.code = "PAYMENT_SNAPSHOT_INPUT_REQUIRED";
    throw error;
  }

  const paymentType = job.paymentConfig?.paymentType;
  const targetDurationDays = positiveInteger(job.target?.targetDurationDays);
  const referenceDailyRate = money(roleRequirement.referenceDailyRate);
  const hajariRate = money(roleRequirement.hajariRate || referenceDailyRate);
  const agreedTargetAmount =
    paymentType === "TARGET_BASED"
      ? money(roleRequirement.targetAmountPerWorker || referenceDailyRate * targetDurationDays)
      : 0;

  return {
    workerId: worker._id || worker.workerId,
    name: worker.name || worker.fullName || "",
    phone: worker.phone || worker.mobile || worker.phoneNumber || "",
    roleKey: String(roleRequirement.roleKey || "").trim().toUpperCase(),
    roleName: String(roleRequirement.roleName || "").trim(),
    tradeKey: String(roleRequirement.tradeKey || "").trim().toUpperCase(),
    skillLevel: worker.skillLevel || roleRequirement.minimumSkillLevel || "",
    paymentType,
    currency: job.paymentConfig?.currency || "INR",
    referenceDailyRate,
    targetDurationDays,
    agreedTargetAmount,
    hajariRate: paymentType === "HAJARI_BASED" ? hajariRate : 0,
    createsDailyHajari: paymentType === "HAJARI_BASED",
    targetAttendanceOnly: paymentType === "TARGET_BASED",
    bonusPolicySnapshot: {
      earlyCompletion: job.paymentConfig?.earlyCompletionBonus || null,
      quality: job.paymentConfig?.qualityBonus || null,
      safety: job.paymentConfig?.safetyBonus || null,
    },
    paymentCalculationVersion: job.paymentConfig?.calculationVersion || 1,
    paymentSnapshotAt: new Date(),
  };
}
