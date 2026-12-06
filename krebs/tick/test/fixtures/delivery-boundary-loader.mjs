// TEST ONLY: replace the native-owner adapter at the subprocess loader boundary.
// No production flag or entry point imports this file. This exercises verifier
// mechanics with synthetic trusted inputs, NEVER native acceptance readiness.
import { registerHooks } from "node:module";
registerHooks({
  resolve(specifier, context, next) {
    const resolved = next(specifier, context);
    if (resolved.url.endsWith("/tick/delivery/native.mjs")) return {url: new URL("./delivery-trusted-boundary.mjs", import.meta.url).href, shortCircuit: true};
    return resolved;
  },
});
