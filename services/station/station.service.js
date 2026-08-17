import WarkrStation from "../../models/station/WarkrStation.js";
import StationRoom from "../../models/station/StationRoom.js";
import StationBed from "../../models/station/StationBed.js";
import StationStorageUnit from "../../models/station/StationStorageUnit.js";
import WorkerStationAssignment from "../../models/station/WorkerStationAssignment.js";
import VendorUser from "../../models/VendorUsers.js";
import Staff from "../../models/Staff.js";
import mongoose from "mongoose";
import { syncWorkerStationCapacity } from "./stationCapacitySync.service.js";

export async function getStationsList() {
    const stations = await WarkrStation.find({
        isActive: true,
    }).lean();

    return stations.map((station) => ({
        id: station._id,
        stationKey: station.stationKey,
        name: station.name,

        occupancyPercent:
            station.totalBeds > 0
                ? Math.round(
                    (station.occupiedBeds / station.totalBeds) * 100
                )
                : 0,

        totalRooms: station.totalRooms,
        totalBeds: station.totalBeds,
        occupiedBeds: station.occupiedBeds,
        availableBeds: station.availableBeds,

        location: station.location,
    }));
}

export async function getStationRooms(stationId) {
    const rooms = await StationRoom.find({
        stationId,
        isActive: true,
    })
        .sort({ roomNo: 1 })
        .lean();

    return rooms.map((room) => ({
        id: room._id,
        roomNo: room.roomNo,
        roomCode: room.roomCode,
        roomName: room.roomName,

        totalBeds: room.totalBeds,
        occupiedBeds: room.occupiedBeds,
        availableBeds: room.availableBeds,

        occupancyPercent:
            room.totalBeds > 0
                ? Math.round(
                    (room.occupiedBeds / room.totalBeds) * 100
                )
                : 0,

        layoutType: room.layoutType,
    }));
}

export async function getRoomLayout(roomId) {
    const room = await StationRoom.findById(roomId).lean();

    if (!room) {
        throw new Error("Room not found");
    }

    const beds = await StationBed.find({
        roomId,
        isActive: true,
    })
        .sort({ bunkNo: 1, bedLevel: 1 })
        .lean();

    const storageUnits = await StationStorageUnit.find({
        roomId,
        isActive: true,
    }).lean();

    const workerIds = beds
        .map((bed) => bed.assignedWorkerId)
        .filter(Boolean);

    const workers = await VendorUser.find({
        _id: { $in: workerIds },
    })
        .select("_id fullName mobile department skills skillCategory role")
        .lean();

    const workerMap = new Map(
        workers.map((worker) => [String(worker._id), worker])
    );

    const bunkMap = {};

    for (const bed of beds) {
        if (!bunkMap[bed.bunkNo]) {
            bunkMap[bed.bunkNo] = {
                bunkNo: bed.bunkNo,
                upper: null,
                lower: null,
            };
        }

        const storage = storageUnits.find(
            (item) => String(item.bedId) === String(bed._id)
        );

        const worker = bed.assignedWorkerId
            ? workerMap.get(String(bed.assignedWorkerId))
            : null;

        const payload = {
            bedId: bed._id,
            bedCode: bed.bedCode,
            displayLabel: bed.displayLabel,
            bedLevel: bed.bedLevel,
            bunkNo: bed.bunkNo,
            status: bed.status,

            storageUnitId: storage?._id || null,
            storageCode: storage?.storageCode || "",
            storageStatus: storage?.status || "",

            assignedWorkerId: bed.assignedWorkerId,
            worker: worker
                ? {
                    id: worker._id,
                    fullName: worker.fullName,
                    mobile: worker.mobile,
                    department: worker.department,
                    skills: worker.skills || [],
                    skillCategory: worker.skillCategory,
                }
                : null,
        };

        if (bed.bedLevel === "LOWER") {
            bunkMap[bed.bunkNo].lower = payload;
        } else {
            bunkMap[bed.bunkNo].upper = payload;
        }
    }

    return {
        room,
        bunks: Object.values(bunkMap),
        lockers: storageUnits.map((unit) => ({
            id: unit._id,
            storageCode: unit.storageCode,
            displayLabel: unit.displayLabel,
            status: unit.status,
            assignedWorkerId: unit.assignedWorkerId,
            bedId: unit.bedId,
        })),
    };
}

