import mongoose from "mongoose";

const { Schema } = mongoose;

const driverSnapshotSchema = new Schema(
    {
        staffId: { type: Schema.Types.ObjectId, ref: "Staff", default: null, index: true },
        name: { type: String, trim: true, default: "" },
        mobile: { type: String, trim: true, default: "" },
        role: { type: String, trim: true, default: "TRANSPORT_DRIVER" },
    },
    { _id: false }
);

const vehicleCapacitySchema = new Schema(
    {
        usableCapacity: { type: Number, default: 0, min: 0 },
        seatingCapacity: { type: Number, default: 0, min: 0 },
        overflowCapacity: { type: Number, default: 0, min: 0 },
        overflowAllowed: { type: Boolean, default: false },
        overflowApprovalRequired: { type: Boolean, default: true },
    },
    { _id: false }
);

const routeSuitabilitySchema = new Schema(
    {
        allowMultiSiteDrop: { type: Boolean, default: true },
        maxStopsPerTrip: { type: Number, default: 5, min: 1 },
        maxRouteKm: { type: Number, default: 35, min: 0 },
        preferredBatchKeys: { type: [String], default: [] },
        routeTags: { type: [String], default: [] },
    },
    { _id: false }
);

const currentAssignmentSchema = new Schema(
    {
        routePlanId: { type: Schema.Types.ObjectId, ref: "transport-route-plans", default: null, index: true },
        transportTripId: { type: Schema.Types.ObjectId, ref: "transport-trips", default: null, index: true },
        routeCode: { type: String, trim: true, uppercase: true, default: "", index: true },
        assignedAt: { type: Date, default: null },
        busyFrom: { type: Date, default: null, index: true },
        busyUntil: { type: Date, default: null, index: true },
        executionDateKey: { type: String, trim: true, default: "", index: true },
        batchKey: { type: String, trim: true, uppercase: true, default: "" },
        source: { type: String, trim: true, default: "" },
    },
    { _id: false }
);

const transportVehicleSchema = new Schema(
    {
        vehicleNumber: {
            type: String,
            required: true,
            trim: true,
            uppercase: true,
            index: true,
        },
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
            default: "OTHER",
            index: true,
        },
        label: { type: String, trim: true, default: "" },

        stationId: { type: Schema.Types.ObjectId, ref: "warkr-stations", default: null, index: true },
        stationKey: { type: String, trim: true, uppercase: true, default: "UNASSIGNED", index: true },
        stationName: { type: String, trim: true, default: "" },

        capacity: vehicleCapacitySchema,
        defaultDriver: driverSnapshotSchema,
        currentDriver: driverSnapshotSchema,

        status: {
            type: String,
            enum: ["AVAILABLE", "ASSIGNED", "IN_TRIP", "MAINTENANCE", "INACTIVE"],
            default: "AVAILABLE",
            index: true,
        },
        availability: currentAssignmentSchema,
        routeSuitability: routeSuitabilitySchema,

        ownership: {
            ownerType: { type: String, enum: ["OWNED", "RENTED", "PARTNER", "UNKNOWN"], default: "UNKNOWN" },
            vendorName: { type: String, trim: true, default: "" },
            vendorMobile: { type: String, trim: true, default: "" },
        },

        notes: { type: String, trim: true, default: "" },
        isActive: { type: Boolean, default: true, index: true },
    },
    { timestamps: true }
);

transportVehicleSchema.index(
    { vehicleNumber: 1, isActive: 1 },
    { unique: true, partialFilterExpression: { isActive: true } }
);
transportVehicleSchema.index({ stationKey: 1, status: 1, isActive: 1 });
transportVehicleSchema.index({ "capacity.usableCapacity": 1, "capacity.seatingCapacity": 1, "capacity.overflowCapacity": 1 });
transportVehicleSchema.index({ "currentDriver.staffId": 1, status: 1, isActive: 1 });
transportVehicleSchema.index({ stationKey: 1, "availability.executionDateKey": 1, "availability.busyFrom": 1, "availability.busyUntil": 1, isActive: 1 });

const TransportVehicle =
    mongoose.models["transport-vehicles"] ||
    mongoose.model("transport-vehicles", transportVehicleSchema);

export default TransportVehicle;
