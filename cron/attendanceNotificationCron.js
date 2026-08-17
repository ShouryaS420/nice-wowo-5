import cron from "node-cron";
import AttendanceSession from "../models/AttendanceSession.js";
import VendorUsers from "../models/VendorUsers.js";
import { sendVendorNotification } from "../services/vendorNotificationService.js";

function getISTDateKey() {
    return new Date().toLocaleDateString("en-CA", {
        timeZone: "Asia/Kolkata",
    });
}

function getISTTime() {
    const d = new Date();
    return new Date(
        d.toLocaleString("en-US", { timeZone: "Asia/Kolkata" })
    );
}

export function initAttendanceNotificationCron() {

    cron.schedule("*/10 * * * *", async () => {

        try {

            const now = getISTTime();
            const dateKey = getISTDateKey();

            const vendors = await VendorUsers.find({
                isRestricted: false,
            }).select("_id defaultShift");

            for (const v of vendors) {

                const openSession = await AttendanceSession.findOne({
                    vendorId: v._id,
                    dateKey,
                    status: "OPEN",
                });

                if (!openSession) continue;

                const shift = v.defaultShift || "A";

                let expectedEnd;

                if (shift === "A") {
                    expectedEnd = new Date(now);
                    expectedEnd.setHours(19, 20, 0, 0);
                } else {
                    expectedEnd = new Date(now);
                    expectedEnd.setHours(18, 20, 0, 0);
                }

                if (now > expectedEnd) {

                    await sendVendorNotification({
                        vendorId: v._id,
                        type: "MISSED_CHECKOUT",
                        title: "Checkout pending ⏰",
                        body: "You are still checked-in. Please checkout.",
                        data: {
                            type: "MISSED_CHECKOUT",
                            sessionId: String(openSession._id),
                        },
                        dateKey,
                    });

                }

            }

        } catch (e) {
            console.error("attendanceNotificationCron error", e);
        }

    }, {
        timezone: "Asia/Kolkata"
    });

}