export async function getBedDetails(bedId) {
    const bed = await StationBed.findById(bedId).lean();

    if (!bed) {
        throw new Error("Bed not found");
    }

    const storage = await StationStorageUnit.findOne({
        bedId,
    }).lean();

    let worker = null;

    if (bed.assignedWorkerId) {
        worker = await VendorUser.findById(
            bed.assignedWorkerId
        ).lean();
    }

    return {
        bed,
        storage,
        worker,
    };
}

export async function getStationDetail(stationId) {
    const station = await WarkrStation.findById(stationId).lean();

    if (!station) {
        throw new Error("Station not found");
    }

    const rooms = await StationRoom.find({
        stationId,
        isActive: true,
    })
        .sort({ roomNo: 1 })
        .lean();

    const occupiedRooms = rooms.filter(
        (room) => room.occupiedBeds > 0
    ).length;

    return {
        station,
        summary: {
            totalRooms: station.totalRooms,
            totalBeds: station.totalBeds,
            occupiedBeds: station.occupiedBeds,
            availableBeds: station.availableBeds,
            occupiedRooms,
            occupancyPercent:
                station.totalBeds > 0
                    ? Math.round(
                        (station.occupiedBeds /
                            station.totalBeds) *
                        100
                    )
                    : 0,
        },
        rooms,
    };
}

export async function getAssignableWorkers() {
    return VendorUser.find({
        role: "WORKER",
        isActive: true,
        approvalStatus: "APPROVED",
        onboardingStep: "DONE",
        $or: [
            { "stationAssignment.bedId": null },
            { "stationAssignment.bedId": { $exists: false } },
        ],
    })
        .select("_id fullName mobile department skills skillCategory")
        .sort({ fullName: 1 })
        .lean();
}

export async function assignWorkerToBed({ workerId, bedId }) {
    const session = await mongoose.startSession();

    try {
        let result = null;

        await session.withTransaction(async () => {
            const worker = await VendorUser.findById(workerId).session(session);

            if (!worker) throw new Error("Worker not found.");

            const bed = await StationBed.findById(bedId).session(session);

            if (!bed) throw new Error("Bed not found.");
            if (bed.status !== "AVAILABLE") {
                throw new Error("Selected bed is not available.");
            }

            const storageUnit = await StationStorageUnit.findOne({
                bedId: bed._id,
                status: "AVAILABLE",
                isActive: true,
            }).session(session);

            if (!storageUnit) {
                throw new Error("Available locker not found for this bed.");
            }

            const room = await StationRoom.findById(bed.roomId).session(session);
            const station = await WarkrStation.findById(bed.stationId).session(session);

            if (!room || !station) {
                throw new Error("Station room details missing.");
            }

            await WorkerStationAssignment.updateMany(
                { workerId, isActive: true },
                {
                    $set: {
                        isActive: false,
                        status: "TRANSFERRED",
                        releasedAt: new Date(),
                    },
                },
                { session }
            );

            await StationBed.updateMany(
                { assignedWorkerId: workerId },
                {
                    $set: {
                        assignedWorkerId: null,
                        status: "AVAILABLE",
                    },
                },
                { session }
            );

            await StationStorageUnit.updateMany(
                { assignedWorkerId: workerId },
                {
                    $set: {
                        assignedWorkerId: null,
                        status: "AVAILABLE",
                    },
                },
                { session }
            );

            const assignment = await WorkerStationAssignment.create(
                [
                    {
                        workerId,
                        stationId: station._id,
                        roomId: room._id,
                        bedId: bed._id,
                        storageUnitId: storageUnit._id,
                        stationKey: station.stationKey,
                        roomCode: room.roomCode,
                        bedCode: bed.bedCode,
                        storageCode: storageUnit.storageCode,
                        assignedAt: new Date(),
                        status: "ACTIVE",
                        isActive: true,
                    },
                ],
                { session }
            );

            bed.status = "OCCUPIED";
            bed.assignedWorkerId = worker._id;
            await bed.save({ session });

            storageUnit.status = "OCCUPIED";
            storageUnit.assignedWorkerId = worker._id;
            await storageUnit.save({ session });

            worker.stationAssignment = {
                stationId: station._id,
                stationKey: station.stationKey,
                roomId: room._id,
                roomCode: room.roomCode,
                bedId: bed._id,
                bedCode: bed.bedCode,
                storageUnitId: storageUnit._id,
                storageCode: storageUnit.storageCode,
                assignedAt: new Date(),
            };

            worker.stationKey = station.stationKey;
            worker.warkrStationKey = station.stationKey;

            await worker.save({ session });

            await syncWorkerStationCapacity(worker, { session });

            const roomBeds = await StationBed.find({
                roomId: room._id,
                isActive: true,
            }).session(session);

            room.occupiedBeds = roomBeds.filter((item) => item.status === "OCCUPIED").length;
            room.availableBeds = roomBeds.filter((item) => item.status === "AVAILABLE").length;
            await room.save({ session });

            const stationBeds = await StationBed.find({
                stationId: station._id,
                isActive: true,
            }).session(session);

            station.occupiedBeds = stationBeds.filter((item) => item.status === "OCCUPIED").length;
            station.availableBeds = stationBeds.filter((item) => item.status === "AVAILABLE").length;
            station.maintenanceBeds = stationBeds.filter((item) => item.status === "MAINTENANCE").length;
            await station.save({ session });

            result = assignment[0];
        });

        return result;
    } finally {
        await session.endSession();
    }
}

