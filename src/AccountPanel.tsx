import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowClockwise,
  Archive,
  ChatCircleDots,
  Clock,
  Eye,
  Info,
  SunHorizon,
  CheckCircle,
  DownloadSimple,
  PaperPlaneTilt,
  PlugsConnected,
  SignOut,
  UploadSimple,
  UserCircle,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import type { Api } from "./App";
import type { BootstrapResponse, NotificationSettings, OfficialAccount } from "./shared/api";
import { PageHeader } from "./PresentationParts";
import { BriefPreview } from "./BriefPreview";
import { calendarDate } from "./shared/activity";
import { briefTimes, planReviewPath } from "./shared/brief";
import { backupLimit, type BackupReview } from "./shared/backup";
import { BrandPanel } from "./ui/Brand";
import { Dropdown } from "./ui/Dropdown";
import { Skeleton, Spinner } from "./ui/Loading";
import "./account.css";

const explain = (error: unknown) => (error instanceof Error ? error.message : "Please try again.");
const options = briefTimes.map((value) => ({ value, label: value, keywords: value.replace(":", "") }));
type Props = { data: BootstrapResponse; client: Api };
export function LoginPage({ client }: { client: Api }) {
  const [services, setServices] = useState<{ line: boolean; local: boolean }>();
  const [error, setError] = useState(
    new URLSearchParams(window.location.search).has("login") ? "Sign-in didn’t finish. Please try again." : "",
  );
  useEffect(() => {
    client
      .get<{ line: boolean; local: boolean }>("/api/auth/options")
      .then(setServices)
      .catch((e) => setError(explain(e)));
  }, [client]);
  const { pathname, search } = window.location;
  const target = "?returnTo=" + encodeURIComponent(pathname + search === planReviewPath ? planReviewPath : pathname);
  return (
    <BrandPanel>
      <p>Sign in to see your farming plan and inventory on any device.</p>
      {services?.line && (
        <a className="entry-action" href={"/api/auth/login" + target}>
          Continue with LINE <ArrowRight />
        </a>
      )}
      {services?.local && (
        <a className="entry-action" href={"/api/auth/local" + target}>
          Open local account <ArrowRight />
        </a>
      )}
      {!services && !error && <Spinner size={22} />}
      {services && !services.line && <small>LINE Login is unavailable on this site.</small>}
      {error && <p role="alert">{error}</p>}
      {services?.line && <small>Daily messages are optional. Turn them on in Settings.</small>}
    </BrandPanel>
  );
}

