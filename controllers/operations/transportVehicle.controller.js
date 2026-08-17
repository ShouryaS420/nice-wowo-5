import {
    listTransportVehicles,
    syncTransportVehiclesFromStations,
    upsertTransportVehicle,
} from "../../services/operations/transportFleet.service.js";

export const listTransportVehicleRecords = async (req, res) => {
    try {
        const data = await listTransportVehicles({
            stationId: req.query?.stationId,
            stationKey: req.query?.stationKey,
            status: req.query?.status,
            includeInactive: String(req.query?.includeInactive || "false") === "true",
        });
        return res.json(data);
    } catch (error) {
        console.error("[TRANSPORT_VEHICLES][LIST]", error);
        return res.status(error.statusCode || 500).json({ success: false, message: error.message || "Failed to load transport vehicles" });
    }
};

export const upsertTransportVehicleRecord = async (req, res) => {
    try {
        const data = await upsertTransportVehicle(req.body || {});
        return res.json(data);
    } catch (error) {
        console.error("[TRANSPORT_VEHICLES][UPSERT]", error);
        return res.status(error.statusCode || 500).json({ success: false, message: error.message || "Failed to save transport vehicle" });
    }
};

export const syncStationTransportVehicles = async (req, res) => {
    try {
        const data = await syncTransportVehiclesFromStations({
            stationId: req.body?.stationId || req.query?.stationId,
            stationKey: req.body?.stationKey || req.query?.stationKey,
            source: req.body?.source || "api-sync",
        });
        return res.json(data);
    } catch (error) {
        console.error("[TRANSPORT_VEHICLES][SYNC_STATION]", error);
        return res.status(error.statusCode || 500).json({ success: false, message: error.message || "Failed to sync station vehicles" });
    }
};