function normalizeStationKey(value = "") {
    return String(value || "")
        .trim()
        .toUpperCase()
        .replace(/\s+/g, "_")
        .replace(/[^A-Z0-9_]/g, "");
}

function getBedLevel(index) {
    return index % 2 === 1 ? "LOWER" : "UPPER";
}

function getBunkNo(index) {
    return Math.ceil(index / 2);
}

async function refreshStationCounts(stationId) {
    const rooms = await StationRoom.find({ stationId, isActive: true });
    const beds = await StationBed.find({ stationId, isActive: true });

    for (const room of rooms) {
        const roomBeds = beds.filter((bed) => String(bed.roomId) === String(room._id));

        room.totalBeds = roomBeds.length;
        room.occupiedBeds = roomBeds.filter((bed) => bed.status === "OCCUPIED").length;
        room.availableBeds = roomBeds.filter((bed) => bed.status === "AVAILABLE").length;

        await room.save();
    }

    const station = await WarkrStation.findById(stationId);

    if (station) {
        station.totalRooms = rooms.length;
        station.totalBeds = beds.length;
        station.occupiedBeds = beds.filter((bed) => bed.status === "OCCUPIED").length;
        station.availableBeds = beds.filter((bed) => bed.status === "AVAILABLE").length;
        station.maintenanceBeds = beds.filter((bed) => bed.status === "MAINTENANCE").length;

        await station.save();
    }

    return station;
}

export async function createStationWithRooms({
    name,
    stationKey,
    area,
    city = "Pune",
    cityKey = "PUNE",
    address = "",
    serviceAreas = [],
    totalRooms = 1,
    bedsPerRoom = 6,
    bunksPerRoom = 3,
}) {
    const finalStationKey = normalizeStationKey(stationKey || name);

    if (!finalStationKey) {
        throw new Error("Station name or station key is required.");
    }

    const station = await WarkrStation.findOneAndUpdate(
        { stationKey: finalStationKey },
        {
            $set: {
                stationKey: finalStationKey,
                name,
                location: {
                    address,
                    area,
                    city,
                    cityKey: normalizeStationKey(cityKey || city),
                    latitude: null,
                    longitude: null,
                },
                serviceAreas: serviceAreas.length
                    ? serviceAreas.map(normalizeStationKey)
                    : [normalizeStationKey(area), normalizeStationKey(city)],
                status: "ACTIVE",
                isActive: true,
            },
        },
        { upsert: true, new: true, runValidators: true }
    );

    await generateStationRoomsAndAssets({
        station,
        totalRooms,
        bedsPerRoom,
        bunksPerRoom,
    });

    const refreshed = await refreshStationCounts(station._id);

    return refreshed;
}

