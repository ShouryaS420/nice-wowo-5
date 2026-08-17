import dotenv from "dotenv";
import mongoose from "mongoose";

import VendorUser from "../models/VendorUsers.js";
import { syncWorkerStationCapacity } from "../services/station/stationCapacitySync.service.js";

dotenv.config();

const MONGO_URI =
    process.env.MONGO_URI ||
    process.env.MONGODB_URI ||
    process.env.DB_URL;

async function run() {
    if (!MONGO_URI) {
        throw new Error("MongoDB URI missing.");
    }

    await mongoose.connect(MONGO_URI);

    const workers = await VendorUser.find({
        role: "WORKER",
        approvalStatus: "APPROVED",
        onboardingStep: "DONE",
    });

    let synced = 0;

    for (const worker of workers) {
        await syncWorkerStationCapacity(worker);
        synced += 1;
    }

    console.log(`Synced station capacity for ${synced} workers.`);

    await mongoose.disconnect();
    process.exit(0);
}

run().catch(async (error) => {
    console.error(error);
    await mongoose.disconnect();
    process.exit(1);
});