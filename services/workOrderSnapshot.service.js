const DEFAULT_SURVEY_FEE = Number(process.env.TOKEN_PAYMENT_AMOUNT || 5000);

function safeObject(value, fallback = null) {
    if (!value) return fallback;
    if (typeof value.toObject === "function") return value.toObject();
    return value;
}

function cloneJson(value, fallback = null) {
    if (value === undefined || value === null) return fallback;

    try {
        return JSON.parse(JSON.stringify(value));
    } catch (_error) {
        return fallback;
    }
}

function arrayOrEmpty(value) {
    return Array.isArray(value) ? value : [];
}

function getExecutionPlan(estimate) {
    const rawEstimate = safeObject(estimate, estimate);
    return rawEstimate?.executionPlan || null;
}

export function buildExecutionSnapshotsFromEstimate(estimate) {
    const executionPlan = getExecutionPlan(estimate);
    const surveyFee = Number(executionPlan?.surveyFee || DEFAULT_SURVEY_FEE || 5000);

    return {
        executionPlanSnapshot: cloneJson(executionPlan, null),
        boqSnapshot: cloneJson(arrayOrEmpty(executionPlan?.boq), []),
        crewPlanSnapshot: cloneJson(executionPlan?.crewPlan, null),
        durationSnapshot: cloneJson(executionPlan?.duration, null),
        milestonesSnapshot: cloneJson(arrayOrEmpty(executionPlan?.milestones), []),
        paymentScheduleSnapshot: cloneJson(arrayOrEmpty(executionPlan?.paymentSchedule), []),
        surveySnapshot: {
            fee: surveyFee,
            currency: "INR",
            status: "PAYMENT_PENDING",
            bookedAt: null,
            completedAt: null,
            adjustedAgainstFinalBill: false,
        },
        snapshotMeta: {
            source: "ESTIMATE_EXECUTION_PLAN",
            estimateId: estimate?._id || null,
            capturedAt: new Date(),
            version: executionPlan?.version || "phase3-v1",
        },
    };
}

export function buildWorkItemExecutionSnapshot(item = {}, estimate = null) {
    const directPlan = item.executionPlanSnapshot || item.executionPlan || null;

    if (directPlan) {
        return {
            executionPlanSnapshot: cloneJson(directPlan, null),
            boqSnapshot: cloneJson(arrayOrEmpty(directPlan?.boq || item.boqSnapshot), []),
            milestonesSnapshot: cloneJson(arrayOrEmpty(directPlan?.milestones || item.milestonesSnapshot), []),
            paymentScheduleSnapshot: cloneJson(arrayOrEmpty(directPlan?.paymentSchedule || item.paymentScheduleSnapshot), []),
        };
    }

    const estimatePlan = getExecutionPlan(estimate);

    return {
        executionPlanSnapshot: cloneJson(estimatePlan, null),
        boqSnapshot: cloneJson(arrayOrEmpty(estimatePlan?.boq), []),
        milestonesSnapshot: cloneJson(arrayOrEmpty(estimatePlan?.milestones), []),
        paymentScheduleSnapshot: cloneJson(arrayOrEmpty(estimatePlan?.paymentSchedule), []),
    };
}
