import dotenv from "dotenv";
import mongoose from "mongoose";

import VendorUser from "../models/VendorUsers.js";
import WarkrStation from "../models/station/WarkrStation.js";
import StationRoom from "../models/station/StationRoom.js";
import StationBed from "../models/station/StationBed.js";
import StationStorageUnit from "../models/station/StationStorageUnit.js";
import WorkerStationAssignment from "../models/station/WorkerStationAssignment.js";

dotenv.config();

const MONGO_URI =
    process.env.MONGO_URI ||
    process.env.MONGODB_URI ||
    process.env.DB_URL;

const STATION = {
    stationKey: "BAVDHAN",
    name: "Bavdhan Warkr Station",
    cityKey: "PUNE",
    area: "Bavdhan",
    city: "Pune",
    serviceAreas: ["BAVDHAN", "BANER", "KOTHRUD", "WARJE", "HINJEWADI", "WAKAD", "PUNE"],
    totalRooms: 10,
    bedsPerRoom: 6,
    bunksPerRoom: 3,
};

function getBedLevel(index) {
    return index % 2 === 1 ? "LOWER" : "UPPER";
}

function getBunkNo(index) {
    return Math.ceil(index / 2);
}

async function recalculateCounts(stationId) {
    const rooms = await StationRoom.find({ stationId, isActive: true });

    for (const room of rooms) {
        const beds = await StationBed.find({ roomId: room._id, isActive: true });

        const occupiedBeds = beds.filter((bed) => bed.status === "OCCUPIED").length;
        const maintenanceBeds = beds.filter((bed) => bed.status === "MAINTENANCE").length;
        const availableBeds = beds.filter((bed) => bed.status === "AVAILABLE").length;

        room.occupiedBeds = occupiedBeds;
        room.availableBeds = availableBeds;
        room.totalBeds = beds.length;
        await room.save();

        await StationStorageUnit.updateMany(
            { roomId: room._id, bedId: null },
            { $set: { status: "AVAILABLE" } }
        );
    }

    const allBeds = await StationBed.find({ stationId, isActive: true });

    const occupiedBeds = allBeds.filter((bed) => bed.status === "OCCUPIED").length;
    const availableBeds = allBeds.filter((bed) => bed.status === "AVAILABLE").length;
    const maintenanceBeds = allBeds.filter((bed) => bed.status === "MAINTENANCE").length;

    await WarkrStation.findByIdAndUpdate(stationId, {
        $set: {
            totalRooms: rooms.length,
            totalBeds: allBeds.length,
            occupiedBeds,
            availableBeds,
            maintenanceBeds,
        },
    });
}

async function seedStationStructure() {
    const station = await WarkrStation.findOneAndUpdate(
        { stationKey: STATION.stationKey },
        {
            $set: {
                stationKey: STATION.stationKey,
                name: STATION.name,
                location: {
                    address: "Bavdhan Warkr Station, Pune",
                    area: STATION.area,
                    city: STATION.city,
                    cityKey: STATION.cityKey,
                    latitude: null,
                    longitude: null,
                },
                serviceAreas: STATION.serviceAreas,
                status: "ACTIVE",
                isActive: true,
            },
        },
        { upsert: true, new: true, runValidators: true }
    );

    for (let roomNo = 1; roomNo <= STATION.totalRooms; roomNo += 1) {
        const roomCode = `${STATION.stationKey}-R${String(roomNo).padStart(2, "0")}`;

        const room = await StationRoom.findOneAndUpdate(
            {
                stationId: station._id,
                roomNo,
            },
            {
                $set: {
                    stationId: station._id,
                    stationKey: STATION.stationKey,
                    roomNo,
                    roomCode,
                    roomName: `Room ${roomNo}`,
                    floorNo: roomNo <= 5 ? 1 : 2,
                    totalBunks: STATION.bunksPerRoom,
                    totalBeds: STATION.bedsPerRoom,
                    layoutType: "BUNK_3X2",
                    status: "ACTIVE",
                    isActive: true,
                },
            },
            { upsert: true, new: true, runValidators: true }
        );

        for (let bedIndex = 1; bedIndex <= STATION.bedsPerRoom; bedIndex += 1) {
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
                    $setOnInsert: {
                        assignedWorkerId: null,
                    },
                    $set: {
                        stationId: station._id,
                        roomId: room._id,
                        stationKey: STATION.stationKey,
                        roomCode,
                        bedCode,
                        bunkNo,
                        bedLevel,
                        displayLabel: `Bunk ${bunkNo} ${bedLevel === "LOWER" ? "Lower" : "Upper"}`,
                        isActive: true,
                    },
                    $setOnInsert: {
                        status: "AVAILABLE",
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
                    $setOnInsert: {
                        assignedWorkerId: null,
                        status: "AVAILABLE",
                    },
                    $set: {
                        stationId: station._id,
                        roomId: room._id,
                        bedId: bed._id,
                        stationKey: STATION.stationKey,
                        roomCode,
                        storageCode,
                        displayLabel: `Wardrobe ${bunkNo}${levelCode}`,
                        isActive: true,
                    },
                },
                { upsert: true, new: true, runValidators: true }
            );
        }
    }

    await recalculateCounts(station._id);

    return station;
}

