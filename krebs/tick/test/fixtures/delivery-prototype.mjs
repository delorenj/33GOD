// Test-only driver for safely retained NOT READY completion code. Not imported by any public entry point.
import { readJson, validateObservation } from "../../delivery/schema.mjs";
import { admit } from "../../delivery/store.mjs";
import { verify } from "../../delivery/verify.mjs";
const [command, action, flag, input, json, ...extra] = process.argv.slice(2);
let result, code;
if (command !== "delivery" || !["admit", "verify"].includes(action) || flag !== "--input" || json !== "--json" || extra.length) {
  result = { version: 1, ok: false, reason: "INVALID_REQUEST" }; code = 2;
} else try {
  const { bytes, value } = readJson(input);
  if (action === "admit") {
    validateObservation(value);
    const admitted = admit(value, bytes);
    result = { version: 1, ok: true, reason: admitted.replay ? "REPLAY" : "ADMITTED", record: admitted.record, replay: admitted.replay }; code = 0;
  } else { result = verify(value); code = result.ok ? 0 : 3; }
} catch (err) {
  const badInput = err.usage || err instanceof SyntaxError;
  result = { version: 1, ok: false, reason: badInput ? "INVALID_REQUEST" : "ADMISSION_REFUSED", detail: String(err.message).slice(0, 300) }; code = badInput ? 2 : 3;
}
process.stdout.write(JSON.stringify(result) + "\n");
process.exitCode = code;
