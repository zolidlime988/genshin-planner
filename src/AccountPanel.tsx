import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowClockwise,
  Bell,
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
import { toLocalAssetUrl } from "./shared/assets";
import { briefTimes, morningBrief, planReviewPath } from "./shared/brief";
import { backupLimit, type BackupReview } from "./shared/backup";
import { Dropdown } from "./ui/Dropdown";
import { Skeleton, Spinner } from "./ui/Loading";
import "./account.css";

const explain = (error: unknown) => (error instanceof Error ? error.message : "Please try again.");
const options = briefTimes.map((value) => ({ value, label: value }));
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
    <main className="login-surface">
      <section className="login-panel">
        <img src="/assets/resin-runway-icon.svg#header" alt="" width="78" height="78" />
        <h1>Resin Runway</h1>
        <p>Sign in to see your farming plan and inventory on any device.</p>
        {services?.line && (
          <a className="login-action" href={"/api/auth/login" + target}>
            Continue with LINE <ArrowRight />
          </a>
        )}
        {services?.local && (
          <a className="login-action" href={"/api/auth/local" + target}>
            Open local account <ArrowRight />
          </a>
        )}
        {!services && !error && <Spinner size={22} />}
        {services && !services.line && <small>LINE Login is unavailable on this site.</small>}
        {error && <p role="alert">{error}</p>}
        {services?.line && <small>Daily messages are optional. Turn them on in Settings.</small>}
      </section>
    </main>
  );
}

function BriefImage({ src }: { src: string | null }) {
  const path = toLocalAssetUrl(src);
  return path ? (
    <img
      key={path}
      alt=""
      src={path}
      onError={(event) => {
        event.currentTarget.hidden = true;
      }}
    />
  ) : null;
}