async function clearExistingAssignments(station) {
    const activeAssignments = await WorkerStationAssignment.find({
        stationId: station._id,
        isActive: true,
    });

    const workerIds = activeAssignments.map((item) => item.workerId);

    await WorkerStationAssignment.updateMany(
        { stationId: station._id, isActive: true },
        {
            $set: {
                isActive: false,
                status: "RELEASED",
                releasedAt: new Date(),
            },
        }
    );

    await StationBed.updateMany(
        { stationId: station._id },
        {
            $set: {
                status: "AVAILABLE",
                assignedWorkerId: null,
            },
        }
    );

    await StationStorageUnit.updateMany(
        { stationId: station._id },
        {
            $set: {
                status: "AVAILABLE",
                assignedWorkerId: null,
            },
        }
    );

    if (workerIds.length) {
        await VendorUser.updateMany(
            { _id: { $in: workerIds } },
            {
                $set: {
                    stationAssignment: {
                        stationId: null,
                        stationKey: "",
                        roomId: null,
                        roomCode: "",
                        bedId: null,
                        bedCode: "",
                        storageUnitId: null,
                        storageCode: "",
                        assignedAt: null,
                    },
                },
            }
        );
    }
}

async function assignWorkersToBeds(station) {
    const workers = await VendorUser.find({
        role: "WORKER",
        isActive: true,
        approvalStatus: "APPROVED",
        onboardingStep: "DONE",
    })
        .sort({ createdAt: 1 })
        .limit(50);

    const beds = await StationBed.find({
        stationId: station._id,
        status: "AVAILABLE",
        isActive: true,
    }).sort({ roomCode: 1, bunkNo: 1, bedLevel: 1 });

    let assignedCount = 0;

    for (const worker of workers) {
        const bed = beds[assignedCount];
        if (!bed) break;

        const storageUnit = await StationStorageUnit.findOne({
            bedId: bed._id,
            status: "AVAILABLE",
            isActive: true,
        });

        if (!storageUnit) continue;

        const room = await StationRoom.findById(bed.roomId);

        const assignment = await WorkerStationAssignment.create({
            workerId: worker._id,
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
        });

        bed.status = "OCCUPIED";
        bed.assignedWorkerId = worker._id;
        await bed.save();

        storageUnit.status = "OCCUPIED";
        storageUnit.assignedWorkerId = worker._id;
        await storageUnit.save();

        worker.stationAssignment = {
            stationId: station._id,
            stationKey: station.stationKey,
            roomId: room._id,
            roomCode: room.roomCode,
            bedId: bed._id,
            bedCode: bed.bedCode,
            storageUnitId: storageUnit._id,
            storageCode: storageUnit.storageCode,
            assignedAt: assignment.assignedAt,
        };

        worker.stationKey = station.stationKey;
        worker.warkrStationKey = station.stationKey;

        await worker.save();

        assignedCount += 1;
    }

    await recalculateCounts(station._id);

    return assignedCount;
}

async function run() {
    try {
        if (!MONGO_URI) {
            throw new Error("MongoDB URI missing. Check MONGO_URI / MONGODB_URI / DB_URL.");
        }

        await mongoose.connect(MONGO_URI);
        console.log("Connected to MongoDB");

        const station = await seedStationStructure();
        console.log("Bavdhan station structure created.");

        await clearExistingAssignments(station);
        console.log("Old Bavdhan station assignments cleared.");

        const assignedCount = await assignWorkersToBeds(station);
        console.log(`Assigned ${assignedCount} workers to Bavdhan beds + wardrobes.`);

        const refreshedStation = await WarkrStation.findById(station._id).lean();

        console.log({
            station: refreshedStation.name,
            totalRooms: refreshedStation.totalRooms,
            totalBeds: refreshedStation.totalBeds,
            occupiedBeds: refreshedStation.occupiedBeds,
            availableBeds: refreshedStation.availableBeds,
            maintenanceBeds: refreshedStation.maintenanceBeds,
        });

        await mongoose.disconnect();
        process.exit(0);
    } catch (error) {
        console.error("Seed failed:", error);
        await mongoose.disconnect();
        process.exit(1);
    }
}

run();