export async function generateStationRoomsAndAssets({
    station,
    totalRooms = 1,
    bedsPerRoom = 6,
    bunksPerRoom = 3,
}) {
    const roomCount = Math.max(Number(totalRooms || 1), 1);
    const bedCount = Math.max(Number(bedsPerRoom || 6), 1);
    const bunkCount = Math.max(Number(bunksPerRoom || Math.ceil(bedCount / 2)), 1);

    for (let roomNo = 1; roomNo <= roomCount; roomNo += 1) {
        const roomCode = `${station.stationKey}-R${String(roomNo).padStart(2, "0")}`;

        const room = await StationRoom.findOneAndUpdate(
            {
                stationId: station._id,
                roomNo,
            },
            {
                $set: {
                    stationId: station._id,
                    stationKey: station.stationKey,
                    roomNo,
                    roomCode,
                    roomName: `Room ${roomNo}`,
                    floorNo: roomNo <= 5 ? 1 : 2,
                    totalBunks: bunkCount,
                    totalBeds: bedCount,
                    layoutType: "BUNK_3X2",
                    status: "ACTIVE",
                    isActive: true,
                },
            },
            { upsert: true, new: true, runValidators: true }
        );

        for (let bedIndex = 1; bedIndex <= bedCount; bedIndex += 1) {
            const bunkNo = getBunkNo(bedIndex);
            const bedLevel = getBedLevel(bedIndex);
            const levelCode = bedLevel === "LOWER" ? "L" : "U";

            const bedCode = `${roomCode}-B${bunkNo}${levelCode}`;
            const storageCode = `${roomCode}-W${bunkNo}${levelCode}`;

            const bed = await StationBed.findOneAndUpdate(
                {
                    roomId: room._id,
                    bedCode,
                },
                {
                    $set: {
                        stationId: station._id,
                        roomId: room._id,
                        stationKey: station.stationKey,
                        roomCode,
                        bedCode,
                        bunkNo,
                        bedLevel,
                        displayLabel: `Bunk ${bunkNo} ${bedLevel === "LOWER" ? "Lower" : "Upper"}`,
                        isActive: true,
                    },
                    $setOnInsert: {
                        status: "AVAILABLE",
                        assignedWorkerId: null,
                    },
                },
                { upsert: true, new: true, runValidators: true }
            );

            await StationStorageUnit.findOneAndUpdate(
                {
                    roomId: room._id,
                    storageCode,
                },
                {
                    $set: {
                        stationId: station._id,
                        roomId: room._id,
                        bedId: bed._id,
                        stationKey: station.stationKey,
                        roomCode,
                        storageCode,
                        displayLabel: `Locker ${bunkNo}${levelCode}`,
                        isActive: true,
                    },
                    $setOnInsert: {
                        status: "AVAILABLE",
                        assignedWorkerId: null,
                    },
                },
                { upsert: true, new: true, runValidators: true }
            );
        }
    }

    return refreshStationCounts(station._id);
}

export async function createStationRoom({
    stationId,
    roomNo,
    roomName = "",
    floorNo = 1,
    totalBunks = 0,
    totalBeds = 0,
    layoutType = "BUNK_3X2",
}) {
    const station = await WarkrStation.findById(stationId);

    if (!station) {
        throw new Error("Station not found.");
    }

    const finalRoomNo = Number(roomNo);

    if (!finalRoomNo || finalRoomNo <= 0) {
        throw new Error("Valid room number is required.");
    }

    const roomCode = `${station.stationKey}-R${String(finalRoomNo).padStart(2, "0")}`;

    const existingRoom = await StationRoom.findOne({
        stationId: station._id,
        roomNo: finalRoomNo,
        isActive: true,
    });

    if (existingRoom) {
        throw new Error("Room number already exists in this station.");
    }

    const room = await StationRoom.create({
        stationId: station._id,
        stationKey: station.stationKey,
        roomNo: finalRoomNo,
        roomCode,
        roomName: roomName || `Room ${finalRoomNo}`,
        floorNo: Number(floorNo || 1),
        totalBunks: Number(totalBunks || 0),
        totalBeds: Number(totalBeds || 0),
        occupiedBeds: 0,
        availableBeds: Number(totalBeds || 0),
        layoutType,
        status: "ACTIVE",
        isActive: true,
    });

    const totalRooms = await StationRoom.countDocuments({
        stationId: station._id,
        isActive: true,
    });

    station.totalRooms = totalRooms;
    await station.save();

    return room;
}

