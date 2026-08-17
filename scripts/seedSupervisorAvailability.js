import mongoose from "mongoose";
import dotenv from "dotenv";
import SupervisorAvailabilityRule from "../models/workOrder/SupervisorAvailabilityRule.js";
import Staff from "../models/Staff.js";

dotenv.config();

const MONGO_URI = process.env.MONGO_URI || process.env.MONGODB_URI;

async function seedSupervisorAvailability() {
    await mongoose.connect(MONGO_URI);

    const supervisors = await Staff.find({
        role: { $in: ["SUPERVISOR", "SITE_SUPERVISOR", "SITE_ENGINEER"] },
        isActive: true,
    }).lean();

    for (const supervisor of supervisors) {
        await SupervisorAvailabilityRule.findOneAndUpdate(
            { supervisorId: supervisor._id },
            {
                supervisorId: supervisor._id,
                isActive: true,
                workingDays: [1, 2, 3, 4, 5, 6],
                workingHours: {
                    start: "09:00",
                    end: "18:00",
                },
                slotDurationMinutes: 120,
                bufferMinutes: 30,
                maxTasksPerDay: 4,
                maxTasksPerSlot: 1,
                maxTravelRadiusKm: 20,
                serviceCategoryIds: [],
                blockedDates: [],
                leaveRanges: [],
                baseLocation: {
                    latitude: supervisor.location?.latitude || null,
                    longitude: supervisor.location?.longitude || null,
                    address: supervisor.location?.address || "",
                },
                priority: 0,
            },
            { upsert: true, new: true }
        );
    }

    await mongoose.disconnect();

    console.log("Supervisor availability seeded");
}

seedSupervisorAvailability().catch(async (error) => {
    console.error(error);
    await mongoose.disconnect();
    process.exit(1);
});