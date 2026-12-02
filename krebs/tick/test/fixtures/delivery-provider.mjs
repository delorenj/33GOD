// Disposable provider for real delivery CLI fixtures; GETs only, no production endpoints.
import { createServer } from "node:http";
import { readFileSync, appendFileSync } from "node:fs";
const [file, calls] = process.argv.slice(2);
const server = createServer((req, res) => {
  appendFileSync(calls, `${req.method} ${req.url}\n`);
  const f = JSON.parse(readFileSync(file, "utf8"));
  res.setHeader("content-type", "application/json");
  if (req.method !== "GET") { res.statusCode = 405; res.end("{}"); return; }
  const t = f.authority.ticket;
  const prefix = `/api/v1/workspaces/${t.workspace}/projects/${t.board}`;
  const authority = { kind: "krebs-delivery-authority", ...f.authority };
  if (req.url === `${prefix}/issues/${t.ticket}/`) res.end(JSON.stringify({ id: t.ticket, project: t.board, sequence_id: 1, state: f.lane ?? "done", labels: f.human ? ["human"] : f.review ? ["review"] : [] }));
  else if (req.url === `${prefix}/labels/`) res.end(JSON.stringify([{ id: "human", name: "lifecycle:human" }, { id: "review", name: "lifecycle:review" }]));
  else if (req.url === `${prefix}/states/`) res.end(JSON.stringify([{ id: "done", name: "Done", group: "completed" }, { id: "ip", name: "In Progress", group: "started" }, { id: "todo", name: "Todo", group: "unstarted" } ]));
  else if (req.url.split("?")[0] === `${prefix}/issues/`) res.end(JSON.stringify([{ id: t.ticket, project: t.board, sequence_id: 1, state: f.lane ?? "ip", labels: f.human ? ["human"] : f.review ? ["review"] : [], sort_order: 1, updated_at: "2026-01-01T00:00:00Z", archived_at: f.archived ? "2026-01-01T00:00:00Z" : null }]));
  else if (req.url === `${prefix}/issues/${t.ticket}/comments/`) res.end(JSON.stringify(f.missing ? [] : [{ id: "declaration-1", actor: f.actor ?? "fixture-native-owner", comment_html: `<pre data-krebs-delivery="1">${JSON.stringify(authority)}</pre>` }]));
  else { res.statusCode = 404; res.end("{}"); }
});
server.listen(0, "127.0.0.1", () => process.stdout.write(`${server.address().port}\n`));
