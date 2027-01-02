// Start one sized triage run detached from krebs (triage-runner.mjs), as a transient
// systemd user unit: `krebs watch` is Restart=always, so a plain child would die with it,
// and a unit is visible (`systemctl --user list-units 'krebs-triage-*'`) and logged
// (`journalctl --user -u krebs-triage-...`). The unit name carries the ticket key and the
// command id, so a duplicate launch of the same command is refused by systemd itself.

import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { MAX_OPEN_TRIAGE_MS } from "./liveness.mjs";

/**
 * systemd ends a hung run before krebs presumes it dead (MAX_OPEN_TRIAGE_MS) and sends another, so two
 * runs never work one ticket. Far above a real run: the longest, an escalated XL, is two 20 minute walls.
 */
export const RUNTIME_MAX_S = MAX_OPEN_TRIAGE_MS / 1000 - 300;

export const RUNNER = fileURLToPath(new URL("./triage-runner.mjs", import.meta.url));

export function unitName(key, commandId) {
  const clean = String(key ?? "ticket").toLowerCase().replace(/[^a-z0-9-]/g, "-");
  return `krebs-triage-${clean}-${String(commandId ?? "").replace(/[^a-f0-9]/gi, "").slice(0, 8)}`;
}

export function launchArgv(spec, { node = process.execPath, env = process.env } = {}) {
  const unit = unitName(spec.key, spec.commandId);
  const path = env.PATH || `${join(homedir(), ".local", "bin")}:/usr/local/bin:/usr/bin:/bin`;
  return {
    unit,
    argv: [
      "--user", "--collect", "--quiet", `--unit=${unit}`,
      "--property=TimeoutStopSec=30",
      `--property=RuntimeMaxSec=${RUNTIME_MAX_S}`,
      `--setenv=PATH=${path}`,
      `--setenv=HOME=${env.HOME || homedir()}`,
      // The run's session says which launch it is, so its cost goes to this ticket (binding/evidence.mjs).
      `--setenv=KREBS_COMMAND_ID=${spec.commandId}`,
      ...(env.XDG_STATE_HOME ? [`--setenv=XDG_STATE_HOME=${env.XDG_STATE_HOME}`] : []),
      ...(env.TRIAGE_PILOT_JOURNAL_DIR !== undefined ? [`--setenv=TRIAGE_PILOT_JOURNAL_DIR=${env.TRIAGE_PILOT_JOURNAL_DIR}`] : []),
      ...(env.KREBS_STATE_DIR ? [`--setenv=KREBS_STATE_DIR=${env.KREBS_STATE_DIR}`] : []),
      ...(env.TRIAGE_HUB_DIR ? [`--setenv=TRIAGE_HUB_DIR=${env.TRIAGE_HUB_DIR}`] : []),
      ...(env.TRIAGE_STATE_DIR ? [`--setenv=TRIAGE_STATE_DIR=${env.TRIAGE_STATE_DIR}`] : []),
      `--working-directory=${spec.projectPath}`,
      node, "--no-warnings", RUNNER,
      "--project-path", spec.projectPath,
      "--ref", spec.key,
      "--profile", spec.profile || spec.agentId,
      "--agent-id", spec.agentId,
      "--command-id", spec.commandId,
      "--triage-id", spec.triageId,
      "--board-id", spec.boardId,
      "--ticket-id", spec.ticketId,
      // The runner journals triage.end into the tick's own journal (a --journal tick, e.g. a proof run, too).
      ...(spec.journalPath ? ["--journal", spec.journalPath] : []),
    ],
  };
}

/** launchTriage for runTick: starts the unit, returns {unit}; throws when systemd refuses. */
export function systemdLauncher({ spawn = spawnSync, env = process.env } = {}) {
  return async (spec) => {
    const { unit, argv } = launchArgv(spec, { env });
    const r = spawn("systemd-run", argv, { encoding: "utf8", timeout: 30_000 });
    if (r.error) throw new Error(`systemd-run: ${r.error.message}`);
    if (r.status !== 0) throw new Error(`systemd-run ${unit} exited ${r.status}: ${String(r.stderr ?? "").trim().split("\n").pop()}`);
    return { unit };
  };
}

/** The executor krebs tick uses for catch-up triage: sized-cli (default) or bloodbank (the gateway turn). */
export function triageExecutor(env = process.env) {
  return env.KREBS_TRIAGE_EXECUTOR === "bloodbank" ? "bloodbank" : "sized-cli";
}
