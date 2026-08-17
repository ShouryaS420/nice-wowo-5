import dotenv from "dotenv";
import mongoose from "mongoose";
import WorkerRequirementTemplate from "../models/intelligence/WorkerRequirementTemplate.js";

dotenv.config();

const MONGO_URI =
    process.env.MONGO_URI ||
    process.env.MONGODB_URI ||
    process.env.DB_URL;

const templates = [
    {
        packageType: "SHUTTERING",
        tradeKey: "SHUTTERING",
        title: "Shuttering Worker Requirement",
        roles: [
            {
                roleKey: "SHUTTERING_CARPENTER",
                roleName: "Shuttering Carpenter",
                tradeKey: "SHUTTERING",
                ratioType: "PER_QUANTITY",
                workersPerUnit: 1,
                unitSize: 350,
                minWorkers: 2,
                maxWorkers: 20,
                priority: "MANDATORY",
            },
            {
                roleKey: "HELPER",
                roleName: "Helper",
                tradeKey: "HELPER",
                ratioType: "PER_QUANTITY",
                workersPerUnit: 1,
                unitSize: 700,
                minWorkers: 1,
                maxWorkers: 15,
                priority: "MANDATORY",
            },
        ],
    },
    {
        packageType: "BAR_BENDING",
        tradeKey: "BAR_BENDING",
        title: "Bar Bending Worker Requirement",
        roles: [
            {
                roleKey: "BAR_BENDER",
                roleName: "Bar Bender",
                tradeKey: "BAR_BENDING",
                ratioType: "PER_QUANTITY",
                workersPerUnit: 1,
                unitSize: 450,
                minWorkers: 2,
                maxWorkers: 20,
                priority: "MANDATORY",
            },
            {
                roleKey: "HELPER",
                roleName: "Helper",
                tradeKey: "HELPER",
                ratioType: "PER_QUANTITY",
                workersPerUnit: 1,
                unitSize: 900,
                minWorkers: 1,
                maxWorkers: 12,
                priority: "OPTIONAL",
            },
        ],
    },
    {
        packageType: "DESHUTTERING",
        tradeKey: "DESHUTTERING",
        title: "De-shuttering Worker Requirement",
        roles: [
            {
                roleKey: "DESHUTTERING_WORKER",
                roleName: "De-shuttering Worker",
                tradeKey: "DESHUTTERING",
                ratioType: "PER_QUANTITY",
                workersPerUnit: 1,
                unitSize: 700,
                minWorkers: 2,
                maxWorkers: 15,
                priority: "MANDATORY",
            },
        ],
    },
    {
        packageType: "CONCRETE",
        tradeKey: "CONCRETE",
        title: "Concrete Worker Requirement",
        roles: [
            {
                roleKey: "CONCRETE_WORKER",
                roleName: "Concrete Worker",
                tradeKey: "CONCRETE",
                ratioType: "PER_QUANTITY",
                workersPerUnit: 1,
                unitSize: 350,
                minWorkers: 3,
                maxWorkers: 25,
                priority: "MANDATORY",
            },
            {
                roleKey: "HELPER",
                roleName: "Helper",
                tradeKey: "HELPER",
                ratioType: "PER_QUANTITY",
                workersPerUnit: 1,
                unitSize: 700,
                minWorkers: 2,
                maxWorkers: 15,
                priority: "MANDATORY",
            },
        ],
    },

    {
        packageType: "TILING",
        tradeKey: "TILING",
        title: "Tiling Worker Requirement",
        roles: [
            {
                roleKey: "TILE_MASON",
                roleName: "Tile Mason",
                tradeKey: "TILING",
                ratioType: "PER_QUANTITY",
                workersPerUnit: 1,
                unitSize: 250,
                minWorkers: 1,
                maxWorkers: 20,
                priority: "MANDATORY",
            },
            {
                roleKey: "HELPER",
                roleName: "Helper",
                tradeKey: "HELPER",
                ratioType: "PER_QUANTITY",
                workersPerUnit: 1,
                unitSize: 500,
                minWorkers: 1,
                maxWorkers: 12,
                priority: "OPTIONAL",
            },
        ],
    },
    {
        packageType: "WATERPROOFING",
        tradeKey: "WATERPROOFING",
        title: "Waterproofing Worker Requirement",
        roles: [
            {
                roleKey: "WATERPROOFING_WORKER",
                roleName: "Waterproofing Worker",
                tradeKey: "WATERPROOFING",
                ratioType: "PER_QUANTITY",
                workersPerUnit: 1,
                unitSize: 350,
                minWorkers: 1,
                maxWorkers: 12,
                priority: "MANDATORY",
            },
        ],
    },
    {
        packageType: "FALSE_CEILING",
        tradeKey: "FALSE_CEILING",
        title: "False Ceiling Worker Requirement",
        roles: [
            {
                roleKey: "FALSE_CEILING_WORKER",
                roleName: "False Ceiling Worker",
                tradeKey: "FALSE_CEILING",
                ratioType: "PER_QUANTITY",
                workersPerUnit: 1,
                unitSize: 250,
                minWorkers: 1,
                maxWorkers: 15,
                priority: "MANDATORY",
            },
        ],
    },
    {
        packageType: "MASONRY",
        tradeKey: "MASONRY",
        title: "Masonry Worker Requirement",
        roles: [
            {
                roleKey: "MASON",
                roleName: "Mason",
                tradeKey: "MASONRY",
                ratioType: "PER_QUANTITY",
                workersPerUnit: 1,
                unitSize: 350,
                minWorkers: 1,
                maxWorkers: 25,
                priority: "MANDATORY",
            },
            {
                roleKey: "HELPER",
                roleName: "Helper",
                tradeKey: "HELPER",
                ratioType: "PER_QUANTITY",
                workersPerUnit: 1,
                unitSize: 700,
                minWorkers: 1,
                maxWorkers: 20,
                priority: "OPTIONAL",
            },
        ],
    },
    {
        packageType: "ELECTRICAL",
        tradeKey: "ELECTRICAL",
        title: "Electrical Worker Requirement",
        roles: [
            {
                roleKey: "ELECTRICIAN",
                roleName: "Electrician",
                tradeKey: "ELECTRICAL",
                ratioType: "PER_QUANTITY",
                workersPerUnit: 1,
                unitSize: 80,
                minWorkers: 1,
                maxWorkers: 12,
                priority: "MANDATORY",
            },
            {
                roleKey: "HELPER",
                roleName: "Electrical Helper",
                tradeKey: "HELPER",
                ratioType: "PER_QUANTITY",
                workersPerUnit: 1,
                unitSize: 160,
                minWorkers: 1,
                maxWorkers: 8,
                priority: "OPTIONAL",
            },
        ],
    },
    {
        packageType: "PLUMBING",
        tradeKey: "PLUMBING",
        title: "Plumbing Worker Requirement",
        roles: [
            {
                roleKey: "PLUMBER",
                roleName: "Plumber",
                tradeKey: "PLUMBING",
                ratioType: "PER_QUANTITY",
                workersPerUnit: 1,
                unitSize: 30,
                minWorkers: 1,
                maxWorkers: 12,
                priority: "MANDATORY",
            },
            {
                roleKey: "HELPER",
                roleName: "Plumbing Helper",
                tradeKey: "HELPER",
                ratioType: "PER_QUANTITY",
                workersPerUnit: 1,
                unitSize: 60,
                minWorkers: 1,
                maxWorkers: 8,
                priority: "OPTIONAL",
            },
        ],
    },
    {
        packageType: "PAINTING",
        tradeKey: "PAINTING",
        title: "Painting Worker Requirement",
        roles: [
            {
                roleKey: "PAINTER",
                roleName: "Painter",
                tradeKey: "PAINTING",
                ratioType: "PER_QUANTITY",
                workersPerUnit: 1,
                unitSize: 500,
                minWorkers: 1,
                maxWorkers: 20,
                priority: "MANDATORY",
            },
            {
                roleKey: "HELPER",
                roleName: "Painting Helper",
                tradeKey: "HELPER",
                ratioType: "PER_QUANTITY",
                workersPerUnit: 1,
                unitSize: 1000,
                minWorkers: 1,
                maxWorkers: 10,
                priority: "OPTIONAL",
            },
        ],
    },
    {
        packageType: "HELPER",
        tradeKey: "HELPER",
        title: "Helper Worker Requirement",
        roles: [
            {
                roleKey: "GENERAL_HELPER",
                roleName: "General Helper",
                tradeKey: "HELPER",
                ratioType: "FIXED",
                workersPerUnit: 2,
                unitSize: 1,
                minWorkers: 1,
                maxWorkers: 50,
                priority: "MANDATORY",
            },
        ],
    },
];

async function run() {
    if (!MONGO_URI) {
        throw new Error("MongoDB URI missing.");
    }

    await mongoose.connect(MONGO_URI);
    console.log("Connected to MongoDB");

    for (const template of templates) {
        await WorkerRequirementTemplate.findOneAndUpdate(
            { packageType: template.packageType },
            { $set: { ...template, isActive: true } },
            { upsert: true, new: true, runValidators: true }
        );
    }

    console.log(`Seeded/updated ${templates.length} worker requirement templates`);

    await mongoose.disconnect();
    process.exit(0);
}

run().catch(async (error) => {
    console.error("Seed failed:", error);
    await mongoose.disconnect();
    process.exit(1);
});