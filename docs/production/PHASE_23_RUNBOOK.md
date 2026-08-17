# Warkr production runbook

## Pre-deploy
1. Create a MongoDB snapshot and verify restore credentials.
2. Run `npm ci`, `npm run check:production`, and Node syntax checks.
3. Run the Phase 7 Worker Pool index migration once.
4. Confirm MongoDB is a replica set because financial operations use transactions.
5. Configure allowed dashboard origins and rotate secrets found in prior source archives.

## Smoke test
- `/api/system/health/live` returns 200.
- `/api/system/health/ready` returns 200 and MongoDB state 1.
- Admin creates one draft Execution Job.
- Supervisor sees and releases it.
- Worker checks in from Home, Job Details shows the same session.
- Target checkout produces zero daily hajari.
- Hajari checkout produces one daily earning.
- Target earning credit retry does not duplicate the ledger.
- Settlement lock and payout retry remain idempotent.

## Rollback
1. Disable Execution Job feature flags.
2. Roll back application containers to the previous image.
3. Do not roll back financial records manually; use reversing ledger entries.
4. Restore MongoDB only for catastrophic corruption, never for a normal application rollback.

## Daily operations
Run `npm run reconcile:execution` and investigate every non-zero exit code before payout locking.
