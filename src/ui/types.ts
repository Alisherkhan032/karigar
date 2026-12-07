import type { ApproveFn } from "../tools/types.js";

export type UiRole = "user" | "assistant" | "system" | "tool" | "status";

export interface UiMessage {
  id: string;
  role: UiRole;
  text: string;
}

export interface ApprovalState {
  summary: string;
  detail?: string;
  resolve: (ok: boolean) => void;
}

export type CreateApproveBridge = (
  setApproval: (a: ApprovalState | null) => void,
) => ApproveFn;
