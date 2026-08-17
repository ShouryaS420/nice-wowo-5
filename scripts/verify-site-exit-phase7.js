const mode = String(process.env.SITE_EXIT_ROLLOUT_MODE || "ENFORCE").toUpperCase();
const allowed = new Set(["OFF", "LOG_ONLY", "PILOT", "ENFORCE"]);
if (!allowed.has(mode)) {
  console.error(`[Site Exit Phase 7] Invalid SITE_EXIT_ROLLOUT_MODE=${mode}`);
  process.exit(1);
}
if (mode === "PILOT") {
  const workers = String(process.env.SITE_EXIT_PILOT_WORKER_IDS || "").trim();
  const sites = String(process.env.SITE_EXIT_PILOT_SITE_IDS || "").trim();
  if (!workers && !sites) {
    console.error("[Site Exit Phase 7] PILOT mode requires SITE_EXIT_PILOT_WORKER_IDS or SITE_EXIT_PILOT_SITE_IDS.");
    process.exit(1);
  }
}
console.log(`[Site Exit Phase 7] OK — rollout mode ${mode}`);
