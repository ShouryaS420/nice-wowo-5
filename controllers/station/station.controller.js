import {
    getStationsList,
    getStationRooms,
    getRoomLayout,
    getBedDetails,
    getStationDetail,
    getAssignableWorkers,
    assignWorkerToBed,
    createStationWithRooms,
    createStationRoom,
    generateRoomBedsAndLockers,
    getOpsStaff,
    getStationOpsTeam,
    updateStationOpsTeam,
    patchStationOpsTeam,
} from "../../services/station/station.service.js";

export async function stationsList(req, res) {
    try {
        const data = await getStationsList();

        return res.json({
            success: true,
            data,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message,
        });
    }
}

export async function stationRooms(req, res) {
    try {
        const data = await getStationRooms(
            req.params.stationId
        );

        return res.json({
            success: true,
            data,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message,
        });
    }
}

export async function roomLayout(req, res) {
    try {
        const data = await getRoomLayout(
            req.params.roomId
        );

        return res.json({
            success: true,
            data,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message,
        });
    }
}

export async function bedDetails(req, res) {
    try {
        const data = await getBedDetails(
            req.params.bedId
        );

        return res.json({
            success: true,
            data,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message,
        });
    }
}

export async function stationDetail(req, res) {
    try {
        const data = await getStationDetail(
            req.params.stationId
        );

        return res.json({
            success: true,
            data,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message,
        });
    }
}

export async function assignableWorkers(req, res) {
    try {
        const data = await getAssignableWorkers();

        return res.json({
            success: true,
            data,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message,
        });
    }
}

export async function assignBedToWorker(req, res) {
    try {
        const data = await assignWorkerToBed({
            workerId: req.body.workerId,
            bedId: req.params.bedId,
        });

        return res.json({
            success: true,
            message: "Worker assigned to bed and locker successfully.",
            data,
        });
    } catch (error) {
        return res.status(400).json({
            success: false,
            message: error.message,
        });
    }
}

export async function createStation(req, res) {
    try {
        const data = await createStationWithRooms(req.body);

        return res.status(201).json({
            success: true,
            message: "Warkr station created successfully.",
            data,
        });
    } catch (error) {
        return res.status(400).json({
            success: false,
            message: error.message || "Unable to create station.",
        });
    }
}

export async function addRoomToStation(req, res) {
    try {
        const data = await createStationRoom({
            stationId: req.params.stationId,
            ...req.body,
        });

        return res.status(201).json({
            success: true,
            message: "Room created successfully.",
            data,
        });
    } catch (error) {
        return res.status(400).json({
            success: false,
            message: error.message || "Unable to create room.",
        });
    }
}

export async function generateRoomBeds(req, res) {
    try {
        const data = await generateRoomBedsAndLockers({
            roomId: req.params.roomId,
            totalBunks: req.body.totalBunks,
            bedsPerBunk: req.body.bedsPerBunk,
        });

        return res.status(201).json({
            success: true,
            message: "Bunk beds and lockers generated successfully.",
            data,
        });
    } catch (error) {
        return res.status(400).json({
            success: false,
            message: error.message || "Unable to generate beds and lockers.",
        });
    }
}


export async function opsStaffList(req, res) {
    try {
        const data = await getOpsStaff({ role: req.query.role });

        return res.json({
            success: true,
            data,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message || "Unable to load operations staff.",
        });
    }
}

export async function stationOpsTeam(req, res) {
    try {
        const data = await getStationOpsTeam(req.params.stationId);

        return res.json({
            success: true,
            data,
        });
    } catch (error) {
        return res.status(404).json({
            success: false,
            message: error.message || "Unable to load station operations team.",
        });
    }
}

export async function replaceStationOpsTeam(req, res) {
    try {
        const data = await updateStationOpsTeam(req.params.stationId, req.body);

        return res.json({
            success: true,
            message: "Station operations team updated successfully.",
            data,
        });
    } catch (error) {
        return res.status(400).json({
            success: false,
            message: error.message || "Unable to update station operations team.",
        });
    }
}

export async function modifyStationOpsTeam(req, res) {
    try {
        const data = await patchStationOpsTeam(req.params.stationId, req.body);

        return res.json({
            success: true,
            message: "Station operations team updated successfully.",
            data,
        });
    } catch (error) {
        return res.status(400).json({
            success: false,
            message: error.message || "Unable to update station operations team.",
        });
    }
}
