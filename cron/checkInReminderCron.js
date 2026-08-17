import cron from "node-cron";
import VendorUsers from "../models/VendorUsers.js";
import AttendanceSession from "../models/AttendanceSession.js";
import { sendVendorNotification } from "../services/vendorNotificationService.js";

/** IST helpers */
function getISTDateKey() {
    return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

function getISTNow() {
    // "Date object representing IST wall clock time"
    const d = new Date();
    return new Date(d.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
}

function isTimeBetween(now, startH, startM, endH, endM) {
    const cur = now.getHours() * 60 + now.getMinutes();
    const start = startH * 60 + startM;
    const end = endH * 60 + endM;
    return cur >= start && cur <= end;
}

function isTimeAtOrAfter(now, h, m) {
    const cur = now.getHours() * 60 + now.getMinutes();
    return cur >= h * 60 + m;
}

/**
 * Shift windows (your rules)
 * A (07–19) check-in window: 06:00 → 07:45
 * C (10–18) check-in window: 09:00 → 10:45  ✅ UPDATED
 */
const SHIFT_RULES = {
    A: {
        name: "07:00-19:00",
        checkInWindow: { start: [6, 0], end: [7, 45] },
        reminderSlots: [
            { at: [6, 45], type: "CHECKIN_REMINDER_A_0645" },
            { at: [7, 15], type: "CHECKIN_REMINDER_A_0715" },
            { at: [7, 40], type: "CHECKIN_REMINDER_A_0740" },
        ],
        missedAfter: [8, 15],
        missedType: "MISSED_CHECKIN_A",
    },

    C: {
        name: "10:00-18:00",
        checkInWindow: { start: [9, 0], end: [10, 45] }, // ✅ UPDATED
        reminderSlots: [
            { at: [9, 30], type: "CHECKIN_REMINDER_C_0930" },
            { at: [10, 0], type: "CHECKIN_REMINDER_C_1000" },
            { at: [10, 30], type: "CHECKIN_REMINDER_C_1030" },
            { at: [10, 40], type: "CHECKIN_REMINDER_C_1040" },
        ],
        missedAfter: [11, 15],
        missedType: "MISSED_CHECKIN_C",
    },
};

export function initCheckInReminderCron() {
    // every 5 minutes (safe + responsive)
    cron.schedule(
        "*/5 * * * *",
        async () => {
            try {
                const now = getISTNow();
                const dateKey = getISTDateKey();

                // Load active vendors (you can tighten filters later)
                const vendors = await VendorUsers.find({
                    isRestricted: { $ne: true },
                }).select("_id defaultShift assignedLocationIds");

                for (const v of vendors) {
                    const vendorId = v._id;

                    // Skip if no assigned locations (optional policy; comment out if you want reminders anyway)
                    if (!Array.isArray(v.assignedLocationIds) || v.assignedLocationIds.length === 0) {
                        continue;
                    }

                    const shiftKey = (v.defaultShift || "A").toString().toUpperCase() === "C" ? "C" : "A";
                    const rule = SHIFT_RULES[shiftKey];

                    // If already has any session today (OPEN or CLOSED) => already checked-in at least once
                    const alreadyHasSession = await AttendanceSession.exists({
                        vendorId,
                        dateKey,
                        status: { $in: ["OPEN", "CLOSED"] },
                    });

                    if (alreadyHasSession) continue;

                    // --- 1) Reminder slots (only inside window) ---
                    const [wsH, wsM] = rule.checkInWindow.start;
                    const [weH, weM] = rule.checkInWindow.end;

                    const insideWindow = isTimeBetween(now, wsH, wsM, weH, weM);
                    if (insideWindow) {
                        for (const slot of rule.reminderSlots) {
                            const [h, m] = slot.at;

                            // Fire any time AFTER the slot time (cron runs every 5 min)
                            if (isTimeAtOrAfter(now, h, m)) {
                                await sendVendorNotification({
                                    vendorId,
                                    type: slot.type,
                                    title: "Check-in reminder ⏰",
                                    body: `Your shift ${rule.name} is active. Please check-in now.`,
                                    data: {
                                        type: "CHECKIN_REMINDER",
                                        shift: shiftKey,
                                        dateKey,
                                    },
                                    dateKey,
                                    cooldownMinutes: 720, // block repeats for same slot today
                                    maxPerDay: 1,
                                });
                            }
                        }
                    }

                    // --- 2) Missed check-in alert (one-time after window) ---
                    const [mh, mm] = rule.missedAfter;
                    if (isTimeAtOrAfter(now, mh, mm)) {
                        // still no session (double-check)
                        const stillNoSession = await AttendanceSession.exists({
                            vendorId,
                            dateKey,
                            status: { $in: ["OPEN", "CLOSED"] },
                        });

                        if (!stillNoSession) {
                            await sendVendorNotification({
                                vendorId,
                                type: rule.missedType,
                                title: "Check-in missed ⚠️",
                                body: `You did not check-in for shift ${rule.name}. Please contact supervisor if needed.`,
                                data: {
                                    type: "MISSED_CHECKIN",
                                    shift: shiftKey,
                                    dateKey,
                                },
                                dateKey,
                                cooldownMinutes: 1440,
                                maxPerDay: 1,
                            });
                        }
                    }
                }
            } catch (e) {
                console.error("[CRON] checkInReminderCron failed:", e?.message || e);
            }
        },
        { timezone: "Asia/Kolkata" }
    );
}