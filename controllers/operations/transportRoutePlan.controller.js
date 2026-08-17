import {
    createTransportRoutePlansForDispatchPlans,
    createTransportRoutePlansForExecutionPlan,
    getTransportRoutePlan,
    listTransportRoutePlans,
} from "../../services/operations/transportRoutePlan.service.js";

export const listTransportRoutePlanRecords = async (req, res) => {
    try {
        const data = await listTransportRoutePlans({
            stationId: req.query?.stationId,
            stationKey: req.query?.stationKey,
            executionDateKey: req.query?.executionDateKey,
            batchKey: req.query?.batchKey,
            status: req.query?.status,
            vehicleId: req.query?.vehicleId,
            driverStaffId: req.query?.driverStaffId,
            includeInactive: String(req.query?.includeInactive || "false") === "true",
        });
        return res.json(data);
    } catch (error) {
        console.error("[TRANSPORT_ROUTE_PLANS][LIST]", error);
        return res.status(error.statusCode || 500).json({ success: false, message: error.message || "Failed to load transport route plans" });
    }
};

export const getTransportRoutePlanRecord = async (req, res) => {
    try {
        const data = await getTransportRoutePlan(req.params.routePlanId);
        return res.json(data);
    } catch (error) {
        console.error("[TRANSPORT_ROUTE_PLANS][GET]", error);
        return res.status(error.statusCode || 500).json({ success: false, message: error.message || "Failed to load transport route plan" });
    }
};

export const runTransportRouteBatchingForPlan = async (req, res) => {
    try {
        const data = await createTransportRoutePlansForExecutionPlan({
            planId: req.params.planId || req.body?.planId,
            source: req.body?.source || "api-route-batching-plan",
            includeAssigned: req.body?.includeAssigned !== false,
        });
        return res.json(data);
    } catch (error) {
        console.error("[TRANSPORT_ROUTE_PLANS][BATCH_PLAN]", error);
        return res.status(error.statusCode || 500).json({ success: false, message: error.message || "Failed to batch transport route plan" });
    }
};

export const runTransportRouteBatching = async (req, res) => {
    try {
        const data = await createTransportRoutePlansForDispatchPlans({
            workOrderId: req.body?.workOrderId || req.query?.workOrderId,
            poolId: req.body?.poolId || req.query?.poolId,
            executionPlanId: req.body?.executionPlanId || req.query?.executionPlanId,
            source: req.body?.source || "api-route-batching",
            includeAssigned: req.body?.includeAssigned !== false,
            maxStopsPerRoute: req.body?.maxStopsPerRoute,
            returnBufferMinutes: req.body?.returnBufferMinutes,
            turnaroundBufferMinutes: req.body?.turnaroundBufferMinutes,
        });
        return res.json(data);
    } catch (error) {
        console.error("[TRANSPORT_ROUTE_PLANS][BATCH]", error);
        return res.status(error.statusCode || 500).json({ success: false, message: error.message || "Failed to batch transport routes" });
    }
};
