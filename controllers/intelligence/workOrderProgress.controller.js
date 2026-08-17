import WorkOrderProgress
    from "../../models/intelligence/WorkOrderProgress.js";

export async function getWorkOrderProgress(
    req,
    res
) {
    try {
        const progress =
            await WorkOrderProgress.findOne({
                workOrderId:
                    req.params.workOrderId,
            });

        return res.json({
            success: true,
            data: progress,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message:
                error.message,
        });
    }
}