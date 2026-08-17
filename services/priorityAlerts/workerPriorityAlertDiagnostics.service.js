export function createPriorityAlertDiagnostics({ alert, workerId, persistedRecord }) {
  return {
    eventId: alert.eventId,
    workerId: String(workerId),
    persistedEventId: String(persistedRecord?._id || ""),
    startedAt: new Date().toISOString(),
    channels: {},
  };
}

export function recordPriorityAlertChannel(diagnostics, channel, result = {}) {
  diagnostics.channels[channel] = {
    ...result,
    recordedAt: new Date().toISOString(),
  };
  return diagnostics;
}

export function logPriorityAlertDiagnostics(diagnostics) {
  console.log("[Warkr Priority Alert][dispatch]", diagnostics);
}
