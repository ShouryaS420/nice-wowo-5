import "dotenv/config";
import { connectDatabase } from "../../config/database.js";
import { runExecutionFinancialReconciliation } from "../../services/reconciliation/executionFinancialReconciliation.service.js";
await connectDatabase();
const result = await runExecutionFinancialReconciliation({ dateKey: process.argv[2], dryRun: true });
console.log(JSON.stringify(result, null, 2));
process.exit(result.success ? 0 : 2);
