import WorkerJob
    from "../../models/intelligence/WorkerJob.js";

export async function getMyJobs(
    req,
    res
) {
    try {
        const workerId =
            req.vendorUser?._id;

        const jobs =
            await WorkerJob.find({
                workerId,
                isActive: true,
            })
                .sort({
                    createdAt: -1,
                })
                .lean();

        return res.json({
            success: true,
            data: jobs,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message:
                error.message,
        });
    }
}