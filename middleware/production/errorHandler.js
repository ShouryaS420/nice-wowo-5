export function notFoundHandler(req, res) {
  res.status(404).json({ success: false, code: "ROUTE_NOT_FOUND", message: "Route not found.", requestId: req.requestId });
}

export function errorHandler(err, req, res, _next) {
  const status = Number(err?.statusCode || err?.status || 500);
  const safeStatus = status >= 400 && status <= 599 ? status : 500;
  console.error(JSON.stringify({ level: "error", event: "unhandled_error", requestId: req.requestId, method: req.method, path: req.originalUrl, code: err?.code || "INTERNAL_SERVER_ERROR", message: err?.message, stack: process.env.NODE_ENV === "production" ? undefined : err?.stack, timestamp: new Date().toISOString() }));
  res.status(safeStatus).json({ success: false, code: err?.code || "INTERNAL_SERVER_ERROR", message: safeStatus >= 500 ? "Something went wrong." : err?.message || "Request failed.", requestId: req.requestId });
}
