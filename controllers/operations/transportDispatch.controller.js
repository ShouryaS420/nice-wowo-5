import {
    createTransportTrips,
    getTransportTrips,
    markDriverReachedStation,
    markDriverReturned,
    startTransportTrip,
} from "../../services/operations/transportDispatch.service.js";
import { getStaffContext } from "../../services/operations/operationRbac.service.js";

function getActorStaffId(req) {
    return req.staff?._id || req.staff?.id || req.user?._id || req.body?.actorStaffId || null;
}

export const listTransportTrips = async (req, res) => {
    try {
        const data = await getTransportTrips({
            workOrderId: req.query?.workOrderId,
            poolId: req.query?.poolId,
            stationId: req.query?.stationId,
            driverId: req.query?.driverId,
            routePlanId: req.query?.routePlanId,
            status: req.query?.status,
            staffContext: getStaffContext(req),
        });
        return res.json(data);
    } catch (error) {
        console.error("[TRANSPORT_DISPATCH][LIST]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to load transport trips",
            details: error.details || undefined,
        });
    }
};

export const createTransportTripTasks = async (req, res) => {
    try {
        const data = await createTransportTrips({
            workOrderId: req.body?.workOrderId || req.query?.workOrderId,
            poolId: req.body?.poolId || req.query?.poolId,
            executionPlanId: req.body?.executionPlanId || req.query?.executionPlanId,
            routePlanId: req.body?.routePlanId || req.query?.routePlanId,
            source: req.body?.source || "api",
        });
        return res.json(data);
    } catch (error) {
        console.error("[TRANSPORT_DISPATCH][CREATE]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to create transport trips",
            details: error.details || undefined,
        });
    }
};


export const markDriverReachedStationAtPickup = async (req, res) => {
    try {
        const data = await markDriverReachedStation({
            tripId: req.params.tripId,
            actorStaffId: getActorStaffId(req),
            note: req.body?.note || "",
            staffContext: getStaffContext(req),
        });
        return res.json(data);
    } catch (error) {
        console.error("[TRANSPORT_DISPATCH][DRIVER_REACHED_STATION]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to mark driver reached station",
            details: error.details || undefined,
        });
    }
};

export const startTransportTripTask = async (req, res) => {
    try {
        const data = await startTransportTrip({
            tripId: req.params.tripId,
            actorStaffId: getActorStaffId(req),
            note: req.body?.note || "",
            staffContext: getStaffContext(req),
        });
        return res.json(data);
    } catch (error) {
        console.error("[TRANSPORT_DISPATCH][START]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to start transport trip",
            details: error.details || undefined,
        });
    }
};

export const markDriverReturnedToStation = async (req, res) => {
    try {
        const data = await markDriverReturned({
            tripId: req.params.tripId,
            actorStaffId: getActorStaffId(req),
            note: req.body?.note || "",
            staffContext: getStaffContext(req),
        });
        return res.json(data);
    } catch (error) {
        console.error("[TRANSPORT_DISPATCH][RETURN]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to mark driver return",
            details: error.details || undefined,
        });
    }
};
