import type { Executor } from "../db/client";
import { messageOutbox } from "../db/schema";
import type { User } from "../http/auth";

export type TemplateName =
  | "weekly_progress"
  | "goal_date_moved"
  | "deadline_boost"
  | "goal_achieved"
  | "emergency_fund_full"
  | "saving_tip"
  | "log_reminder";

export interface OutgoingMessage {
  template: TemplateName;
  payload: Record<string, unknown>;
}

/**
 * Queues WhatsApp messages in the caller's transaction, only for opted-in users with a phone.
 * Daily limits and dedupe are applied at send time by the outbox Lambda, against notification_log.
 */
export async function enqueueMessages(tx: Executor, user: User, messages: OutgoingMessage[]): Promise<number> {
  if (!user.whatsappOptInAt || !user.phoneE164 || messages.length === 0) return 0;
  await tx
    .insert(messageOutbox)
    .values(messages.map((m) => ({ userId: user.id, templateName: m.template, payload: m.payload })));
  return messages.length;
}
