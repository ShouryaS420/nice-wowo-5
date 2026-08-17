import PackageProgress
    from "../../models/intelligence/PackageProgress.js";

export async function getPackageProgress(
    req,
    res
) {
    try {
        const rows =
            await PackageProgress.find({
                workOrderId:
                    req.params.workOrderId,
            })
                .sort({
                    packageTitle: 1,
                })
                .lean();

        return res.json({
            success: true,
            data: rows,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message:
                error.message,
        });
    }
}