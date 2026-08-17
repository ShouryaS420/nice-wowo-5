import mongoose from "mongoose";
import OperationExecutionPlan from "../../models/operations/OperationExecutionPlan.js";
import LabourReadinessTask from "../../models/operations/LabourReadinessTask.js";
import TransportTrip from "../../models/operations/TransportTrip.js";
import SupervisorDailyReport from "../../models/operations/SupervisorDailyReport.js";

function asObjectId(value) {
    if (!value || !mongoose.Types.ObjectId.isValid(String(value))) return null;
    return new mongoose.Types.ObjectId(String(value));
}

function toIso(value) {
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function pickLatestDate(values = []) {
    const dates = values
        .filter(Boolean)
        .map((value) => new Date(value))
        .filter((date) => !Number.isNaN(date.getTime()))
        .sort((a, b) => b.getTime() - a.getTime());

    return dates[0] || null;
}

function statusFor(done, active) {
    if (done) return "done";
    if (active) return "active";
    return "locked";
}

function getActiveIndex(items = []) {
    const activeIndex = items.findIndex((item) => item.status === "active");
    if (activeIndex >= 0) return activeIndex;

    for (let index = items.length - 1; index >= 0; index -= 1) {
        if (items[index].status === "done") return Math.min(index + 1, items.length - 1);
    }

    return 0;
}

function summarizeWorkers(readinessTasks = [], transportTrips = [], reports = []) {
    const readinessSummary = readinessTasks.reduce(
        (acc, task) => {
            acc.totalWorkers += Number(task?.summary?.totalWorkers || task?.workers?.length || 0);
            acc.readyCount += Number(task?.summary?.readyCount || 0);
            acc.verifiedCount += Number(task?.summary?.verifiedCount || 0);
            acc.leftStationCount += Number(task?.summary?.leftStationCount || 0);
            acc.boardedCount += Number(task?.summary?.boardedCount || 0);
            acc.inTransitCount += Number(task?.summary?.inTransitCount || 0);
            acc.droppedCount += Number(task?.summary?.droppedCount || 0);
            return acc;
        },
        {
            totalWorkers: 0,
            readyCount: 0,
            verifiedCount: 0,
            leftStationCount: 0,
            boardedCount: 0,
            inTransitCount: 0,
            droppedCount: 0,
        }
    );

    const transportSummary = transportTrips.reduce(
        (acc, trip) => {
            acc.totalWorkers += Number(trip?.summary?.totalWorkers || trip?.workers?.length || 0);
            acc.boardedCount += Number(trip?.summary?.boardedCount || 0);
            acc.inTransitCount += Number(trip?.summary?.inTransitCount || 0);
            acc.droppedCount += Number(trip?.summary?.droppedCount || 0);
            return acc;
        },
        { totalWorkers: 0, boardedCount: 0, inTransitCount: 0, droppedCount: 0 }
    );

    const reportSummary = reports.reduce(
        (acc, report) => {
            acc.checkedInCount += Number(report?.morning?.checkedInCount || 0);
            acc.checkedOutCount += Number(report?.evening?.checkedOutCount || 0);
            acc.workerCount = Math.max(acc.workerCount, Number(report?.morning?.workerCount || report?.evening?.workerCount || report?.workers?.length || 0));
            return acc;
        },
        { checkedInCount: 0, checkedOutCount: 0, workerCount: 0 }
    );

    return {
        totalWorkers: Math.max(readinessSummary.totalWorkers, transportSummary.totalWorkers, reportSummary.workerCount),
        readyCount: readinessSummary.readyCount,
        verifiedCount: readinessSummary.verifiedCount,
        leftStationCount: readinessSummary.leftStationCount,
        boardedCount: Math.max(readinessSummary.boardedCount, transportSummary.boardedCount),
        inTransitCount: Math.max(readinessSummary.inTransitCount, transportSummary.inTransitCount),
        droppedCount: Math.max(readinessSummary.droppedCount, transportSummary.droppedCount),
        checkedInCount: reportSummary.checkedInCount,
        checkedOutCount: reportSummary.checkedOutCount,
    };
}

export async function getClientExecutionTimeline({ workOrderId, poolId = null } = {}) {
    const workOrderObjectId = asObjectId(workOrderId);
    if (!workOrderObjectId) {
        const error = new Error("Valid workOrderId is required.");
        error.statusCode = 400;
        throw error;
    }

    const query = { workOrderId: workOrderObjectId, isActive: { $ne: false } };
    if (poolId && asObjectId(poolId)) query.poolId = asObjectId(poolId);

    const [executionPlans, readinessTasks, transportTrips, reports] = await Promise.all([
        OperationExecutionPlan.find(query).sort({ createdAt: -1 }).lean(),
        LabourReadinessTask.find(query).sort({ createdAt: -1 }).lean(),
        TransportTrip.find(query).sort({ createdAt: -1 }).lean(),
        SupervisorDailyReport.find(query).sort({ createdAt: -1 }).lean(),
    ]);

    const latestPlan = executionPlans[0] || null;
    const latestTask = readinessTasks[0] || null;
    const latestReport = reports[0] || null;
    const workerSummary = summarizeWorkers(readinessTasks, transportTrips, reports);

    const paymentReceived = !!latestPlan;
    const executionScheduled = !!latestPlan || readinessTasks.length > 0;
    const teamPrepared =
        workerSummary.readyCount > 0 ||
        workerSummary.verifiedCount > 0 ||
        readinessTasks.some((task) => ["PARTIAL_READY", "READY_TO_LEAVE", "DISPATCH_STARTED", "BOARDING_STARTED", "IN_TRANSIT", "DROPPED_AT_SITE"].includes(task.status));
    const teamOnWay =
        workerSummary.leftStationCount > 0 ||
        workerSummary.boardedCount > 0 ||
        workerSummary.inTransitCount > 0 ||
        readinessTasks.some((task) => ["DISPATCH_STARTED", "BOARDING_STARTED", "IN_TRANSIT"].includes(task.status)) ||
        transportTrips.some((trip) => ["IN_TRANSIT", "PARTIAL_DROPPED", "DROPPED_AT_SITE", "DRIVER_RETURNED_STATION"].includes(trip.status));
    const teamReached =
        workerSummary.droppedCount > 0 ||
        workerSummary.checkedInCount > 0 ||
        reports.some((report) => ["MORNING_PENDING", "MORNING_SUBMITTED", "EVENING_PENDING", "DAY_COMPLETED"].includes(report.status));
    const workStarted =
        workerSummary.checkedInCount > 0 ||
        reports.some((report) => report?.morning?.status === "SUBMITTED" || ["MORNING_SUBMITTED", "EVENING_PENDING", "DAY_COMPLETED"].includes(report.status));
    const dayCompleted =
        reports.some((report) => report?.evening?.status === "SUBMITTED" || report.status === "DAY_COMPLETED") ||
        (workerSummary.totalWorkers > 0 && workerSummary.checkedOutCount >= workerSummary.totalWorkers);

    const scheduleDate = latestTask?.schedule?.shiftStartAt || latestPlan?.executionDate || latestPlan?.createdAt || null;
    const preparedAt = pickLatestDate(readinessTasks.map((task) => task.readyMarkedAt || task.updatedAt));
    const onWayAt = pickLatestDate([
        ...readinessTasks.map((task) => task.dispatchStartedAt),
        ...transportTrips.map((trip) => trip.tripStartedAt),
    ]);
    const reachedAt = pickLatestDate([
        ...transportTrips.map((trip) => trip.droppedAt),
        ...reports.map((report) => report?.readiness?.submittedAt),
    ]);
    const startedAt = pickLatestDate(reports.map((report) => report?.morning?.submittedAt));
    const completedAt = pickLatestDate(reports.map((report) => report?.evening?.submittedAt));

    const items = [
        {
            key: "payment_received",
            title: "Payment received",
            subtitle: paymentReceived ? "Execution process is activated." : "Waiting for execution activation.",
            status: statusFor(paymentReceived, !paymentReceived),
            at: toIso(latestPlan?.createdAt),
        },
        {
            key: "execution_scheduled",
            title: "Execution scheduled",
            subtitle: scheduleDate ? "Work date and site team preparation are locked." : "Execution schedule is being prepared.",
            status: statusFor(executionScheduled, paymentReceived && !executionScheduled),
            at: toIso(scheduleDate),
        },
        {
            key: "team_prepared",
            title: "Team prepared",
            subtitle: workerSummary.totalWorkers > 0 ? `${Math.max(workerSummary.readyCount, workerSummary.verifiedCount)}/${workerSummary.totalWorkers} team members prepared.` : "Team preparation is in progress.",
            status: statusFor(teamPrepared, executionScheduled && !teamPrepared),
            at: toIso(preparedAt),
        },
        {
            key: "team_on_way",
            title: "Team on the way",
            subtitle: teamOnWay ? "Team has left for the site." : "Team movement will start shortly.",
            status: statusFor(teamOnWay, teamPrepared && !teamOnWay),
            at: toIso(onWayAt),
        },
        {
            key: "team_reached_site",
            title: "Team reached site",
            subtitle: teamReached ? "Site team has reached and is being verified." : "Site arrival is pending.",
            status: statusFor(teamReached, teamOnWay && !teamReached),
            at: toIso(reachedAt),
        },
        {
            key: "work_started",
            title: "Work started",
            subtitle: workStarted ? "Supervisor has started the day execution update." : "Work start confirmation is pending.",
            status: statusFor(workStarted, teamReached && !workStarted),
            at: toIso(startedAt),
        },
        {
            key: "today_completed",
            title: "Today’s work completed",
            subtitle: dayCompleted ? "Supervisor has submitted today’s completion update." : "Evening completion update is pending.",
            status: statusFor(dayCompleted, workStarted && !dayCompleted),
            at: toIso(completedAt),
        },
    ];

    const activeIndex = getActiveIndex(items);

    return {
        workOrderId: String(workOrderObjectId),
        status: items[activeIndex]?.key || "payment_received",
        activeIndex,
        items,
        workerSummary,
        publicReport: latestReport
            ? {
                  siteReady: latestReport.readiness?.status === "SITE_READY",
                  morningSubmitted: latestReport.morning?.status === "SUBMITTED",
                  eveningSubmitted: latestReport.evening?.status === "SUBMITTED",
                  lastUpdatedAt: toIso(latestReport.updatedAt),
              }
            : null,
        meta: {
            hiddenInternalFields: [
                "room_bed_details",
                "scan_logs",
                "driver_route",
                "raw_supervisor_notes",
                "internal_delay_reason",
            ],
            generatedAt: new Date().toISOString(),
        },
    };
}
