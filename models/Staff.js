import mongoose from "mongoose";

const PayrollConfigSchema = new mongoose.Schema(
    {
        payrollType: {
            type: String,
            enum: ["MONTHLY"],
            default: "MONTHLY",
        },

        workingDaysMode: {
            type: String,
            enum: ["CALENDAR", "FIXED_26"],
            default: "CALENDAR",
        },

        weeklyOffPaid: {
            type: Boolean,
            default: true,
        },

        holidaysPaid: {
            type: Boolean,
            default: true,
        },

        halfDayDeductionMode: {
            type: String,
            enum: ["HALF_DAY"],
            default: "HALF_DAY",
        },

        latePenaltyEnabled: {
            type: Boolean,
            default: false,
        },

        latePenaltyEveryCount: {
            type: Number,
            default: 3,
            min: 1,
        },

        latePenaltyDeductionDays: {
            type: Number,
            default: 0.5,
            min: 0,
        },

        allowManualAdjustments: {
            type: Boolean,
            default: true,
        },

        overtimeEligible: {
            type: Boolean,
            default: false,
        },
    },
    {
        _id: true,
    }
);

/**
 * GeoJSON Point
 *
 * Important:
 * Do not provide a default value for `type`.
 * Otherwise Mongoose creates:
 *
 * { type: "Point" }
 *
 * even when coordinates are unavailable, which is invalid for a 2dsphere
 * index.
 */
const GeoPointSchema = new mongoose.Schema(
    {
        type: {
            type: String,
            enum: ["Point"],
            required: true,
        },

        coordinates: {
            type: [Number],
            required: true,
            validate: {
                validator(value) {
                    if (!Array.isArray(value) || value.length !== 2) {
                        return false;
                    }

                    const [longitude, latitude] = value;

                    return (
                        Number.isFinite(longitude) &&
                        Number.isFinite(latitude) &&
                        longitude >= -180 &&
                        longitude <= 180 &&
                        latitude >= -90 &&
                        latitude <= 90
                    );
                },
                message:
                    "Geo coordinates must be [longitude, latitude] with valid longitude and latitude values.",
            },
        },
    },
    {
        _id: false,
    }
);

const BaseLocationSchema = new mongoose.Schema(
    {
        address: {
            type: String,
            trim: true,
            default: "",
        },

        area: {
            type: String,
            trim: true,
            default: "",
        },

        city: {
            type: String,
            trim: true,
            default: "Pune",
        },

        state: {
            type: String,
            trim: true,
            default: "Maharashtra",
        },

        latitude: {
            type: Number,
            default: null,
        },

        longitude: {
            type: Number,
            default: null,
        },
    },
    {
        _id: false,
    }
);

const OperationProfileSchema = new mongoose.Schema(
    {
        isAvailableForAssignment: {
            type: Boolean,
            default: true,
            index: true,
        },

        assignmentStatus: {
            type: String,
            enum: ["ACTIVE", "PAUSED", "ON_LEAVE", "INACTIVE"],
            default: "ACTIVE",
            index: true,
        },

        maxDailyVerificationTasks: {
            type: Number,
            default: 4,
            min: 0,
        },

        maxActiveTasks: {
            type: Number,
            default: 8,
            min: 0,
        },

        baseLocation: {
            type: BaseLocationSchema,
            default: () => ({}),
        },

        /**
         * The complete baseGeo object remains absent until valid latitude
         * and longitude values are available.
         */
        baseGeo: {
            type: GeoPointSchema,
            default: undefined,
        },

        notes: {
            type: String,
            trim: true,
            default: "",
        },
    },
    {
        _id: false,
    }
);

const StaffSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true,
        },

        mobile: {
            type: String,
            required: true,
            unique: true,
            index: true,
            trim: true,
        },

        role: {
            type: String,
            enum: ["SITE_SUPERVISOR", "SITE_ENGINEER", "WORKER_STATION_MANAGER", "LABOUR_INCHARGE", "TRANSPORT_DRIVER"],
            required: true,
        },

        employeeCode: {
            type: String,
            trim: true,
            default: "",
        },

        joiningDate: {
            type: Date,
            required: true,
        },

        salaryMonthly: {
            type: Number,
            required: true,
            min: 0,
        },

        salaryEffectiveFrom: {
            type: Date,
            required: true,
        },

        assignedSites: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "Project",
            },
        ],

        defaultShiftId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "StaffShift",
        },

        payrollConfig: {
            type: PayrollConfigSchema,
            default: () => ({}),
        },

        isActive: {
            type: Boolean,
            default: true,
        },

        operationProfile: {
            type: OperationProfileSchema,
            default: () => ({}),
        },
    },
    {
        timestamps: true,
    }
);

/**
 * Ensure baseGeo is always synchronized with baseLocation.
 *
 * When valid coordinates are present:
 * baseGeo = {
 *   type: "Point",
 *   coordinates: [longitude, latitude]
 * }
 *
 * When either coordinate is missing or invalid:
 * baseGeo is completely removed.
 */
StaffSchema.pre("validate", function syncOperationProfileGeo(next) {
    try {
        const baseLocation = this.operationProfile?.baseLocation;

        const latitude =
            baseLocation?.latitude === null ||
                baseLocation?.latitude === undefined ||
                baseLocation?.latitude === ""
                ? null
                : Number(baseLocation.latitude);

        const longitude =
            baseLocation?.longitude === null ||
                baseLocation?.longitude === undefined ||
                baseLocation?.longitude === ""
                ? null
                : Number(baseLocation.longitude);

        const hasValidLatitude =
            Number.isFinite(latitude) && latitude >= -90 && latitude <= 90;

        const hasValidLongitude =
            Number.isFinite(longitude) &&
            longitude >= -180 &&
            longitude <= 180;

        if (hasValidLatitude && hasValidLongitude) {
            this.operationProfile.baseGeo = {
                type: "Point",
                coordinates: [longitude, latitude],
            };
        } else {
            this.operationProfile.baseGeo = undefined;
        }

        next();
    } catch (error) {
        next(error);
    }
});

StaffSchema.index({
    "operationProfile.isAvailableForAssignment": 1,
});

StaffSchema.index({
    "operationProfile.assignmentStatus": 1,
});

/**
 * Only include records containing coordinates in the geospatial index.
 */
StaffSchema.index(
    {
        "operationProfile.baseGeo": "2dsphere",
    },
    {
        partialFilterExpression: {
            "operationProfile.baseGeo.coordinates": {
                $exists: true,
            },
        },
    }
);

export default mongoose.model("Staff", StaffSchema);