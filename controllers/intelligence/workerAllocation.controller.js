import { allocateWorker }
    from "../../services/intelligence/workerAllocation.service.js";

export async function allocateWorkerController(
    req,
    res
) {
    try {
        const allocation =
            await allocateWorker({
                participationId:
                    req.params.participationId,
            });

        return res.json({
            success: true,
            data: allocation,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message,
        });
    }
}