import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Api } from "./App";
import { MasterSyncPanel } from "./MasterSyncPanel";
import type { SyncHistory, SyncRun } from "./shared/master-sync";

const base: SyncRun = {id:"first",trigger:"manual",origin:"settings",status:"queued",result:null,stage:"Waiting to start",startedAt:"2026-12-02T18:17:00Z",finishedAt:null,liveVersion:null,prereleaseVersion:null,summary:[],error:null};
const empty: SyncHistory = {runs:[],active:null,next:null,latestSuccess:null,nextScheduledAt:"2026-12-03T00:17:00Z"};
describe("Lunaris Settings", () => {
  it("shows an empty history, starts once, follows progress, and shows the committed changes", async () => {
    let data: SyncHistory = empty;
    const get = vi.fn(() => Promise.resolve(data)), send = vi.fn(() => {
      data = {...empty,runs:[base],active:base}; return Promise.resolve({run:base,joined:false});
    });
    const client = {get,send} as unknown as Api, refreshed = vi.fn(() => Promise.resolve());
    render(<MasterSyncPanel client={client} zone="Asia/Bangkok" onUpdated={refreshed}/>);
    expect(await screen.findByText(/No runs recorded/)).toBeInTheDocument();
    expect(screen.getByText("3 Dec 2026, 07:17")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"Sync now"}));
    const busy = await screen.findByRole("button",{name:"Sync in progress"}); expect(busy).toBeDisabled(); fireEvent.click(busy);
    expect(send).toHaveBeenCalledExactlyOnceWith("POST","/api/master-sync/runs");
    data = {...empty,runs:[{ ...base,status:"succeeded",result:"updated",finishedAt:"2026-12-02T18:17:10Z",summary:[
      {category:"Characters",action:"added",count:2,examples:["Anastasya","Danica"]}] }]};
    fireEvent(document,new Event("visibilitychange"));
    expect(await screen.findByText("Succeeded")).toBeVisible();
    fireEvent.click(screen.getByText("2 changes")); expect(screen.getByText("Anastasya, Danica")).toBeVisible();
    expect(refreshed).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button",{name:"Sync now"})).toBeEnabled();
  });
  it("recovers from a history error and appends older scheduled and failed runs via infinite scroll", async () => {
    const succeeded: SyncRun = {...base,trigger:"scheduled",origin:"cron",status:"succeeded",result:"unchanged"};
    const get=vi.fn().mockRejectedValueOnce(new Error("Offline")).mockResolvedValueOnce({...empty,runs:[succeeded],next:"first"})
      .mockResolvedValue({...empty,runs:[{...base,id:"older",status:"failed",result:"error",error:"Lunaris detail request failed with 503"}],next:null});
    render(<MasterSyncPanel client={{get} as unknown as Api} zone="UTC" onUpdated={()=>Promise.resolve()}/>);
    fireEvent.click(within(await screen.findByRole("alert")).getByRole("button",{name:"Retry"}));
    expect(await screen.findByText("Scheduled")).toBeVisible(); expect(screen.getByText("No changes")).toBeVisible();
    fireEvent.click(screen.getByRole("button",{name:"Load older runs"}));
    expect(await screen.findByText("Previous data kept")).toBeVisible();
    expect(screen.getByText("Scheduled")).toBeVisible();
    expect(get).toHaveBeenLastCalledWith("/api/master-sync/runs?before=first");
    await waitFor(() => expect(screen.getByText("All 2 recorded runs shown")).toBeVisible());
  });
});
