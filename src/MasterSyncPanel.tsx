import { ArrowsClockwise, CaretRight, ClockCounterClockwise } from "@phosphor-icons/react";
import { useCallback, useEffect, useRef, useState } from "react";

import type { Api } from "./App";
import { isSyncActive, type SyncHistory, type SyncRun, type SyncStart } from "./shared/master-sync";
import { Collapsible } from "./ui/Collapsible";
import { Skeleton, Spinner, SyncHistorySkeleton } from "./ui/Loading";
import { supportsExitMotion } from "./ui/motion";
import "./master-sync.css";

const endpoint = "/api/master-sync/runs";
const statusLabel = { queued: "Queued", running: "Running", succeeded: "Succeeded", failed: "Failed" } as const;

function changeTotal(run: SyncRun) {
  return run.summary.reduce((n, group) => n + group.count, 0);
}

function duration(run: SyncRun) {
  if (!run.finishedAt) return "";
  const seconds = Math.max(0, Math.round((Date.parse(run.finishedAt) - Date.parse(run.startedAt)) / 1000));
  return seconds < 1 ? "Under 1s" : seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

function mergeRuns(latest: readonly SyncRun[], existing: readonly SyncRun[]): SyncRun[] {
  const seen = new Set(latest.map((run) => run.id));
  return [...latest, ...existing.filter((run) => !seen.has(run.id))];
}

function appendRuns(existing: readonly SyncRun[], older: readonly SyncRun[]): SyncRun[] {
  const seen = new Set(existing.map((run) => run.id));
  return [...existing, ...older.filter((run) => !seen.has(run.id))];
}

function RunResult({ run }: { run: SyncRun }) {
  const [expanded, setExpanded] = useState(false);
  if (isSyncActive(run)) return <span>{run.stage}</span>;
  if (run.status === "failed") {
    return (
      <>
        <strong>Previous data kept</strong>
        <small>{run.error || "The sync could not finish."}</small>
        {run.stage && <small>Last step · {run.stage}</small>}
      </>
    );
  }
  if (run.result === "unchanged") return <span>No changes</span>;
  const total = changeTotal(run);
  return (
    <div className="sync-change-disclosure">
      <button
        type="button"
        className="sync-change-toggle"
        aria-expanded={expanded}
        onClick={() => setExpanded((open) => !open)}
      >
        <CaretRight size={13} weight="bold" aria-hidden="true" className={`disclosure-caret${expanded ? " is-open" : ""}`} />
        {total.toLocaleString()} {total === 1 ? "change" : "changes"}
      </button>
      <Collapsible open={expanded}>
        <ul className="sync-change-list">
          {run.summary.map((group) => (
            <li key={group.category + group.action}>
              <strong>{group.category}</strong> · {group.count} {group.action}
              {group.examples.length > 0 && (
                <small>
                  {group.examples.join(", ")}
                  {group.count > group.examples.length ? " and more" : ""}
                </small>
              )}
            </li>
          ))}
        </ul>
      </Collapsible>
    </div>
  );
}

export function MasterSyncPanel({ client, zone, onUpdated }: { client: Api; zone: string; onUpdated: () => Promise<void> }) {
  const [history, setHistory] = useState<SyncHistory | null>(null);
  const [starting, setStarting] = useState(false);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [loadMoreError, setLoadMoreError] = useState("");
  const [notice, setNotice] = useState("");

  const seq = useRef(0);
  const pending = useRef(false);
  const loadingMoreRef = useRef(false);
  const loadedOlderRef = useRef(false);
  const mounted = useRef(true);
  const observed = useRef<string | null>(null);
  const updated = useRef(onUpdated);
  const scrollWrapRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    updated.current = onUpdated;
  }, [onUpdated]);

  const readLatest = useCallback(async () => {
    const request = ++seq.current;
    try {
      const data = await client.get<SyncHistory>(endpoint);
      if (request !== seq.current || !mounted.current) return;
      setHistory((previous) => {
        if (!previous || !loadedOlderRef.current) return data;
        return {
          ...data,
          runs: mergeRuns(data.runs, previous.runs),
          next: previous.next,
        };
      });
      setError("");
      if (data.active) observed.current = data.active.id;
      else if (observed.current) {
        const finished = data.runs.find((r) => r.id === observed.current);
        if (finished && !isSyncActive(finished)) {
          observed.current = null;
          setNotice(
            finished.status === "failed"
              ? "Sync failed. Your previous master data is still available."
              : finished.result === "updated"
                ? "Sync finished. Open the change count in the history for details."
                : "Sync finished. Your master data is up to date.",
          );
          if (finished.result === "updated") {
            void updated.current().catch(() => {
              if (mounted.current) setNotice("Sync finished. Reload the page to refresh the catalog.");
            });
          }
        }
      }
    } catch {
      if (request === seq.current && mounted.current) setError("Sync history could not be loaded.");
    } finally {
      if (request === seq.current && mounted.current) setLoadingInitial(false);
    }
  }, [client]);

  const loadOlder = useCallback(async () => {
    const cursor = history?.next;
    if (!cursor || loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setLoadMoreError("");
    const startedAt = Date.now();
    try {
      const data = await client.get<SyncHistory>(`${endpoint}?before=${encodeURIComponent(cursor)}`);
      if (supportsExitMotion()) {
        const remainingDelay = 200 - (Date.now() - startedAt);
        if (remainingDelay > 0) {
          await new Promise((resolve) => window.setTimeout(resolve, remainingDelay));
        }
      }
      if (!mounted.current) return;
      loadedOlderRef.current = true;
      setHistory((previous) => {
        if (!previous) return data;
        return {
          ...previous,
          runs: appendRuns(previous.runs, data.runs),
          next: data.next,
        };
      });
    } catch {
      if (mounted.current) setLoadMoreError("Older runs could not be loaded.");
    } finally {
      loadingMoreRef.current = false;
      if (mounted.current) setLoadingMore(false);
    }
  }, [client, history?.next]);

  useEffect(() => {
    mounted.current = true;
    void readLatest();
    return () => {
      mounted.current = false;
    };
  }, [readLatest]);

  const delay = history?.active ? 2000 : 60_000;
  useEffect(() => {
    const poll = () => {
      if (!document.hidden) void readLatest();
    };
    const timer = window.setInterval(poll, delay);
    document.addEventListener("visibilitychange", poll);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [readLatest, delay]);

  useEffect(() => {
    if (!history?.next || loadingMore) return;
    const sentinel = sentinelRef.current;
    const root = scrollWrapRef.current;
    if (!sentinel || !root || typeof IntersectionObserver !== "function") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void loadOlder();
        }
      },
      { root, rootMargin: "48px 0px", threshold: 0 },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [history?.next, loadingMore, loadOlder]);

  const start = async () => {
    if (pending.current || history?.active) return;
    pending.current = true;
    setStarting(true);
    setNotice("");
    setError("");
    try {
      const { run, joined } = await client.send<SyncStart>("POST", endpoint);
      if (!mounted.current) return;
      observed.current = run.id;
      setNotice(
        run.status === "failed"
          ? "The sync could not start. See the history for details."
          : joined
            ? "A sync was already requested."
            : "Sync requested. You can leave this page.",
      );
      setHistory((old) => old && { ...old, active: isSyncActive(run) ? run : null, runs: mergeRuns([run], old.runs) });
      await readLatest();
    } catch {
      if (mounted.current) {
        await readLatest();
        setNotice("Could not confirm the sync request. Check the latest run before retrying.");
      }
    } finally {
      pending.current = false;
      if (mounted.current) setStarting(false);
    }
  };

  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en-GB", { timeZone: zone, dateStyle: "medium", timeStyle: "short" });
  } catch {
    formatter = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" });
  }
  const time = (iso: string) => <time dateTime={iso}>{formatter.format(new Date(iso))}</time>;
  const isBusySync = starting || !!history?.active;

  return (
    <section className="master-sync" aria-labelledby="master-sync-title">
      <div className="master-sync-heading">
        <div>
          <p className="sync-eyebrow">Data source · Lunaris</p>
          <h2 id="master-sync-title">Master data</h2>
          <p>Sync released and prerelease characters, weapons, and the materials needed for verified upgrades.</p>
        </div>
        <button
          className="primary sync-now"
          disabled={isBusySync || loadingInitial}
          aria-busy={isBusySync || undefined}
          onClick={() => void start()}
        >
          <ArrowsClockwise size={17} aria-hidden="true" className={isBusySync ? "rr-spinner" : ""} />
          {starting ? "Starting…" : history?.active ? "Sync in progress" : "Sync now"}
        </button>
      </div>
      <div className="sync-schedule">
        <div>
          <span>Last successful sync</span>
          {loadingInitial && !history ? (
            <Skeleton width={150} height={18} radius={5} className="sync-schedule-sk" />
          ) : (
            <strong>{history?.latestSuccess ? time(history.latestSuccess) : history ? "No successful sync yet" : "—"}</strong>
          )}
        </div>
        <div>
          <span>Next scheduled sync · every 6 hours</span>
          {loadingInitial && !history ? (
            <Skeleton width={150} height={18} radius={5} className="sync-schedule-sk" />
          ) : (
            <strong>{history?.nextScheduledAt ? time(history.nextScheduledAt) : "—"}</strong>
          )}
        </div>
      </div>
      {history?.active && (
        <p className="sync-live" role="status">
          <span className="sync-dot is-pulsing" />
          {history.active.stage}
        </p>
      )}
      <div className="sync-history">
        <div className="sync-history-title">
          <h3>
            <ClockCounterClockwise size={17} aria-hidden="true" /> Sync history
          </h3>
          <span>{formatter.resolvedOptions().timeZone}</span>
        </div>
        {error && (
          <p role="alert" className="sync-error">
            {error}{" "}
            <button type="button" onClick={() => { setLoadingInitial(true); void readLatest(); }}>
              Retry
            </button>
          </p>
        )}
        {!history && !error && (
          <div className="sync-loading-block" role="status" aria-live="polite">
            <span className="sync-loading-label">
              <Spinner size={14} /> Loading sync history…
            </span>
            <SyncHistorySkeleton rows={4} />
          </div>
        )}
        {history && !history.runs.length && (
          <p className="sync-empty">No runs recorded yet. Start a sync or wait for the next scheduled check.</p>
        )}
        {history && history.runs.length > 0 && (
          <div ref={scrollWrapRef} className="sync-table-wrap" tabIndex={0} aria-label="Scrollable sync history">
            <table className="sync-table" aria-label="Lunaris sync history">
              <thead>
                <tr>
                  <th scope="col">Started</th>
                  <th scope="col">Trigger</th>
                  <th scope="col">Status</th>
                  <th scope="col">Result and changes</th>
                </tr>
              </thead>
              <tbody>
                {history.runs.map((run) => (
                  <tr key={run.id}>
                    <td>
                      {time(run.startedAt)}
                      <small>{duration(run)}</small>
                    </td>
                    <td>
                      {run.trigger === "scheduled" ? "Scheduled" : "Manual"}
                      {run.origin === "cli" && <small>Command line</small>}
                    </td>
                    <td>
                      <span className={"sync-status sync-" + run.status}>{statusLabel[run.status]}</span>
                    </td>
                    <td>
                      <RunResult run={run} />
                      {run.liveVersion && (
                        <small className="sync-version">
                          Live {run.liveVersion}
                          {run.prereleaseVersion && " · Prerelease " + run.prereleaseVersion}
                        </small>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {loadingMore && (
              <div className="sync-loading-more" role="status" aria-live="polite">
                <SyncHistorySkeleton rows={3} />
                <span className="sync-loading-label">
                  <Spinner size={14} /> Loading older runs…
                </span>
              </div>
            )}
            {loadMoreError && (
              <p role="alert" className="sync-error">
                {loadMoreError}{" "}
                <button type="button" onClick={() => void loadOlder()}>
                  Retry
                </button>
              </p>
            )}
            {history.next && !loadingMore && (
              <div ref={sentinelRef} className="sync-infinite-sentinel">
                <button type="button" className="subtle-button sync-load-more" onClick={() => void loadOlder()}>
                  Load older runs
                </button>
              </div>
            )}
            {!history.next && loadedOlderRef.current && (
              <p className="sync-end">All {history.runs.length} recorded runs shown</p>
            )}
          </div>
        )}
      </div>
      <p className="sync-notice" aria-live="polite">
        {notice}
      </p>
    </section>
  );
}
