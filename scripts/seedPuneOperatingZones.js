import mongoose from "mongoose";
import dotenv from "dotenv";
import OperatingZone from "../models/OperatingZone.js";

dotenv.config();

const zones = [
    {
        city: "Pune",
        name: "West Pune",
        code: "PUNE_WEST",
        description: "Baner, Balewadi, Wakad, Hinjewadi, Mahalunge, Bavdhan zone.",
        areaTags: ["Baner", "Balewadi", "Wakad", "Hinjewadi", "Mahalunge", "Bavdhan", "Pashan"],
        priority: 1,
        polygon: {
            type: "Polygon",
            coordinates: [[
                [73.6750, 18.6750],
                [73.7350, 18.6900],
                [73.8100, 18.6550],
                [73.8650, 18.6200],
                [73.8500, 18.5650],
                [73.8100, 18.5200],
                [73.7350, 18.5000],
                [73.6850, 18.5450],
                [73.6750, 18.6750],
            ]],
        },
    },
    {
        city: "Pune",
        name: "Central Pune",
        code: "PUNE_CENTRAL",
        description: "Shivajinagar, Aundh, Kothrud, Deccan, FC Road, JM Road zone.",
        areaTags: ["Shivajinagar", "Aundh", "Kothrud", "Deccan", "FC Road", "JM Road", "Karve Nagar"],
        priority: 2,
        polygon: {
            type: "Polygon",
            coordinates: [[
                [73.7850, 18.5950],
                [73.8600, 18.6100],
                [73.9250, 18.5650],
                [73.9300, 18.5100],
                [73.8900, 18.4650],
                [73.8200, 18.4550],
                [73.7700, 18.5000],
                [73.7600, 18.5550],
                [73.7850, 18.5950],
            ]],
        },
    },
    {
        city: "Pune",
        name: "East Pune",
        code: "PUNE_EAST",
        description: "Kharadi, Viman Nagar, Wagholi, Yerwada, Lohegaon zone.",
        areaTags: ["Kharadi", "Viman Nagar", "Wagholi", "Yerwada", "Lohegaon", "Kalyani Nagar"],
        priority: 3,
        polygon: {
            type: "Polygon",
            coordinates: [[
                [73.8750, 18.6600],
                [73.9650, 18.6750],
                [74.0700, 18.6200],
                [74.0950, 18.5450],
                [74.0400, 18.4850],
                [73.9650, 18.4550],
                [73.8950, 18.4850],
                [73.8550, 18.5600],
                [73.8750, 18.6600],
            ]],
        },
    },
    {
        city: "Pune",
        name: "South Pune",
        code: "PUNE_SOUTH",
        description: "Hadapsar, Magarpatta, Kondhwa, Undri, NIBM, Wanowrie zone.",
        areaTags: ["Hadapsar", "Magarpatta", "Kondhwa", "Undri", "NIBM", "Wanowrie", "Bibwewadi"],
        priority: 4,
        polygon: {
            type: "Polygon",
            coordinates: [[
                [73.7800, 18.5050],
                [73.8750, 18.5250],
                [73.9950, 18.4850],
                [74.0250, 18.4050],
                [73.9700, 18.3400],
                [73.8750, 18.3150],
                [73.7900, 18.3550],
                [73.7550, 18.4350],
                [73.7800, 18.5050],
            ]],
        },
    },
    {
        city: "Pune",
        name: "North Pune / PCMC",
        code: "PUNE_NORTH_PCMC",
        description: "Pimple Saudagar, Chinchwad, Pimpri, Moshi, Ravet, PCMC zone.",
        areaTags: ["Pimple Saudagar", "Pimple Nilakh", "Chinchwad", "Pimpri", "Moshi", "Ravet", "Nigdi"],
        priority: 5,
        polygon: {
            type: "Polygon",
            coordinates: [[
                [73.6800, 18.7650],
                [73.7800, 18.7900],
                [73.9000, 18.7550],
                [73.9500, 18.6750],
                [73.9150, 18.6100],
                [73.8200, 18.5850],
                [73.7200, 18.6100],
                [73.6650, 18.6900],
                [73.6800, 18.7650],
            ]],
        },
    },
];

const calculateCenter = (coordinates) => {
    const ring = coordinates?.[0] || [];

    const total = ring.reduce(
        (acc, point) => {
            acc.longitude += Number(point[0]);
            acc.latitude += Number(point[1]);
            return acc;
        },
        { latitude: 0, longitude: 0 }
    );

    return {
        latitude: total.latitude / ring.length,
        longitude: total.longitude / ring.length,
    };
};

const run = async () => {
    try {
        const mongoUri =
            process.env.MONGO_URI ||
            process.env.MONGODB_URI ||
            process.env.DB_URI;

        if (!mongoUri) {
            throw new Error("MongoDB URI missing in environment.");
        }

        await mongoose.connect(mongoUri);

        console.log("MongoDB connected");

        for (const zoneInput of zones) {
            const center = calculateCenter(zoneInput.polygon.coordinates);

            const zone = await OperatingZone.findOneAndUpdate(
                { code: zoneInput.code },
                {
                    ...zoneInput,
                    center,
                    isActive: true,
                },
                {
                    upsert: true,
                    new: true,
                    setDefaultsOnInsert: true,
                }
            );

            console.log(`Seeded zone: ${zone.name} (${zone.code})`);
        }

        console.log("Pune operating zones seeded successfully.");
        process.exit(0);
    } catch (error) {
        console.error("Seed Pune zones error:", error);
        process.exit(1);
    }
};

run();