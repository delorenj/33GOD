// Zero-dependency consumer seam; run with Node >=22 and a separately pinned Krebs runtime.
import { spawnSync } from "node:child_process";
const [runtime, cli, input] = process.argv.slice(2);
const result = spawnSync(runtime, [cli, "delivery", "verify", "--input", input, "--json"], {
  encoding: "utf8", timeout: 45_000, maxBuffer: 2_000_000,
});
let response;
try { response = JSON.parse(result.stdout); } catch { process.exit(1); }
if (result.error || result.signal || response.version !== 1 || response.ok !== (result.status === 0)) process.exit(1);
process.stdout.write(JSON.stringify({ callerNode: process.version, status: result.status, response }));
process.exitCode = result.status;