export async function generateRoomBedsAndLockers({
    roomId,
    totalBunks = 3,
    bedsPerBunk = 2,
}) {
    const room = await StationRoom.findById(roomId);

    if (!room) {
        throw new Error("Room not found.");
    }

    const existingOccupiedBeds = await StationBed.countDocuments({
        roomId: room._id,
        status: "OCCUPIED",
        isActive: true,
    });

    if (existingOccupiedBeds > 0) {
        throw new Error("Cannot regenerate beds because this room already has assigned workers.");
    }

    await StationBed.deleteMany({ roomId: room._id });
    await StationStorageUnit.deleteMany({ roomId: room._id });

    const bunkCount = Math.max(Number(totalBunks || 3), 1);
    const perBunk = Math.max(Number(bedsPerBunk || 2), 1);

    for (let bunkNo = 1; bunkNo <= bunkCount; bunkNo += 1) {
        for (let bedIndex = 1; bedIndex <= perBunk; bedIndex += 1) {
            const bedLevel = bedIndex === 1 ? "LOWER" : "UPPER";
            const levelCode = bedLevel === "LOWER" ? "L" : "U";

            const bedCode = `${room.roomCode}-B${bunkNo}${levelCode}`;
            const storageCode = `${room.roomCode}-W${bunkNo}${levelCode}`;

            const bed = await StationBed.create({
                stationId: room.stationId,
                roomId: room._id,
                stationKey: room.stationKey,
                roomCode: room.roomCode,
                bedCode,
                bunkNo,
                bedLevel,
                displayLabel: `Bunk ${bunkNo} ${bedLevel === "LOWER" ? "Lower" : "Upper"}`,
                assignedWorkerId: null,
                status: "AVAILABLE",
                isActive: true,
            });

            await StationStorageUnit.create({
                stationId: room.stationId,
                roomId: room._id,
                bedId: bed._id,
                stationKey: room.stationKey,
                roomCode: room.roomCode,
                storageCode,
                displayLabel: `Locker ${bunkNo}${levelCode}`,
                assignedWorkerId: null,
                status: "AVAILABLE",
                isActive: true,
            });
        }
    }

    const totalBeds = bunkCount * perBunk;

    room.totalBunks = bunkCount;
    room.totalBeds = totalBeds;
    room.occupiedBeds = 0;
    room.availableBeds = totalBeds;
    await room.save();

    const station = await WarkrStation.findById(room.stationId);

    if (station) {
        const rooms = await StationRoom.find({
            stationId: station._id,
            isActive: true,
        });

        const beds = await StationBed.find({
            stationId: station._id,
            isActive: true,
        });

        station.totalRooms = rooms.length;
        station.totalBeds = beds.length;
        station.occupiedBeds = beds.filter((bed) => bed.status === "OCCUPIED").length;
        station.availableBeds = beds.filter((bed) => bed.status === "AVAILABLE").length;
        station.maintenanceBeds = beds.filter((bed) => bed.status === "MAINTENANCE").length;

        await station.save();
    }

    return getRoomLayout(room._id);
}

const OPS_STAFF_ROLES = [
    "WORKER_STATION_MANAGER",
    "LABOUR_INCHARGE",
    "TRANSPORT_DRIVER",
    "SITE_SUPERVISOR",
    "SITE_ENGINEER",
];

function normalizeObjectId(value) {
    return mongoose.Types.ObjectId.isValid(String(value || ""))
        ? new mongoose.Types.ObjectId(String(value))
        : null;
}

function mapStaffMember(staff, { isPrimary = false } = {}) {
    if (!staff?._id) return null;

    return {
        staffId: staff._id,
        name: staff.name || "",
        mobile: staff.mobile || "",
        role: staff.role || "",
        isPrimary: Boolean(isPrimary),
        isActive: staff.isActive !== false,
        assignedAt: new Date(),
    };
}

