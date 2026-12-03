import { ArrowsClockwise, ClockCounterClockwise } from "@phosphor-icons/react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Api } from "./App";
import { isSyncActive, type SyncHistory, type SyncRun, type SyncStart } from "./shared/master-sync";
import "./master-sync.css";

const endpoint = "/api/master-sync/runs";
const statusLabel = { queued: "Queued", running: "Running", succeeded: "Succeeded", failed: "Failed" } as const;
function changeTotal(run: SyncRun) { return run.summary.reduce((n, group) => n + group.count, 0); }
function duration(run: SyncRun) {
  if (!run.finishedAt) return "";
  const seconds = Math.max(0, Math.round((Date.parse(run.finishedAt) - Date.parse(run.startedAt)) / 1000));
  return seconds < 1 ? "Under 1s" : seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}
function RunResult({ run }: { run: SyncRun }) {
  if (isSyncActive(run)) return <span>{run.stage}</span>;
  if (run.status === "failed") return <><strong>Previous data kept</strong><small>{run.error || "The sync could not finish."}</small>{run.stage && <small>Last step · {run.stage}</small>}</>;
  if (run.result === "unchanged") return <span>No changes</span>;
  const total = changeTotal(run);
  return <details><summary>{total.toLocaleString()} {total === 1 ? "change" : "changes"}</summary>
    <ul>{run.summary.map((group) => <li key={group.category + group.action}><strong>{group.category}</strong> · {group.count} {group.action}
      {group.examples.length > 0 && <small>{group.examples.join(", ")}{group.count > group.examples.length ? " and more" : ""}</small>}</li>)}</ul></details>;
}
export function MasterSyncPanel({ client, zone, onUpdated }: { client: Api; zone: string; onUpdated: () => Promise<void> }) {
  const [history, setHistory] = useState<SyncHistory | null>(null), [cursor, setCursor] = useState<string | null>(null);
  const [starting, setStarting] = useState(false), [loading, setLoading] = useState(true);
  const [error, setError] = useState(""), [notice, setNotice] = useState("");
  const seq = useRef(0), pending = useRef(false), mounted = useRef(true), observed = useRef<string | null>(null), updated = useRef(onUpdated);
  useEffect(() => { updated.current = onUpdated; }, [onUpdated]);
  const read = useCallback(async () => {
    const request = ++seq.current;
    try {
      const data = await client.get<SyncHistory>(endpoint + (cursor ? "?before=" + encodeURIComponent(cursor) : ""));
      if (request !== seq.current || !mounted.current) return;
      setHistory(data); setError("");
      if (data.active) observed.current = data.active.id;
      else if (observed.current) {
        const finished = data.runs.find((r) => r.id === observed.current);
        if (finished && !isSyncActive(finished)) {
          observed.current = null;
          setNotice(finished.status === "failed" ? "Sync failed. Your previous master data is still available." :
            finished.result === "updated" ? "Sync finished. Open the change count in the history for details." : "Sync finished. Your master data is up to date.");
          if (finished.result === "updated") void updated.current().catch(() => {
            if (mounted.current) setNotice("Sync finished. Reload the page to refresh the catalog.");
          });
        }
      }
    } catch { if (request === seq.current && mounted.current) setError("Sync history could not be loaded."); }
    finally { if (request === seq.current && mounted.current) setLoading(false); }
  }, [client, cursor]);
  useEffect(() => {
    mounted.current = true;
    void read();
    return () => { mounted.current = false; };
  }, [read]);
  const delay = history?.active ? 2000 : 60_000;
  useEffect(() => {
    const poll = () => { if (!document.hidden) void read(); };
    const timer = window.setInterval(poll, delay);
    document.addEventListener("visibilitychange",poll);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange",poll); };
  }, [read, delay]);
  const start = async () => {
    if (pending.current || history?.active) return;
    pending.current = true; setStarting(true); setNotice(""); setError("");
    try {
      const { run, joined } = await client.send<SyncStart>("POST",endpoint);
      if (!mounted.current) return;
      observed.current = run.id;
      setNotice(run.status === "failed" ? "The sync could not start. See the history for details." : joined ? "A sync was already requested." : "Sync requested. You can leave this page.");
      setHistory((old) => old && ({ ...old, active: isSyncActive(run) ? run : null, runs: [run, ...old.runs.filter((r) => r.id !== run.id)].slice(0,10) }));
      if (cursor) setCursor(null); else await read();
    } catch { if (mounted.current) { await read(); setNotice("Could not confirm the sync request. Check the latest run before retrying."); } }
    finally { pending.current = false; if (mounted.current) setStarting(false); }
  };
  let formatter: Intl.DateTimeFormat;
  try { formatter = new Intl.DateTimeFormat("en-GB",{ timeZone: zone, dateStyle: "medium",timeStyle: "short" }); }
  catch { formatter = new Intl.DateTimeFormat("en-GB",{timeZone:"UTC",dateStyle:"medium",timeStyle:"short"}); }
  const time = (iso: string) => <time dateTime={iso}>{formatter.format(new Date(iso))}</time>;
  const changePage = (id: string | null) => { setLoading(true); setCursor(id); };
  return <section className="master-sync" aria-labelledby="master-sync-title">
    <div className="master-sync-heading"><div><p className="sync-eyebrow">Data source · Lunaris</p><h2 id="master-sync-title">Master data</h2>
      <p>Sync released and prerelease characters, weapons, and the materials needed for verified upgrades.</p></div>
      <button className="gold sync-now" disabled={starting || !!history?.active || loading} onClick={() => void start()}>
        <ArrowsClockwise size={17} aria-hidden="true" />{starting ? "Starting…" : history?.active ? "Sync in progress" : "Sync now"}</button></div>
    <div className="sync-schedule"><div><span>Last successful sync</span><strong>{history?.latestSuccess ? time(history.latestSuccess) : history ? "No successful sync yet" : "—"}</strong></div>
      <div><span>Next scheduled sync · every 6 hours</span><strong>{history?.nextScheduledAt ? time(history.nextScheduledAt) : "—"}</strong></div></div>
    {history?.active && <p className="sync-live" role="status"><span className="sync-dot" />{history.active.stage}</p>}
    <div className="sync-history"><div className="sync-history-title"><h3><ClockCounterClockwise size={17} aria-hidden="true" /> Sync history</h3>
      <span>{formatter.resolvedOptions().timeZone}</span></div>
      {error && <p role="alert" className="sync-error">{error} <button type="button" onClick={() => void read()}>Retry</button></p>}
      {!history && !error && <p className="sync-empty" role="status">Loading sync history…</p>}
      {history && !history.runs.length && <p className="sync-empty">No runs recorded yet. Start a sync or wait for the next scheduled check.</p>}
      {history && history.runs.length > 0 && <div className="sync-table-wrap"><table className="sync-table" aria-label="Lunaris sync history"><thead><tr>
        <th scope="col">Started</th><th scope="col">Trigger</th><th scope="col">Status</th><th scope="col">Result and changes</th></tr></thead>
        <tbody>{history.runs.map((run) => <tr key={run.id}><td>{time(run.startedAt)}<small>{duration(run)}</small></td>
          <td>{run.trigger === "scheduled" ? "Scheduled" : "Manual"}{run.origin === "cli" && <small>Command line</small>}</td>
          <td><span className={"sync-status sync-" + run.status}>{statusLabel[run.status]}</span></td>
          <td><RunResult run={run} />{run.liveVersion && <small className="sync-version">Live {run.liveVersion}{run.prereleaseVersion && " · Prerelease " + run.prereleaseVersion}</small>}</td></tr>)}</tbody></table></div>}
      {(cursor || history?.next) && <div className="sync-pagination">{cursor && <button disabled={loading} onClick={() => changePage(null)}>Latest runs</button>}
        {history?.next && <button disabled={loading} onClick={() => changePage(history.next)}>Older runs</button>}</div>}
    </div><p className="sync-notice" aria-live="polite">{notice}</p>
  </section>;
}
