export const WORKER_NOTIFICATION_TRIGGER_REGISTRY =
  Object.freeze({
    ATTENDANCE_APPROVED: {
      producer:
        "controllers/adminAttendanceApproval.controller.js",
      trigger:
        "ADMIN_ATTENDANCE_APPROVED",
      delivery:
        "ORCHESTRATED",
    },
    ATTENDANCE_REJECTED: {
      producer:
        "controllers/adminAttendanceApproval.controller.js",
      trigger:
        "ADMIN_ATTENDANCE_REJECTED",
      delivery:
        "ORCHESTRATED",
    },
    CHECKIN_READINESS_DUE: {
      producer:
        "services/priorityAlerts/checkInReadinessAlert.service.js",
      trigger:
        "WORKER_ALERT_SCHEDULER",
      delivery:
        "ORCHESTRATED",
    },
    CHECKOUT_DUE: {
      producer:
        "services/priorityAlerts/checkoutDueAlert.service.js",
      trigger:
        "WORKER_ALERT_SCHEDULER",
      delivery:
        "ORCHESTRATED",
    },
    CHECKOUT_OVERDUE: {
      producer:
        "services/priorityAlerts/checkoutOverdueAlert.service.js",
      trigger:
        "WORKER_ALERT_SCHEDULER",
      delivery:
        "ORCHESTRATED",
    },
    WORKER_POOL_OFFER: {
      producer:
        "controllers/intelligence/workerOfferedJobs.controller.js",
      trigger:
        "WORKER_POOL_OFFER_PUBLISHED",
      delivery:
        "ORCHESTRATED",
    },
    WORKER_POOL_OFFER_ACCEPTED: {
      producer:
        "controllers/intelligence/workerOfferedJobs.controller.js",
      trigger:
        "WORKER_POOL_OFFER_ACCEPTED",
      delivery:
        "ORCHESTRATED",
    },
    SITE_EXIT_WARNING: {
      producer:
        "services/vendorNotificationService.js",
      trigger:
        "OUT_OF_RANGE_WARNING",
      delivery:
        "NORMAL_PUSH_CANONICALIZED_TO_IN_APP",
    },
    SITE_EXIT_DETECTED: {
      producer:
        "services/priorityAlerts/siteExitDetectedAlert.service.js",
      trigger:
        "SITE_EXIT_CONFIRMED",
      delivery:
        "ORCHESTRATED",
    },
    SITE_EXIT_ESCALATED: {
      producer:
        "services/priorityAlerts/siteExitLifecycleAlert.service.js",
      trigger:
        "SITE_EXIT_ESCALATION",
      delivery:
        "ORCHESTRATED",
    },
    SITE_RETURNED: {
      producer:
        "services/priorityAlerts/siteExitLifecycleAlert.service.js",
      trigger:
        "SITE_RETURNED",
      delivery:
        "ORCHESTRATED",
    },
    SITE_EXIT_RESOLVED: {
      producer:
        "services/priorityAlerts/siteExitLifecycleAlert.service.js",
      trigger:
        "SITE_EXIT_RESOLVED",
      delivery:
        "ORCHESTRATED",
    },
  });

export const WORKER_NOTIFICATION_TRIGGER_TYPES =
  Object.freeze(
    Object.keys(
      WORKER_NOTIFICATION_TRIGGER_REGISTRY
    )
  );
