import {
    acceptJob,
    markReachedSite,
    startWork,
    completeWork,
} from "../../services/intelligence/workerJobLifecycle.service.js";

export async function acceptJobController(
    req,
    res
) {
    try {
        const job =
            await acceptJob(
                req.params.jobId
            );

        return res.json({
            success: true,
            data: job,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message:
                error.message,
        });
    }
}

export async function reachedSiteController(
    req,
    res
) {
    try {
        const job =
            await markReachedSite(
                req.params.jobId,
                req.body
            );

        return res.json({
            success: true,
            data: job,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message:
                error.message,
        });
    }
}

export async function startWorkController(
    req,
    res
) {
    try {
        const job =
            await startWork(
                req.params.jobId,
                req.body
            );

        return res.json({
            success: true,
            data: job,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message:
                error.message,
        });
    }
}

export async function completeWorkController(
    req,
    res
) {
    try {
        const job =
            await completeWork(
                req.params.jobId,
                req.body
            );

        return res.json({
            success: true,
            data: job,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message:
                error.message,
        });
    }
}