import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";
import { r2AssetStore } from "./server/assets/store";
import { d1MasterDB } from "./server/master-sync/db";
import { runMasterSync } from "./server/master-sync/runner";
import { catalogStep, type Checkpoint } from "./server/master-sync/source";

export { default } from "./worker";

export class MasterSyncWorkflow extends WorkflowEntrypoint<Env, { runId: string }> {
  override async run(event: WorkflowEvent<{ runId: string }>, step: WorkflowStep) {
    const checkpoint: Checkpoint = async <T>(name: string, work: () => Promise<T>) => JSON.parse(await step.do(name,
      // A new version can appear before its catalogs. Space cron retries out
      // while keeping manual sync responsive and staying inside the run lease.
      { retries: name === catalogStep && event.payload.runId.startsWith("cron-")
        ? { limit: 3, delay: "5 minutes", backoff: "exponential" }
        : { limit: 2, delay: "3 seconds", backoff: "exponential" }, timeout: "3 minutes" },
      async () => JSON.stringify(await work()))) as T;
    await runMasterSync(d1MasterDB(this.env.RESIN_DB), event.payload.runId, {
      step: checkpoint,
      ...(this.env.RESIN_ASSETS ? { assets: r2AssetStore(this.env.RESIN_ASSETS) } : {}),
    });
  }
}
