import "server-only";
import { after } from "next/server";
import { processDueNotifications } from "./process";

/** Runs the outbox worker once. Never throws: pg_cron picks up anything left within a minute. */
async function runWorker(): Promise<void> {
  try {
    await processDueNotifications();
  } catch (error) {
    console.error("[notifications] run after response failed:", error instanceof Error ? error.message : "unknown error");
  }
}

/**
 * Sends queued notification jobs right after the response, without making the user wait.
 * Call it during a request (Server Action, Route Handler) after queueing a message.
 * Modules normally use `sendSoon` from "@/lib/notifications/actions", which calls this.
 */
export function sendSoon(): void {
  after(runWorker);
}
