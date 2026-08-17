import WorkOrder from "../models/workOrder/WorkOrder.js";
import {
    generateWorkPackages,
} from "../services/intelligence/workPackageEngine.js";

export async function createPackagesForWorkOrder(
    req,
    res
) {
    try {
        const { workOrderId } = req.params;

        const workOrder =
            await WorkOrder.findById(workOrderId);

        if (!workOrder) {
            return res.status(404).json({
                success: false,
                message: "Work order not found",
            });
        }

        const packages =
            await generateWorkPackages({
                workOrder,
                workTypeKey: req.body.workTypeKey,
                quantity: req.body.quantity,
            });

        return res.json({
            success: true,
            data: packages,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message,
        });
    }
}