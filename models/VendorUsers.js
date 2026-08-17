// /models/VendorUsers.js
import mongoose from 'mongoose';
import jwt from "jsonwebtoken";
const { Schema } = mongoose;


const workerCapabilitySchema = new Schema({
    categoryId: {
        type: Schema.Types.ObjectId,
        ref: "work-categories",
        required: true,
        index: true,
    },
    categorySlug: { type: String, trim: true, lowercase: true, required: true, index: true },
    categoryName: { type: String, trim: true, default: "" },

    workTypeIds: [{ type: Schema.Types.ObjectId, ref: "work-types" }],
    workTypeSlugs: [{ type: String, trim: true, lowercase: true }],
    workTypeNames: [{ type: String, trim: true }],

    roleKey: { type: String, trim: true, uppercase: true, required: true, index: true },
    roleName: { type: String, trim: true, default: "" },
    workerType: {
        type: String,
        enum: ["SKILLED", "HELPER", "SUPPORT"],
        default: "SKILLED",
        index: true,
    },
    skillLevel: {
        type: String,
        enum: ["HELPER", "SEMI_SKILLED", "SKILLED", "EXPERT", "MASTER"],
        default: "HELPER",
        index: true,
    },
    experienceYears: { type: Number, min: 0, max: 60, default: 0 },

    verified: { type: Boolean, default: false, index: true },
    active: { type: Boolean, default: true, index: true },
    source: {
        type: String,
        enum: ["ADMIN", "MIGRATION", "ONBOARDING", "WORKER_REQUEST"],
        default: "ADMIN",
    },
    reviewStatus: {
        type: String,
        enum: ["VERIFIED", "PENDING_REVIEW", "CAPABILITY_REVIEW_REQUIRED", "REJECTED"],
        default: "PENDING_REVIEW",
        index: true,
    },
    confidence: {
        type: String,
        enum: ["LOW", "MEDIUM", "HIGH"],
        default: "MEDIUM",
    },
    evidence: [{ type: String, trim: true }],
    note: { type: String, trim: true, default: "" },
    verifiedAt: { type: Date, default: null },
    verifiedBy: { type: Schema.Types.ObjectId, default: null },
}, { timestamps: true });

const openTask = new Schema({
    taskName: { type: String, default: "" },
    taskStages: [{
        stageName: { type: String, default: "" },
        status: { type: String, default: "" },
    }]
}, { timestamps: true });