async function hydrateStaffMembers(items = [], allowedRoles = []) {
    const normalizedItems = Array.isArray(items) ? items : [];
    const ids = normalizedItems
        .map((item) => normalizeObjectId(item?.staffId || item?._id || item?.id))
        .filter(Boolean);

    if (!ids.length) return [];

    const staffList = await Staff.find({
        _id: { $in: ids },
        isActive: true,
        ...(allowedRoles.length ? { role: { $in: allowedRoles } } : {}),
    })
        .select("_id name mobile role isActive")
        .lean();

    const staffMap = new Map(staffList.map((staff) => [String(staff._id), staff]));

    return normalizedItems
        .map((item) => {
            const id = String(item?.staffId || item?._id || item?.id || "");
            const staff = staffMap.get(id);
            if (!staff) return null;
            return mapStaffMember(staff, { isPrimary: item?.isPrimary });
        })
        .filter(Boolean);
}

async function hydrateVehicles(items = []) {
    const vehicleItems = Array.isArray(items) ? items : [];
    const driverIds = vehicleItems
        .map((item) => normalizeObjectId(item?.driverStaffId || item?.driverId))
        .filter(Boolean);

    let driverMap = new Map();

    if (driverIds.length) {
        const drivers = await Staff.find({
            _id: { $in: driverIds },
            isActive: true,
            role: "TRANSPORT_DRIVER",
        })
            .select("_id name mobile role")
            .lean();

        driverMap = new Map(drivers.map((driver) => [String(driver._id), driver]));
    }

    return vehicleItems
        .map((item) => {
            const driverId = normalizeObjectId(item?.driverStaffId || item?.driverId);
            const driver = driverId ? driverMap.get(String(driverId)) : null;

            return {
                vehicleNumber: String(item?.vehicleNumber || "").trim().toUpperCase(),
                vehicleType: String(item?.vehicleType || "BUS").trim().toUpperCase(),
                capacity: Math.max(Number(item?.capacity || 0), 0),
                driverStaffId: driver?._id || null,
                driverName: driver?.name || String(item?.driverName || "").trim(),
                driverMobile: driver?.mobile || String(item?.driverMobile || "").trim(),
                isActive: item?.isActive !== false,
                notes: String(item?.notes || "").trim(),
            };
        })
        .filter((item) => item.vehicleNumber);
}

function stationOpsPayload(station) {
    return {
        stationId: station._id,
        stationKey: station.stationKey,
        stationName: station.name,
        stationManagers: station.stationManagers || [],
        labourIncharges: station.labourIncharges || [],
        drivers: station.drivers || [],
        vehicles: station.vehicles || [],
    };
}

export async function getOpsStaff({ role = "" } = {}) {
    const finalRole = String(role || "").trim().toUpperCase();

    return Staff.find({
        isActive: true,
        role: finalRole && OPS_STAFF_ROLES.includes(finalRole)
            ? finalRole
            : { $in: OPS_STAFF_ROLES },
    })
        .select("_id name mobile role employeeCode operationProfile")
        .sort({ role: 1, name: 1 })
        .lean();
}

export async function getStationOpsTeam(stationId) {
    const station = await WarkrStation.findById(stationId).lean();

    if (!station) {
        throw new Error("Station not found.");
    }

    return stationOpsPayload(station);
}

export async function updateStationOpsTeam(stationId, payload = {}) {
    const station = await WarkrStation.findById(stationId);

    if (!station) {
        throw new Error("Station not found.");
    }

    const [stationManagers, labourIncharges, drivers, vehicles] = await Promise.all([
        hydrateStaffMembers(payload.stationManagers, ["WORKER_STATION_MANAGER"]),
        hydrateStaffMembers(payload.labourIncharges, ["LABOUR_INCHARGE"]),
        hydrateStaffMembers(payload.drivers, ["TRANSPORT_DRIVER"]),
        hydrateVehicles(payload.vehicles),
    ]);

    station.stationManagers = stationManagers;
    station.labourIncharges = labourIncharges;
    station.drivers = drivers;
    station.vehicles = vehicles;

    await station.save();

    return stationOpsPayload(station.toObject());
}

export async function patchStationOpsTeam(stationId, payload = {}) {
    const station = await WarkrStation.findById(stationId);

    if (!station) {
        throw new Error("Station not found.");
    }

    const updatePayload = {
        stationManagers: payload.stationManagers ?? station.stationManagers,
        labourIncharges: payload.labourIncharges ?? station.labourIncharges,
        drivers: payload.drivers ?? station.drivers,
        vehicles: payload.vehicles ?? station.vehicles,
    };

    return updateStationOpsTeam(stationId, updatePayload);
}
