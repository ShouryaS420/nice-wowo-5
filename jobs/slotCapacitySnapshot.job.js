import {
    recalculateSlotCapacity,
}
    from "../services/intelligence/slotCapacityEngine.service.js";

export async function runSlotCapacitySnapshotJob() {
    const cities = [
        "PUNE",
        "MUMBAI",
        "PCMC",
    ];

    const today =
        new Date()
            .toISOString()
            .slice(0, 10);

    for (const city of cities) {
        await recalculateSlotCapacity(
            city,
            today
        );
    }

    console.log(
        "Slot Capacity Snapshot Updated"
    );
}