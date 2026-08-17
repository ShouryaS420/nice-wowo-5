import AttendanceSession from "../../models/AttendanceSession.js";
import WorkerJob from "../../models/intelligence/WorkerJob.js";
import { getISTDateKey, sendVendorNotification } from "../vendorNotificationService.js";

const LUNCH_REMINDER_TYPE = "WORKER_JOB_LUNCH_BREAK_OVER";

const compactId = (v) => (v ? String(v) : "");

export async function sendWorkerJobLunchBreakReminders({ now = new Date() } = {}) {
    const dateKey = getISTDateKey(now);

    const sessions = await AttendanceSession.find({
        dateKey,
        status: "OPEN",
        checkInAt: { $ne: null },
        checkOutAt: null,
        "workerJob.workerJobId": { $ne: null },
    })
        .select("_id vendorId workerJob checkInAt checkOutAt status")
        .lean();

    let checked = 0;
    let sent = 0;
    let skipped = 0;

    for (const session of sessions) {
        checked += 1;

        const workerJobId = session?.workerJob?.workerJobId;
        if (!workerJobId) {
            skipped += 1;
            continue;
        }

        const job = await WorkerJob.findOne({
            _id: workerJobId,
            isActive: true,
            status: { $in: ["CHECKED_IN", "WORK_STARTED"] },
        })
            .select("_id workOrderId poolId workerId roleKey roleName title status checkOutAt completedAt")
            .lean();

        if (!job || job.checkOutAt || job.completedAt) {
            skipped += 1;
            continue;
        }

        await sendVendorNotification({
            vendorId: session.vendorId || job.workerId,
            type: `${LUNCH_REMINDER_TYPE}:${compactId(workerJobId)}`,
            title: "Lunch break is over",
            body: "Please continue your assigned work at the site.",
            dateKey,
            cooldownMinutes: 24 * 60,
            maxPerDay: 1,
            data: {
                type: LUNCH_REMINDER_TYPE,
                workerJobId: compactId(workerJobId),
                workOrderId: compactId(job.workOrderId),
                poolId: compactId(job.poolId),
                roleKey: job.roleKey || "",
                roleName: job.roleName || "",
            },
        });

        sent += 1;
    }

    return { checked, sent, skipped, dateKey };
}
