import WorkerAttendanceWindow, {
  WORKER_ATTENDANCE_WINDOW_STATUS,
} from "../../models/WorkerAttendanceWindow.js";
import { dispatchWorkerNotification } from "../notifications/workerNotificationOrchestrator.service.js";
import { buildCheckInReadinessAlert } from "./checkInReadinessAlert.service.js";
import { buildCheckoutDueAlert } from "./checkoutDueAlert.service.js";

const ENABLED =
  String(process.env.WORKER_ALERT_TEST_REPEAT_ENABLED || "false").toLowerCase() ===
  "true";

const INTERVAL_SECONDS = Math.max(
  10,
  Math.min(
    300,
    Number(process.env.WORKER_ALERT_TEST_REPEAT_INTERVAL_SECONDS || 10)
  )
);

const BATCH_SIZE = Math.max(
  1,
  Math.min(
    100,
    Number(process.env.WORKER_ALERT_TEST_REPEAT_BATCH_SIZE || 20)
  )
);

const CHECKIN_FIXED_WINDOW_ENABLED =
  String(
    process.env.WORKER_ALERT_TEST_CHECKIN_FIXED_WINDOW_ENABLED || "false"
  ).toLowerCase() === "true";

const CHECKIN_FIXED_WINDOW_START = String(
  process.env.WORKER_ALERT_TEST_CHECKIN_WINDOW_START || "10:00"
).trim();

const CHECKIN_FIXED_WINDOW_END = String(
  process.env.WORKER_ALERT_TEST_CHECKIN_WINDOW_END || "17:00"
).trim();

const TEST_TIME_ZONE = String(
  process.env.WORKER_ALERT_TEST_TIME_ZONE || "Asia/Kolkata"
).trim();

const requestedTypes = new Set(
  String(
    process.env.WORKER_ALERT_TEST_REPEAT_TYPES ||
    "CHECKIN_READINESS_DUE,CHECKOUT_DUE"
  )
    .split(",")
    .map((value) => value.trim().toUpperCase())
    .filter(Boolean)
);

function parseHHMM(value, fallbackMinutes) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(value || "").trim());
  if (!match) return fallbackMinutes;

  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (
    !Number.isInteger(hour) ||
    !Number.isInteger(minute) ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return fallbackMinutes;
  }

  return hour * 60 + minute;
}

const CHECKIN_FIXED_START_MINUTES = parseHHMM(
  CHECKIN_FIXED_WINDOW_START,
  10 * 60
);
const CHECKIN_FIXED_END_MINUTES = parseHHMM(
  CHECKIN_FIXED_WINDOW_END,
  12 * 60
);

