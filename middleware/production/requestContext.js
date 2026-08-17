import crypto from "crypto";

export function requestContext(req, res, next) {
  const incoming = String(req.headers["x-request-id"] || "").trim();
  const requestId = incoming || crypto.randomUUID();
  const startedAt = Date.now();
  req.requestId = requestId;
  res.setHeader("x-request-id", requestId);
  res.on("finish", () => {
    const durationMs = Date.now() - startedAt;
    const record = {
      level: res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info",
      event: "http_request",
      requestId,
      method: req.method,
      path: req.originalUrl?.split("?")[0],
      statusCode: res.statusCode,
      durationMs,
      actorId: req.user?._id || req.vendorUser?._id || req.admin?._id || null,
      timestamp: new Date().toISOString(),
    };
    console.log(JSON.stringify(record));
  });
  next();
}