function BriefPreview({ data }: Pick<Props, "data">) {
  const brief = morningBrief(data);
  return (
    <aside className="brief-preview" aria-label="LINE message preview">
      <span className="account-kicker">Message preview · Use buttons in LINE</span>
      <article>
        <header>
          <small>RESIN RUNWAY &nbsp;/&nbsp; MORNING BRIEF</small>
          <h3>Today’s farming</h3>
          <div className="brief-metrics">
            {brief.metrics.map((m) => (
              <div key={m.label}>
                <b>{m.label}</b>
                <strong>
                  {m.value} <span>/ {m.total}</span>
                </strong>
                <progress value={m.value} max={m.total || 1} aria-label={m.label} />
              </div>
            ))}
          </div>
        </header>
        <div className="brief-day">
          <b>Game day · {brief.day}</b>
          <span>{brief.reset}</span>
        </div>
        {brief.groups.map((group) => (
          <section className="brief-group" key={group.id}>
            <div className="brief-identity">
              <BriefImage src={group.portrait} />
              <strong>{group.character}</strong>
              {group.badge && (
                <b style={{ color: group.badge.color, background: group.badge.background }}>{group.badge.label}</b>
              )}
            </div>
            {group.rows.map((row) => (
              <div className="brief-task" data-checked={row.checked} key={row.id}>
                <BriefImage src={row.icon} />
                <div>
                  <strong>{row.material}</strong>
                  <span>{row.activity}</span>
                  {row.discounted && <span>Discounted</span>}
                  <b className="brief-task-button">{row.button}</b>
                </div>
                <div>
                  <b>{row.runs}</b>
                  <span>{row.resin}</span>
                </div>
              </div>
            ))}
          </section>
        ))}
        {brief.showEmpty && <p>{brief.empty}</p>}
        {brief.more > 0 && <p>+{brief.more} more on Dashboard</p>}
        <footer>
          {brief.resinButton && <b className="brief-resin-button">{brief.resinButton}</b>}
          {brief.hasPlans && <a className="brief-review" href={planReviewPath}>Mark plan as done</a>}
          <a href="/inventory">Record drops in Inventory</a>
          <a href="/">Open Dashboard</a>
        </footer>
      </article>
    </aside>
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
  const zone = data.settings.displayTimeZone;
  const path = "/api/account/notifications";
  useEffect(() => {
    let live = true;
    const read = () =>
      void client
        .get<NotificationSettings>(path)
        .then((next) => {
          if (live) {
            setState(next);
            if (next.friend) setBot(undefined);
          }
        })
        .catch((e) => {
          if (live) setError(explain(e));
        });
    void read();
    window.addEventListener("focus", read);
    return () => {
      live = false;
      window.removeEventListener("focus", read);
    };
  }, [client, zone]);
  async function save(enabled: boolean, time: string) {
    setBusy("save");
    setResult("");
    setError("");
    try {
      setState(await client.send<NotificationSettings>("PUT", path, { enabled, time }));
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(null);
    }
  }
  async function run(action: "connect" | "test-connection" | "send-test") {
    setBusy(action);
    setError("");
    setResult("");
    try {
      if (action === "connect") {
        const next = await client.get<NotificationSettings>(path);
        setState(next);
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
  const label =
    data.user.provider === "DEV"
      ? "Preview only on local accounts"
      : !state?.configured
        ? "LINE messaging is unavailable"
        : connected
          ? "Official Account connected"
          : "Add the Official Account to receive messages";
  return (
    <section className="account-panel brief-settings">
      <div className="account-controls">
        <div className="account-title">
          <Bell size={23} weight="duotone" />
          <h2>LINE Notifications</h2>
        </div>
        <p>Get your remaining farming tasks and Resin budget in one daily LINE message, even on days with no tasks.</p>
        {!state && !error && <Skeleton width="90%" height={80} />}
        {state && (
          <>
            <div className="brief-switch">
              <div>
                <strong>Daily Morning Brief</strong>
                <small aria-live="polite">{label}</small>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={state.enabled}
                aria-label="Daily Morning Brief"
                disabled={!!busy || (!connected && !state.enabled)}
                onClick={() => void save(!state.enabled, state.time)}
              >
                <span />
              </button>
            </div>
            {canTest && !state.friend && (
              <div className="brief-connect" aria-live="polite">
                {bot && (bot.webhook === "active" ? <>
                  <a className="connect-line" href={"https://line.me/R/ti/p/" + encodeURIComponent(bot.basicId)}
                    target="_blank" rel="noopener noreferrer">
                    Add {bot.displayName} ({bot.basicId}) <ArrowRight aria-hidden />
                  </a>
                  <small>Use the same LINE account you signed in with. If you already added this account, block and unblock it once so LINE confirms the connection.</small>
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
              <div>
                <strong>Send time</strong>
                <small>{zone} · Display timezone</small>
              </div>
              <Dropdown
                ariaLabel="Send time"
                value={state.time}
                options={options}
                disabled={!!busy || !connected}
                onChange={(v) => void save(state.enabled, v)}
              />
            </div>
            <small aria-live="polite">
              {busy === "save"
                ? "Saving…"
                : state.nextAt
                  ? "Next message · " +
                    new Intl.DateTimeFormat("en-GB", {
                      timeZone: zone,
                      dateStyle: "medium",
                      timeStyle: "short",
                    }).format(state.nextAt)
                  : "No message scheduled"}
            </small>
            {state.last && (
              <small>
                {state.last.day} · {statuses[state.last.status]}
              </small>
            )}
            <div className="brief-tests">
              <div className="account-actions">
                <button className="account-btn" type="button" disabled={!!busy || !canTest}
                  onClick={() => void run("test-connection")}>
                  {busy === "test-connection" ? <Spinner size={18} /> : <PlugsConnected aria-hidden size={18} />}
                  Test connection
                </button>
                <button className="account-btn" type="button" disabled={!!busy || !connected}
                  onClick={() => void run("send-test")}>
                  {busy === "send-test" ? <Spinner size={18} /> : <PaperPlaneTilt aria-hidden size={18} />}
                  Send test notification
                </button>
              </div>
              <small>
                {data.user.provider === "DEV"
                  ? "Sign in with LINE on the HTTPS site to run these tests."
                  : "Test connection sends nothing. Sending a test leaves daily delivery unchanged. Tapping task or Resin buttons in LINE updates your real Dashboard."}
              </small>
              <div role="status">
                {busy === "test-connection" && <small>Checking your LINE connection…</small>}
                {busy === "send-test" && <small>Sending test notification…</small>}
                {result && !error && <p><CheckCircle aria-hidden size={18} />{result}</p>}
              </div>
            </div>
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
      <BriefPreview data={data} />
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
    <button className="account-btn" disabled={!!busy} onClick={() => void download()}>
      {busy === "download" ? <Spinner size={17} /> : <DownloadSimple size={17} />}Download backup
    </button>
  );
  return (
    <section className="account-panel backup-panel">
      <div>
        <h2>Backup &amp; restore</h2>
        <p>Save your plans, inventory, settings and history in one JSON file.</p>
      </div>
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
      <section className="account-panel account-identity">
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
          <SignOut size={17} />
          Sign out
        </button>
      </section>
      {error && <p role="alert">{error}</p>}
      {query.has("restored") && <p role="status">Backup restored.</p>}
      {query.has("login") && <p role="alert">Could not connect with LINE. Please try again.</p>}
      <Notifications {...props} />
      <Backups {...props} />
    </>
  );
}
