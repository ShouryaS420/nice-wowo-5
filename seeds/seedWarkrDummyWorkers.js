import dotenv from "dotenv";
import mongoose from "mongoose";
import VendorUsers from "../models/VendorUsers.js";
// import VendorUsers from "../models/vendor/VendorUsers.js";

dotenv.config();

const MONGO_URI =
    process.env.MONGO_URI ||
    process.env.MONGODB_URI ||
    process.env.DB_URL;

if (!MONGO_URI) {
    console.error("MongoDB URI missing. Check .env file.");
    process.exit(1);
}

const now = new Date();

const departments = [
    {
        department: "RCC",
        count: 10,
        skills: ["shuttering", "bar_bending", "concrete_pour", "vibrator_operator", "slab_work"],
        rate: 1000,
    },
    {
        department: "MASONRY",
        count: 7,
        skills: ["brickwork", "blockwork", "plastering", "pcc_bed"],
        rate: 850,
    },
    {
        department: "PLUMBING",
        count: 5,
        skills: ["pipeline_layout", "bathroom_fittings", "cpvc_work", "upvc_drainage"],
        rate: 850,
    },
    {
        department: "ELECTRICAL",
        count: 5,
        skills: ["concealed_wiring", "db_installation", "conduit_work", "switch_socket_fixing"],
        rate: 850,
    },
    {
        department: "TILING",
        count: 5,
        skills: ["floor_tiling", "wall_tiling", "tile_grouting", "stone_work"],
        rate: 900,
    },
    {
        department: "PAINTING",
        count: 5,
        skills: ["putty", "primer", "painting", "texture_paint"],
        rate: 800,
    },
    {
        department: "INTERIOR",
        count: 5,
        skills: ["gypsum_work", "false_ceiling", "modular_carpenter", "panel_work"],
        rate: 950,
    },
    {
        department: "HELPER",
        count: 8,
        skills: ["helper", "material_handling", "cleaning", "loading_unloading"],
        rate: 650,
    },
];

function buildWorker({ mobile, department, index, skills, rate }) {
    return {
        username: String(mobile),
        mobile: String(mobile),
        fullName: `${department} Worker ${index}`,
        role: "WORKER",
        isActive: true,
        approvalStatus: "APPROVED",
        onboardingStep: "DONE",
        department,
        city: "Pune",
        serviceAreas: ["PUNE", "BANER", "WAKAD", "HINJEWADI", "PCMC"],
        skills,
        skillsV2: {
            construction: {
                [skills[0]]: skills.slice(1, 3),
            },
            interior:
                department === "INTERIOR"
                    ? {
                        [skills[0]]: skills.slice(1, 3),
                    }
                    : {},
        },
        skillsDomains: department === "INTERIOR" ? ["construction", "interior"] : ["construction"],
        skillCategory:
            department === "HELPER"
                ? "HELPER"
                : index <= 2
                    ? "SEMISKILLED"
                    : index <= 4
                        ? "SKILLED"
                        : "EXPERT",
        skillLevel: index <= 2 ? 1 : index <= 4 ? 2 : 3,

        dailyLimit: 1,
        assignedToday: 0,
        lastAssignedAt: new Date("1970-01-01T00:00:00.000Z"),

        isRestricted: false,
        restrictionReason: "",
        assignedLocationIds: [],

        payrollEnabled: true,
        defaultShift: "C",
        payroll: {
            salaryType: "DAILY",
            monthlySalary: 0,
            perDayRate: rate,
            hourlyRate: 0,
            overtimeHourlyRate: 0,
            shiftStart: "09:30",
            shiftEnd: "18:30",
            graceMinsLate: 10,
            minHalfDayMins: 240,
            minFullDayMins: 480,
            shiftType: "SHIFT_10_18",
            lunchStart: "13:00",
            lunchEnd: "14:00",
        },

        attendancePolicy: {
            allowEmergencyCheckout: true,
            emergencyMonthlyLimit: 2,
            graceInEarlyMins: 10,
            graceInLateMins: 20,
            graceOutLateMins: 30,
            requireAssignment: true,
            requireSupervisorApprovalForEmergency: true,
        },

        profile: {
            fullName: `${department} Worker ${index}`,
            photoUrl: "",
            preferredLanguage: "en",
        },

        bank: {
            status: "NOT_ADDED",
            accountHolderName: "",
            accountNumber: "",
            ifsc: "",
            bankName: "",
            branchName: "",
            upiId: "",
            cancelledChequeUrl: "",
            failureReason: "",
        },

        kyc: {
            status: "NOT_STARTED",
            aadhaarFrontUrl: "",
            aadhaarBackUrl: "",
            panUrl: "",
            failureReason: "",
        },

        consent: {
            termsAccepted: true,
            privacyAccepted: true,
            termsVersion: "v1",
            privacyVersion: "v1",
            acceptedAt: now,
        },

        readOnly: true,
        openTask: [],
        attendanceStreakCount: 0,
        lastAttendanceBonusAwardedAt: null,
        createdAt: now,
        updatedAt: now,
        approvedAt: now,
        approvedBy: "seed-script",
    };
}

async function run() {
    try {
        await mongoose.connect(MONGO_URI);

        console.log("Connected to MongoDB");

        await VendorUsers.deleteMany({
            username: /^900001/,
            role: "WORKER",
        });

        const workers = [];
        let mobile = 9000010001;

        for (const dept of departments) {
            for (let i = 1; i <= dept.count; i += 1) {
                workers.push(
                    buildWorker({
                        mobile,
                        department: dept.department,
                        index: i,
                        skills: dept.skills,
                        rate: dept.rate,
                    })
                );

                mobile += 1;
            }
        }

        await VendorUsers.insertMany(workers);

        const total = await VendorUsers.countDocuments({
            role: "WORKER",
            isActive: true,
            approvalStatus: "APPROVED",
            onboardingStep: "DONE",
        });

        console.log(`Seeded ${workers.length} dummy Warkr workers.`);
        console.log(`Total active approved workers: ${total}`);

        await mongoose.disconnect();
        process.exit(0);
    } catch (error) {
        console.error("Seed failed:", error);
        await mongoose.disconnect();
        process.exit(1);
    }
}

run();