const vendorUserSchema = new Schema({
    userId: { type: String, },
    username: { type: String, },
    fullName: { type: String, default: "" },
    // Tenant / Project scope for attendance locations (required for nearest search security)
    projectId: { type: String, index: true },
    email: { type: String, },
    mobile: { type: String, },
    role: { type: String, default: "" },
    // Whether the vendor is eligible for auto-assignment
    isActive: { type: Boolean, default: true, index: true },

    // Soft capacity controls
    dailyLimit: { type: Number, default: 6 },       // max bookings/day
    assignedToday: { type: Number, default: 0 },    // reset nightly

    // Simple round-robin fairness
    lastAssignedAt: { type: Date, default: new Date(0), index: true },

    // Optional geography/skills for future matching
    city: String,
    serviceAreas: [String],
    department: {
        type: String,
        enum: [
            "",
            "RCC",
            "MASONRY",
            "PLUMBING",
            "ELECTRICAL",
            "TILING",
            "PAINTING",
            "INTERIOR",
            "HELPER",
            "FINISHING",
            "GENERAL"
        ],
        default: "",
        index: true,
    },
    openTask: [openTask],
    otp: String,
    otpExpiresAt: Date,

    // NEW: Attendance & Payroll controls (backward compatible)
    isRestricted: { type: Boolean, default: false },
    restrictionReason: { type: String, default: "" },

    // NEW: Multi locations allocated to this employee (office + sites)
    assignedLocationIds: [
        { type: mongoose.Schema.Types.ObjectId, ref: "AttendanceLocation" }
    ],

    // NEW: Payroll configuration (defaults are safe)
    payroll: {
        salaryType: { type: String, enum: ["MONTHLY", "DAILY", "HOURLY"], default: "MONTHLY" },

        monthlySalary: { type: Number, default: 0 },
        perDayRate: { type: Number, default: 0 },
        hourlyRate: { type: Number, default: 0 },
        overtimeHourlyRate: { type: Number, default: 0 },

        // Shift policy (configurable later from admin)
        shiftStart: { type: String, default: "09:30" },
        shiftEnd: { type: String, default: "18:30" },

        // Attendance thresholds
        minHalfDayMins: { type: Number, default: 240 }, // 4 hours
        minFullDayMins: { type: Number, default: 480 }, // 8 hours
        // ✅ Shift master (we will keep only 2 main shifts as you said)
        shiftType: { type: String, enum: ["SHIFT_07_19", "SHIFT_09_18", "SHIFT_10_18"], default: "SHIFT_09_18" },

        // ✅ lunch window
        lunchStart: { type: String, default: "13:00" },
        lunchEnd: { type: String, default: "14:00" },
    },

    attendancePolicy: {
        // ... if already exists keep yours and merge

        // ✅ check-in window control
        graceInEarlyMins: { type: Number, default: 60 },  // can check-in 10 mins early
        graceInLateMins: { type: Number, default: 60 },   // one-hour late check-in grace

        // ✅ checkout policy
        earlyCheckoutGraceMins: { type: Number, default: 10 },
        graceOutLateMins: { type: Number, default: 150 },  // can checkout 30 mins after shift end

        // ✅ emergency controls
        allowEmergencyCheckout: { type: Boolean, default: false },
        emergencyMonthlyLimit: { type: Number, default: 2 }, // optional hardening
        requireSupervisorApprovalForEmergency: { type: Boolean, default: true },

        deductionMode: { type: String, enum: ["PROPORTIONAL_MINUTES", "SLAB", "NONE"], default: "PROPORTIONAL_MINUTES" },
        overtimeMode: { type: String, enum: ["APPROVAL_REQUIRED", "AUTO", "NONE"], default: "APPROVAL_REQUIRED" },
        policyVersion: { type: String, default: "ATTENDANCE_POLICY_V2" },

        // ✅ optional: keep your existing assignment policy
        requireAssignment: { type: Boolean, default: true },
    },

    // ---- Onboarding (single source of truth) ----
    approvalStatus: {
        type: String,
        enum: ["NEW", "PENDING", "APPROVED", "REJECTED"],
        default: "NEW",
    },
    approvalNote: { type: String, default: "" },
    approvedAt: { type: Date },
    approvedBy: { type: String },

    // UI flow state
    onboardingStep: {
        type: String,
        enum: [
            "NEW",
            "HOME",
            "PROFILE",
            "SKILLS",
            "CITY",
            "SELFIE",
            "AADHAAR",
            "PAN",
            "CONSENT",
            "SUBMITTED",
            "DONE",
        ],
        default: "NEW",
    },

    // Profile data used by onboarding UI
    profile: {
        fullName: { type: String, default: "" },
        photoUrl: { type: String, default: "" }, // store uploaded URL
        preferredLanguage: { type: String, enum: ["en", "hi", "mr"], default: "en" },
    },

    // ✅ NEW: Bank Details (for payouts)
    bank: {
        status: {
            type: String,
            enum: ["NOT_ADDED", "PENDING", "VERIFIED", "FAILED"],
            default: "NOT_ADDED",
        },

        accountHolderName: { type: String, default: "" },
        accountNumber: { type: String, default: "" }, // store raw; UI will mask
        ifsc: { type: String, default: "" },
        bankName: { type: String, default: "" },
        branchName: { type: String, default: "" },

        upiId: { type: String, default: "" },

        // optional proof (later)
        cancelledChequeUrl: { type: String, default: "" },

        submittedAt: { type: Date, default: null },
        verifiedAt: { type: Date, default: null },
        failureReason: { type: String, default: "" },
    },

    skills: {
        type: [String], // store codes (e.g. "mason")
        default: [],
    },

    // ✅ V2 structured skills (domain → main → subskills)
    skillsV2: {
        construction: {
            type: Map,
            of: [String], // Map<mainKey, subKey[]>
            default: {},
        },
        interior: {
            type: Map,
            of: [String],
            default: {},
        },
    },

    // ✅ Derived helper (what domains user actually selected)
    skillsDomains: {
        type: [String],
        enum: ["construction", "interior"],
        default: [],
    },

    // Canonical source used by Execution Job automatic matching.
    // Legacy skill fields remain intact for backward compatibility.
    workCapabilities: {
        type: [workerCapabilitySchema],
        default: [],
    },
    capabilityMigration: {
        version: { type: Number, default: 0 },
        status: {
            type: String,
            enum: ["NOT_STARTED", "MIGRATED", "CAPABILITY_REVIEW_REQUIRED", "VERIFIED"],
            default: "NOT_STARTED",
            index: true,
        },
        migratedAt: { type: Date, default: null },
        reviewedAt: { type: Date, default: null },
        note: { type: String, trim: true, default: "" },
    },

    kyc: {
        status: {
            type: String,
            enum: ["NOT_STARTED", "PENDING", "VERIFIED", "FAILED"],
            default: "NOT_STARTED",
        },

        aadhaarFrontUrl: { type: String, default: "" },
        aadhaarBackUrl: { type: String, default: "" },
        panUrl: { type: String, default: "" },

        submittedAt: { type: Date },
        verifiedAt: { type: Date },
        failureReason: { type: String, default: "" },
    },

    consent: {
        termsAccepted: { type: Boolean, default: false },
        privacyAccepted: { type: Boolean, default: false },
        acceptedAt: { type: Date },
        termsVersion: { type: String, default: "v1" },
        privacyVersion: { type: String, default: "v1" },
    },

    readOnly: { type: Boolean, default: false },

    // Worker skill ladder profile (engine)
    skillCategory: {
        type: String,
        enum: ["HELPER", "SEMISKILLED", "SKILLED", "EXPERT"],
        default: "HELPER",
        index: true,
    },
    skillLevel: { type: Number, min: 1, max: 4, default: 1 },

    stationAssignment: {
        stationId: {
            type: Schema.Types.ObjectId,
            ref: "warkr-stations",
            default: null,
            index: true,
        },
        stationKey: { type: String, trim: true, uppercase: true, default: "", index: true },
        roomId: {
            type: Schema.Types.ObjectId,
            ref: "station-rooms",
            default: null,
        },
        roomCode: { type: String, trim: true, uppercase: true, default: "" },
        bedId: {
            type: Schema.Types.ObjectId,
            ref: "station-beds",
            default: null,
        },
        bedCode: { type: String, trim: true, uppercase: true, default: "" },
        storageUnitId: {
            type: Schema.Types.ObjectId,
            ref: "station-storage-units",
            default: null,
        },
        storageCode: { type: String, trim: true, uppercase: true, default: "" },
        assignedAt: { type: Date, default: null },
    },

    payrollEnabled: { type: Boolean, default: false },

    // ✅ PHASE WPOOL-1:
    // Real-world experience profile.
    // This is external skill data declared/screened during onboarding.
    // Important: this is NOT the same as Warkr platform trust.
    externalExperience: {
        claimedTrade: {
            type: String,
            trim: true,
            uppercase: true,
            default: "",
            index: true,
        },

        claimedSkills: {
            type: [String],
            default: [],
        },

        claimedExperienceYears: {
            type: Number,
            min: 0,
            max: 60,
            default: 0,
        },

        previousWorkTypes: {
            type: [String],
            default: [],
        },

        previousRole: {
            type: String,
            enum: [
                "",
                "HELPER",
                "WORKER",
                "LEAD_WORKER",
                "MUKADAM",
                "SUPERVISOR",
                "CONTRACTOR_TEAM_MEMBER",
            ],
            default: "",
        },

        toolsKnowledge: {
            type: [String],
            default: [],
        },

        pastWorkProof: [
            {
                url: { type: String, trim: true, default: "" },
                type: {
                    type: String,
                    enum: ["PHOTO", "VIDEO", "DOCUMENT", "OTHER"],
                    default: "PHOTO",
                },
                label: { type: String, trim: true, default: "" },
                uploadedAt: { type: Date, default: Date.now },
            },
        ],

        referenceContact: {
            name: { type: String, trim: true, default: "" },
            mobile: { type: String, trim: true, default: "" },
            relationship: { type: String, trim: true, default: "" },
            siteName: { type: String, trim: true, default: "" },
        },

        skillBand: {
            type: String,
            enum: ["UNKNOWN", "HELPER", "SEMI_SKILLED", "SKILLED", "SENIOR", "MASTER"],
            default: "UNKNOWN",
            index: true,
        },

        skillConfidence: {
            type: String,
            enum: ["UNKNOWN", "LOW", "MEDIUM", "HIGH"],
            default: "UNKNOWN",
            index: true,
        },

        experienceScreenScore: {
            type: Number,
            min: 0,
            max: 100,
            default: 0,
            index: true,
        },

        screeningStatus: {
            type: String,
            enum: ["NOT_STARTED", "DECLARED", "SCREENED", "FIELD_TRIAL", "VERIFIED", "REJECTED"],
            default: "NOT_STARTED",
            index: true,
        },

        lastUpdatedAt: { type: Date, default: null },
    },

    // ✅ PHASE WPOOL-1:
    // Warkr platform trust profile.
    // A worker can be senior in real life but still TRIAL inside Warkr.
    warkrTrust: {
        trustLevel: {
            type: String,
            enum: ["UNKNOWN", "TRIAL", "VERIFIED", "TRUSTED", "ELITE", "RESTRICTED", "BLOCKED"],
            default: "UNKNOWN",
            index: true,
        },

        trustScore: {
            type: Number,
            min: 0,
            max: 100,
            default: 50,
            index: true,
        },

        platformHistoryStatus: {
            type: String,
            enum: ["NO_DATA", "HAS_DATA", "RISKY", "GOOD", "EXCELLENT"],
            default: "NO_DATA",
            index: true,
        },

        onboardingTrustStatus: {
            type: String,
            enum: ["NEW_UNKNOWN", "EXPERIENCE_DECLARED", "TRIAL_ACTIVE", "ACTIVE_VERIFIED", "RESTRICTED", "BLOCKED"],
            default: "NEW_UNKNOWN",
            index: true,
        },

        verifiedAt: { type: Date, default: null },
        firstWorkCompletedAt: { type: Date, default: null },
        restrictedReason: { type: String, trim: true, default: "" },
        lastEvaluatedAt: { type: Date, default: null },
    },

    // ✅ PHASE WPOOL-1:
    // Trial work profile.
    // Used for new experienced workers before full Warkr trust is created.
    trialWork: {
        requiredTrialJobs: { type: Number, default: 3 },
        completedTrialJobs: { type: Number, default: 0 },
        passedTrialJobs: { type: Number, default: 0 },
        failedTrialJobs: { type: Number, default: 0 },

        currentTrialStatus: {
            type: String,
            enum: ["NOT_STARTED", "IN_PROGRESS", "PASSED", "EXTENDED", "FAILED"],
            default: "NOT_STARTED",
            index: true,
        },

        fastTrackEligible: { type: Boolean, default: false },
        fastTrackedAt: { type: Date, default: null },
        lastTrialJobAt: { type: Date, default: null },
    },

    // Main shift assignment (engine)
    // Workers do not choose; system uses this default shift
    defaultShift: { type: String, enum: ["A", "C"], default: "C" },

    lastAttendanceBonusAwardedAt: { type: Date, default: null },
    attendanceStreakCount: { type: Number, default: 0 },

    createdAt: {
        type: Date,
        default: Date.now,
    },
});

vendorUserSchema.methods.getJWTToken = function () {
    const expires = process.env.JWT_EXPIRE || "7d"; // set JWT_EXPIRE=7d
    return jwt.sign({ _id: this._id }, process.env.JWT_SECRET, { expiresIn: expires });
};

vendorUserSchema.index({ "externalExperience.claimedTrade": 1, "externalExperience.skillBand": 1 });
vendorUserSchema.index({ "externalExperience.experienceScreenScore": -1 });
vendorUserSchema.index({ "warkrTrust.trustLevel": 1, "warkrTrust.trustScore": -1 });
vendorUserSchema.index({ "trialWork.currentTrialStatus": 1 });
vendorUserSchema.index({
    "workCapabilities.categoryId": 1,
    "workCapabilities.workTypeIds": 1,
    "workCapabilities.roleKey": 1,
    "workCapabilities.verified": 1,
    "workCapabilities.active": 1,
});
vendorUserSchema.index({ "capabilityMigration.status": 1, approvalStatus: 1, isActive: 1 });

export default mongoose.model('vendor-users', vendorUserSchema);
