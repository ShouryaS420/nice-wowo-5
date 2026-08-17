import WorkOrder from "../../models/workOrder/WorkOrder.js";
import WorkerRequirementPlan from "../../models/intelligence/WorkerRequirementPlan.js";
import SlotCapacitySnapshot from "../../models/intelligence/SlotCapacitySnapshot.js";
import ExecutionSlotLock from "../../models/intelligence/ExecutionSlotLock.js";
import { reserveCapacityForWorkOrder } from "./capacityReservation.service.js";
import VendorUsers from "../../models/VendorUsers.js";

export async function lockExecutionSlot({
    workOrderId,
    clientId,
    slot,
    paymentId,
}) {
    const workOrder =
        await WorkOrder.findById(
            workOrderId
        );

    if (!workOrder) {
        throw new Error(
            "Work order not found."
        );
    }

    const workerPlan =
        await WorkerRequirementPlan.findOne({
            workOrderId,
            isActive: true,
        });

    if (!workerPlan) {
        throw new Error(
            "Worker requirement plan missing."
        );
    }

    const requiredWorkers =
        workerPlan.summary
            ?.totalWorkersRequired || 0;

    let capacity =
        await SlotCapacitySnapshot.findOne({
            cityKey: slot.cityKey,
            dateKey: slot.dateKey,
        });

    if (!capacity) {

        const totalWorkers =
            await VendorUsers.countDocuments({
                isActive: true,
            });

        capacity =
            await SlotCapacitySnapshot.create({
                cityKey: slot.cityKey,
                dateKey: slot.dateKey,

                totalWorkers,

                totalAvailableWorkers:
                    totalWorkers,

                totalBookedWorkers: 0,

                utilizationPercent: 0,

                status: "OPEN",
            });
    }

    if (
        capacity.totalAvailableWorkers <
        requiredWorkers
    ) {
        throw new Error(
            "Insufficient worker capacity."
        );
    }

    capacity.totalAvailableWorkers -=
        requiredWorkers;

    capacity.totalBookedWorkers +=
        requiredWorkers;

    capacity.utilizationPercent =
        Math.round(
            (capacity.totalBookedWorkers /
                capacity.totalWorkers) *
            100
        );

    await capacity.save();

    const lock =
        await ExecutionSlotLock.findOneAndUpdate(
            {
                workOrderId,
            },
            {
                $set: {
                    clientId,

                    cityKey:
                        slot.cityKey,

                    dateKey:
                        slot.dateKey,

                    slotKey:
                        slot.slotKey,

                    startTime:
                        slot.startTime,

                    endTime:
                        slot.endTime,

                    totalWorkersReserved:
                        requiredWorkers,

                    paymentId,
                },
            },
            {
                upsert: true,
                new: true,
            }
        );

    workOrder.executionSlot = {
        cityKey:
            slot.cityKey,

        dateKey:
            slot.dateKey,

        slotKey:
            slot.slotKey,

        startTime:
            slot.startTime,

        endTime:
            slot.endTime,

        locked: true,
    };

    workOrder.status =
        "SLOT_LOCKED";

    await workOrder.save();

    const reservation = await reserveCapacityForWorkOrder({
        workOrderId,
        dateKey: slot.dateKey,
        cityKey: slot.cityKey || "PUNE",
        stationKey: slot.stationKey || "",
        paymentId,
        session: null,
    });

    return {
        workOrder,
        reservation,
    };
}