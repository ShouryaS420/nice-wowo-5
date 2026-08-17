import cron from "node-cron";
import VendorUsers from "../models/VendorUsers.js";
import AttendanceSession from "../models/AttendanceSession.js";
import { sendVendorNotification, getISTDateKey } from "../services/vendorNotificationService.js";

function getISTNow() {
    const d = new Date();
    return new Date(d.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
}

function isTimeAtOrAfter(now, h, m) {
    return now.getHours() * 60 + now.getMinutes() >= h * 60 + m;
}

const RULES = {
    A: {
        name: "07:00–19:00",
        reminders: [
            { at: [18, 50], type: "CHECKOUT_REMINDER_A_1850" },
            { at: [19, 5], type: "CHECKOUT_REMINDER_A_1905" },
            { at: [19, 20], type: "CHECKOUT_REMINDER_A_1920" },
        ],
        overdueAt: [20, 0],
        overdueType: "CHECKOUT_OVERDUE_A",
    },
    C: {
        name: "10:00–18:00",
        reminders: [
            { at: [17, 50], type: "CHECKOUT_REMINDER_C_1750" },
            { at: [18, 5], type: "CHECKOUT_REMINDER_C_1805" },
            { at: [18, 20], type: "CHECKOUT_REMINDER_C_1820" },
        ],
        overdueAt: [19, 0],
        overdueType: "CHECKOUT_OVERDUE_C",
    },
};

export function initCheckOutReminderCron() {
    cron.schedule(
        "*/5 * * * *",
        async () => {
            try {
                const now = getISTNow();
                const dateKey = getISTDateKey();

                const vendors = await VendorUsers.find({ isRestricted: { $ne: true } })
                    .select("_id defaultShift assignedLocationIds");

                for (const v of vendors) {
                    const vendorId = v._id;

                    // optional: only if assigned locations exist
                    if (!Array.isArray(v.assignedLocationIds) || v.assignedLocationIds.length === 0) continue;

                    const shiftKey = String(v.defaultShift || "A").toUpperCase() === "C" ? "C" : "A";
                    const rule = RULES[shiftKey];

                    // Need OPEN session today
                    const open = await AttendanceSession.findOne({ vendorId, dateKey, status: "OPEN" })
                        .select("_id checkInAt sessionNo");
                    if (!open) continue;

                    // Reminders
                    for (const slot of rule.reminders) {
                        const [h, m] = slot.at;
                        if (isTimeAtOrAfter(now, h, m)) {
                            await sendVendorNotification({
                                vendorId,
                                type: slot.type,
                                title: "Checkout reminder ⏳",
                                body: `Your shift ${rule.name} is ending. Please checkout now.`,
                                data: { type: "CHECKOUT_REMINDER", shift: shiftKey, dateKey },
                                dateKey,
                                cooldownMinutes: 720,
                                maxPerDay: 1,
                                meta: { sessionId: String(open._id), sessionNo: open.sessionNo || null },
                            });
                        }
                    }

                    // Overdue alert
                    const [oh, om] = rule.overdueAt;
                    if (isTimeAtOrAfter(now, oh, om)) {
                        await sendVendorNotification({
                            vendorId,
                            type: rule.overdueType,
                            title: "Checkout pending ⚠️",
                            body: `You are still checked-in. Please checkout to complete today’s attendance.`,
                            data: { type: "CHECKOUT_OVERDUE", shift: shiftKey, dateKey },
                            dateKey,
                            cooldownMinutes: 1440,
                            maxPerDay: 1,
                            meta: { sessionId: String(open._id) },
                        });
                    }
                }
            } catch (e) {
                console.error("[CRON] checkOutReminderCron failed:", e?.message || e);
            }
        },
        { timezone: "Asia/Kolkata" }
    );
}