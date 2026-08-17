import mongoose from "mongoose";

const { Schema } = mongoose;

const stationLocationSchema = new Schema(
    {
        address: { type: String, trim: true, default: "" },
        area: { type: String, trim: true, default: "" },
        city: { type: String, trim: true, default: "Pune" },
        cityKey: { type: String, trim: true, default: "PUNE", index: true },
        latitude: { type: Number, default: null },
        longitude: { type: Number, default: null },
    },
    { _id: false }
);


const stationTeamMemberSchema = new Schema(
    {
        staffId: {
            type: Schema.Types.ObjectId,
            ref: "Staff",
            required: true,
        },
        name: { type: String, trim: true, default: "" },
        mobile: { type: String, trim: true, default: "" },
        role: { type: String, trim: true, default: "" },
        isPrimary: { type: Boolean, default: false },
        isActive: { type: Boolean, default: true },
        assignedAt: { type: Date, default: Date.now },
    },
    { _id: false }
);

const stationVehicleSchema = new Schema(
    {
        vehicleNumber: { type: String, trim: true, default: "" },
        vehicleType: {
            type: String,
            enum: [
                "CAR_7",
                "SUV_7",
                "BOLERO_7",
                "TRAVELLER_17",
                "BUS_25",
                "BUS",
                "MINI_BUS",
                "TEMPO",
                "AUTO",
                "BOLERO",
                "OTHER",
            ],
            default: "BUS",
        },
        // OPS-13 compatibility field. OPS-14 prefers usable/seating/overflow capacity.
        capacity: { type: Number, default: 0, min: 0 },
        usableCapacity: { type: Number, default: 0, min: 0 },
        seatingCapacity: { type: Number, default: 0, min: 0 },
        overflowCapacity: { type: Number, default: 0, min: 0 },
        overflowAllowed: { type: Boolean, default: false },
        overflowApprovalRequired: { type: Boolean, default: true },
        driverStaffId: {
            type: Schema.Types.ObjectId,
            ref: "Staff",
            default: null,
        },
        driverName: { type: String, trim: true, default: "" },
        driverMobile: { type: String, trim: true, default: "" },
        isActive: { type: Boolean, default: true },
        routeTags: { type: [String], default: [] },
        status: {
            type: String,
            enum: ["AVAILABLE", "ASSIGNED", "IN_TRIP", "MAINTENANCE", "INACTIVE"],
            default: "AVAILABLE",
        },
        notes: { type: String, trim: true, default: "" },
        addedAt: { type: Date, default: Date.now },
    },
    { _id: true }
);

const warkrStationSchema = new Schema(
    {
        stationKey: {
            type: String,
            required: true,
            unique: true,
            trim: true,
            uppercase: true,
            index: true,
        },

        name: {
            type: String,
            required: true,
            trim: true,
        },

        location: stationLocationSchema,

        serviceAreas: {
            type: [String],
            default: [],
            index: true,
        },

        totalRooms: { type: Number, default: 0 },
        totalBeds: { type: Number, default: 0 },
        occupiedBeds: { type: Number, default: 0 },
        availableBeds: { type: Number, default: 0 },
        maintenanceBeds: { type: Number, default: 0 },

        stationManagers: {
            type: [stationTeamMemberSchema],
            default: [],
        },

        labourIncharges: {
            type: [stationTeamMemberSchema],
            default: [],
        },

        drivers: {
            type: [stationTeamMemberSchema],
            default: [],
        },

        vehicles: {
            type: [stationVehicleSchema],
            default: [],
        },

        status: {
            type: String,
            enum: ["ACTIVE", "INACTIVE", "MAINTENANCE"],
            default: "ACTIVE",
            index: true,
        },

        isActive: { type: Boolean, default: true, index: true },
    },
    { timestamps: true }
);

const WarkrStation =
    mongoose.models["warkr-stations"] ||
    mongoose.model("warkr-stations", warkrStationSchema);

export default WarkrStation;