const statuses: Record<string, string> = {
  accepted: "Request accepted by LINE",
  pending: "Pending",
  retry: "Retry scheduled",
  failed: "Send failed",
  limited: "LINE quota or rate limit reached",
  cancelled: "Cancelled",
};
function Notifications({ data, client }: Props) {
  const [state, setState] = useState<NotificationSettings>();
  const [bot, setBot] = useState<OfficialAccount>();
  const [busy, setBusy] = useState<"save" | "connect" | "test-connection" | "send-test" | null>(null);
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const latestRead = useRef<symbol | null>(null);
  const zone = data.settings.displayTimeZone;
  const path = "/api/account/notifications";
  const read = useCallback(async () => {
    const id = Symbol();
    latestRead.current = id;
    try {
      const next = await client.get<NotificationSettings>(path);
      if (latestRead.current !== id) return;
      setLoadError("");
      setState(next);
      if (next.friend) setBot(undefined);
    } catch (e) {
      if (latestRead.current === id) setLoadError(explain(e));
    }
  }, [client]);
  useEffect(() => {
    void read();
    return () => { latestRead.current = null; };
  }, [read, zone]);
  // A follow in LINE takes focus away. Refresh on return without racing an in-flight save.
  useEffect(() => {
    if (busy) return;
    const onFocus = () => void read();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [busy, read]);
  async function save(enabled: boolean, time: string) {
    latestRead.current = null;
    setBusy("save");
    setResult("");
    setError("");
    try {
      setState(await client.send<NotificationSettings>("PUT", path, { enabled, time }));
      setLoadError("");
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(null);
    }
  }
  async function run(action: "connect" | "test-connection" | "send-test") {
    latestRead.current = null;
    setBusy(action);
    setError("");
    setResult("");
    try {
      if (action === "connect") {
        const next = await client.get<NotificationSettings>(path);
        setState(next);
        setLoadError("");
        if (next.friend || !next.configured) {
          setBot(undefined);
          return;
        }
        setBot(await client.send<OfficialAccount>("POST", path, { action }));
        return;
      }
      const response = await client.send<{ message: string }>("POST", path, { action });
      setResult(response.message);
    } catch (e) {
      if (action === "connect") setBot(undefined);
      setError(explain(e));
    } finally {
      setBusy(null);
    }
  }
  const canTest = data.user.provider === "LINE" && !!state?.configured;
  const connected = canTest && !!state?.friend;
  const local = data.user.provider === "DEV";
  const connection = local ? "Preview only"
    : !canTest ? "Unavailable" : connected ? "Official Account connected" : "Not connected";
  return (
    <section className="account-panel brief-settings" aria-labelledby="notification-heading" aria-busy={!!busy}>
      <header className="account-title">
        <span className="setting-icon"><ChatCircleDots size={23} weight="duotone" aria-hidden /></span>
        <h2 id="notification-heading">LINE Notifications</h2>
        {state && (
          <span className="connection-status" data-connected={connected} aria-live="polite">
            {local ? <Eye size={15} aria-hidden /> : connected ? <CheckCircle size={15} weight="fill" aria-hidden /> : <PlugsConnected size={15} aria-hidden />}
            {connection}
          </span>
        )}
      </header>
      {!state && !loadError && (
        <div className="brief-loading" role="status" aria-label="Loading LINE settings">
          <Skeleton width="60%" height={36} />
          <Skeleton width="100%" height={40} />
          <Skeleton width="75%" height={38} />
        </div>
      )}
      {state && (
        <>
          <button
            className="brief-switch"
            type="button"
            role="switch"
            aria-checked={state.enabled}
            aria-label="Daily Morning Brief"
            aria-describedby="brief-description"
            disabled={!!busy || (!connected && !state.enabled)}
            onClick={() => void save(!state.enabled, state.time)}
          >
            <SunHorizon size={22} weight="duotone" aria-hidden />
            <span>
              <strong>Daily Morning Brief</strong>
              <small id="brief-description">Daily tasks and Resin, including rest days.</small>
            </span>
            <span className="switch-track" aria-hidden />
          </button>
          {canTest && !state.friend && (
            <div className="brief-connect" aria-live="polite">
              {bot && (bot.webhook === "active" ? <>
                <a className="connect-line" href={"https://line.me/R/ti/p/" + encodeURIComponent(bot.basicId)}
                  target="_blank" rel="noopener noreferrer">
                  Add {bot.displayName} ({bot.basicId}) <ArrowRight aria-hidden />
                </a>
                <small>Use the LINE account you signed in with. Already added it? Block and unblock the bot once to confirm.</small>
              </> : <small>
                {bot.webhook === "off"
                  ? `The webhook for ${bot.displayName} is off. Ask the administrator to turn on Use webhook in LINE Developers.`
                  : `The webhook for ${bot.displayName} does not point to this site. Ask the administrator to verify its URL in LINE Developers.`}
              </small>)}
              <button type="button" className="account-btn" disabled={!!busy} onClick={() => void run("connect")}>
                {busy === "connect" ? <Spinner size={18} /> : bot ? <ArrowClockwise aria-hidden size={18} /> : <PlugsConnected aria-hidden size={18} />}
                {busy === "connect" ? "Checking…" : bot ? "Check again" : "Connect Official Account"}
              </button>
            </div>
          )}
          <div className="brief-time">
            <Clock size={21} weight="duotone" aria-hidden />
            <div>
              <strong>Send time</strong>
              <small>{zone}</small>
            </div>
            <Dropdown
              ariaLabel="Send time"
              value={state.time}
              options={options}
              align="end"
              searchable
              searchPlaceholder="Find time"
              menuMinWidth={175}
              disabled={!!busy || !connected}
              onChange={(v) => void save(state.enabled, v)}
            />
          </div>
          {(connected || state.enabled || state.last) && (
            <div className="brief-schedule" aria-live="polite">
              <small>
                {busy === "save" ? "Saving…" : state.nextAt
                  ? "Next message · " + new Intl.DateTimeFormat("en-GB", {
                      timeZone: zone, dateStyle: "medium", timeStyle: "short",
                    }).format(state.nextAt)
                  : "No message scheduled"}
              </small>
              {state.last && <small>{calendarDate(state.last.day)} · {statuses[state.last.status] ?? state.last.status}</small>}
            </div>
          )}
          <div className="brief-tests">
            <div className="account-actions">
              <button className="account-btn" type="button" disabled={!!busy || !canTest}
                onClick={() => void run("test-connection")}>
                {busy === "test-connection" ? <Spinner size={18} /> : <PlugsConnected aria-hidden size={18} />}
                Test connection
              </button>
              <button className="account-btn" type="button" disabled={!!busy || !connected}
                aria-label="Send test notification" onClick={() => void run("send-test")}>
                {busy === "send-test" ? <Spinner size={18} /> : <PaperPlaneTilt aria-hidden size={18} />}
                <span>Send test<span className="test-suffix"> notification</span></span>
              </button>
            </div>
            <small className="brief-hint">
              <Info size={16} aria-hidden />
              {local ? "Sign in with LINE on the secure site to schedule or test messages."
                : !canTest ? "LINE messaging is unavailable on this site."
                : !connected ? "Add the Official Account to schedule or send a test."
                : "Tests leave your schedule unchanged. Task and Resin actions in LINE update your Dashboard."}
            </small>
            <div role="status">
              {busy === "test-connection" && <small>Checking your LINE connection…</small>}
              {busy === "send-test" && <small>Sending test notification…</small>}
              {result && !error && <p><CheckCircle aria-hidden size={18} />{result}</p>}
            </div>
          </div>
        </>
      )}
      {loadError && (
        <div className="brief-retry">
          <p role="alert">{loadError}</p>
          <button className="account-btn" type="button" disabled={!!busy}
            onClick={() => { setLoadError(""); void read(); }}>
            <ArrowClockwise size={17} aria-hidden /> Retry
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

function Backups({ client, data }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [review, setReview] = useState<{ file: unknown; result: BackupReview }>();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    if (review) dialog.current?.showModal();
  }, [review]);
  async function run(action: string, work: () => Promise<void>) {
    setBusy(action);
    setError("");
    try {
      await work();
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy("");
    }
  }
  const download = () =>
    run("download", async () => {
      const file = await client.get("/api/account/export");
      const url = URL.createObjectURL(new Blob([JSON.stringify(file)], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = "resin-runway-" + new Date().toISOString().slice(0, 10) + ".json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    });
  const preview = (blob: File) =>
    run("review", async () => {
      if (blob.size > backupLimit) throw new Error("Choose a backup up to 8 MiB.");
      let file: unknown;
      try {
        file = JSON.parse(await blob.text());
      } catch {
        throw new Error("Choose a valid JSON backup.");
      }
      const result = await client.send<BackupReview>("POST", "/api/account/restore/preview", { file });
      setReview({ file, result });
    });
  const downloadButton = (
    <button className="account-btn download-backup" disabled={!!busy} onClick={() => void download()}>
      {busy === "download" ? <Spinner size={17} /> : <DownloadSimple size={17} />}Download backup
    </button>
  );
  return (
    <section className="account-panel backup-panel">
      <header className="account-title">
        <span className="setting-icon"><Archive size={23} weight="duotone" aria-hidden /></span>
        <h2>Backup &amp; restore</h2>
      </header>
      <p>Plans, inventory, settings and history in one JSON file.</p>
      <div className="account-actions">
        {downloadButton}
        <button className="account-btn" disabled={!!busy} onClick={() => input.current?.click()}>
          {busy === "review" ? <Spinner size={17} /> : <UploadSimple size={17} />}Restore from file
        </button>
        <input
          hidden
          type="file"
          ref={input}
          accept=".json,application/json"
          onChange={(e) => {
            const blob = e.target.files?.[0];
            e.target.value = "";
            if (blob) void preview(blob);
          }}
        />
      </div>
      {!review && error && <p role="alert">{error}</p>}
      {review && (
        <dialog
          ref={dialog}
          className="restore-dialog"
          aria-labelledby="restore-title"
          onCancel={(e) => {
            if (busy) e.preventDefault();
          }}
          onClose={() => {
            setReview(undefined);
            setError("");
          }}
        >
          <button
            className="account-btn close-review"
            aria-label="Close"
            onClick={() => dialog.current?.close()}
            disabled={!!busy}
          >
            <X />
          </button>
          <h2 id="restore-title">Review backup</h2>
          <p>
            Replace game data for <strong>{data.user.displayName}</strong> ({data.user.provider} ·{" "}
            {data.user.id.slice(-6)}).
          </p>
          <table>
            <thead>
              <tr>
                <th>Records</th>
                <th>Current</th>
                <th>Backup</th>
              </tr>
            </thead>
            <tbody>
              {(["plans", "inventory", "weapons", "checks", "imports"] as const).map((k) => (
                <tr key={k}>
                  <th>{k}</th>
                  <td>{review.result.current[k]}</td>
                  <td>{review.result.incoming[k]}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            Forecast settings and queue order will also be replaced. Your login, role and LINE preferences stay the
            same.
          </p>
          <p>
            <WarningCircle /> This cannot be undone. Save a copy first.
          </p>
          {downloadButton}
          {error && <p role="alert">{error}</p>}
          <div className="account-actions">
            <button className="account-btn" disabled={!!busy} onClick={() => dialog.current?.close()}>
              Cancel
            </button>
            <button
              className="account-btn replace-btn"
              disabled={!!busy}
              onClick={() =>
                void run("apply", async () => {
                  const { accountId, digest, revision } = review.result;
                  await client.send("POST", "/api/account/restore", {
                    file: review.file,
                    confirmation: { accountId, digest, revision, replace: true },
                  });
                  window.location.replace("/settings?restored=1");
                })
              }
            >
              {busy === "apply" ? "Restoring…" : "Replace game data"}
            </button>
          </div>
        </dialog>
      )}
    </section>
  );
}

export function AccountPanel(props: Props) {
  const { user } = props.data;
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const query = new URLSearchParams(window.location.search);
  return (
    <>
      <PageHeader title="Settings">
        <div className="account-identity">
          <UserCircle size={40} weight="duotone" />
          <div>
            <strong>{user.displayName}</strong>
            <small>
              {user.provider === "DEV" ? "Development profile" : "LINE · " + user.id.slice(-6)}
              {user.role === "admin" ? " · Admin" : ""}
            </small>
          </div>
          <button
            className="account-btn"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              props.client
                .send("POST", "/api/auth/logout")
                .then(() => {
                  if (typeof BroadcastChannel !== "undefined") new BroadcastChannel("rr-account").postMessage("logout");
                  window.location.reload();
                })
                .catch((e) => {
                  setError(explain(e));
                  setBusy(false);
                });
            }}
          >
            {busy ? <Spinner size={17} /> : <SignOut size={17} aria-hidden />}
            Sign out
          </button>
        </div>
      </PageHeader>
      {error && <p role="alert">{error}</p>}
      {query.has("restored") && <p role="status">Backup restored.</p>}
      {query.has("login") && <p role="alert">Could not connect with LINE. Please try again.</p>}
      <div className="account-overview">
        <Notifications {...props} />
        <BriefPreview key={props.data.today.day + "-" + props.data.revision} data={props.data} />
        <Backups {...props} />
      </div>
    </>
  );
}