function getZonedParts(date, timeZone = TEST_TIME_ZONE) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });

  const parts = Object.fromEntries(
    formatter
      .formatToParts(date)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );

  return {
    dateKey: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

function dateAtIST(dateKey, minutesFromMidnight) {
  const hours = Math.floor(minutesFromMidnight / 60);
  const minutes = minutesFromMidnight % 60;
  return new Date(
    `${dateKey}T${String(hours).padStart(2, "0")}:${String(minutes).padStart(
      2,
      "0"
    )}:00+05:30`
  );
}

function getCheckInFixedWindow(now) {
  const zoned = getZonedParts(now);
  const validRange = CHECKIN_FIXED_END_MINUTES > CHECKIN_FIXED_START_MINUTES;
  const active =
    CHECKIN_FIXED_WINDOW_ENABLED &&
    validRange &&
    zoned.minutes >= CHECKIN_FIXED_START_MINUTES &&
    zoned.minutes < CHECKIN_FIXED_END_MINUTES;

  return {
    enabled: CHECKIN_FIXED_WINDOW_ENABLED,
    active,
    dateKey: zoned.dateKey,
    startAt: dateAtIST(zoned.dateKey, CHECKIN_FIXED_START_MINUTES),
    endAt: dateAtIST(zoned.dateKey, CHECKIN_FIXED_END_MINUTES),
  };
}

function bucketFor(now) {
  return Math.floor(now.getTime() / (INTERVAL_SECONDS * 1000));
}

function asTestEvent(event, { type, windowId, now, expiresAt, metadata = {} }) {
  const bucket = bucketFor(now);
  return {
    ...event,
    eventId: `test-repeat:${type.toLowerCase()}:${windowId}:${bucket}`,
    occurredAt: now,
    expiresAt: expiresAt || event.expiresAt,
    metadata: {
      ...(event.metadata || {}),
      testMode: true,
      testRepeat: true,
      testRepeatIntervalSeconds: INTERVAL_SECONDS,
      testRepeatBucket: bucket,
      productionEventId: event.eventId,
      ...metadata,
    },
  };
}

async function repeatCheckInReadiness(now) {
  if (!requestedTypes.has("CHECKIN_READINESS_DUE")) {
    return { sent: 0, failed: 0, skipped: 1, reason: "TYPE_DISABLED" };
  }

  const fixedWindow = getCheckInFixedWindow(now);

  // Dedicated testing override: during the configured IST window, continue
  // producing readiness alerts even when the real check-in grace period has
  // already closed. This path is disabled unless explicitly enabled in .env.
  const query = fixedWindow.active
    ? {
      dateKey: fixedWindow.dateKey,
      status: {
        $in: [
          WORKER_ATTENDANCE_WINDOW_STATUS.SCHEDULED,
          WORKER_ATTENDANCE_WINDOW_STATUS.READY_FOR_CHECKIN,
        ],
      },
      checkedInAt: null,
      checkedOutAt: null,
      expiresAt: { $gt: now },
    }
    : {
      status: {
        $in: [
          WORKER_ATTENDANCE_WINDOW_STATUS.SCHEDULED,
          WORKER_ATTENDANCE_WINDOW_STATUS.READY_FOR_CHECKIN,
        ],
      },
      checkedInAt: null,
      checkedOutAt: null,
      readinessTriggerAt: { $lte: now },
      checkInCloseAt: { $gt: now },
      expiresAt: { $gt: now },
    };

  const windows = await WorkerAttendanceWindow.find(query)
    .sort({ readinessTriggerAt: 1, createdAt: 1 })
    .limit(BATCH_SIZE);

  const summary = {
    sent: 0,
    failed: 0,
    skipped: 0,
    fixedWindowEnabled: fixedWindow.enabled,
    fixedWindowActive: fixedWindow.active,
    errors: [],
  };

  for (const window of windows) {
    try {
      const baseEvent = buildCheckInReadinessAlert(window, now);
      const event = asTestEvent(baseEvent, {
        type: "CHECKIN_READINESS_DUE",
        windowId: String(window._id),
        now,
        // The real check-in close time may already be in the past. Keeping the
        // test event alive until 12:00 PM prevents the worker normalizer and
        // native service from rejecting it as expired.
        expiresAt: fixedWindow.active ? fixedWindow.endAt : baseEvent.expiresAt,
        metadata: fixedWindow.active
          ? {
            fixedTestingWindow: true,
            fixedTestingWindowTimeZone: TEST_TIME_ZONE,
            fixedTestingWindowStart: CHECKIN_FIXED_WINDOW_START,
            fixedTestingWindowEnd: CHECKIN_FIXED_WINDOW_END,
            fixedTestingWindowEndAt: fixedWindow.endAt.toISOString(),
          }
          : {},
      });

      const result = await dispatchWorkerNotification({
        workerId: window.workerId,
        event,
      });

      if (result?.skipped) summary.skipped += 1;
      else summary.sent += 1;
    } catch (error) {
      summary.failed += 1;
      summary.errors.push({
        attendanceWindowId: String(window._id),
        message: error?.message || String(error),
      });
    }
  }

  return summary;
}

async function repeatCheckoutDue(now) {
  if (!requestedTypes.has("CHECKOUT_DUE")) {
    return { sent: 0, failed: 0, skipped: 1, reason: "TYPE_DISABLED" };
  }

  const windows = await WorkerAttendanceWindow.find({
    status: WORKER_ATTENDANCE_WINDOW_STATUS.CHECKED_IN,
    checkedInAt: { $ne: null },
    checkedOutAt: null,
    checkoutOpenAt: { $lte: now },
    checkoutCloseAt: { $gt: now },
    expiresAt: { $gt: now },
  })
    .sort({ checkoutOpenAt: 1, createdAt: 1 })
    .limit(BATCH_SIZE);

  const summary = { sent: 0, failed: 0, skipped: 0, errors: [] };
  for (const window of windows) {
    try {
      const baseEvent = buildCheckoutDueAlert(window, now);
      const event = asTestEvent(baseEvent, {
        type: "CHECKOUT_DUE",
        windowId: String(window._id),
        now,
      });
      const result = await dispatchWorkerNotification({
        workerId: window.workerId,
        event,
      });
      if (result?.skipped) summary.skipped += 1;
      else summary.sent += 1;
    } catch (error) {
      summary.failed += 1;
      summary.errors.push({
        attendanceWindowId: String(window._id),
        message: error?.message || String(error),
      });
    }
  }
  return summary;
}

export function isPriorityAlertTestRepeatEnabled() {
  return ENABLED;
}

export async function processPriorityAlertTestRepeats({ now = new Date() } = {}) {
  if (!ENABLED) {
    return { enabled: false, intervalSeconds: INTERVAL_SECONDS };
  }

  const [checkInReadiness, checkoutDue] = await Promise.all([
    repeatCheckInReadiness(now),
    repeatCheckoutDue(now),
  ]);

  return {
    enabled: true,
    intervalSeconds: INTERVAL_SECONDS,
    checkInReadiness,
    checkoutDue,
  };
}
