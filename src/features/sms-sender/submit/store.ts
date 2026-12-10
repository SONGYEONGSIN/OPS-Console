import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { SubmissionRow } from "./schemas";

/** `sms_doc_submissions` 읽기·쓰기 — 쓰기는 service_role 만 가능하므로 전부 admin client. */
const TABLE = "sms_doc_submissions";

export type ListedSubmission = Pick<
  SubmissionRow,
  | "drive_item_id"
  | "status"
  | "verify_result"
  | "verified_at"
  | "sent_at"
  | "error"
  | "updated_at"
  | "claimed_at"
>;

export async function loadSubmissionRows(): Promise<
  { ok: true; rows: ListedSubmission[] } | { ok: false; message: string }
> {
  const { data, error } = await createAdminClient()
    .from(TABLE)
    .select(
      "drive_item_id, status, verify_result, verified_at, sent_at, error, updated_at, claimed_at",
    );
  if (error) {
    console.error("[sms-doc] load rows:", error);
    return { ok: false, message: "발송 상태를 불러오지 못했습니다." };
  }
  return { ok: true, rows: (data ?? []) as ListedSubmission[] };
}

export async function getSubmission(id: string): Promise<SubmissionRow | null> {
  const { data, error } = await createAdminClient()
    .from(TABLE)
    .select("*")
    .eq("drive_item_id", id)
    .maybeSingle();
  if (error)
    throw new Error(`발송 상태를 불러오지 못했습니다: ${error.message}`);
  return (data as SubmissionRow | null) ?? null;
}

/** 검증 대기열에 넣는다 — 지난 결과·오류는 지운다. */
export async function upsertQueued(row: {
  drive_item_id: string;
  school: string;
  file_name: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await createAdminClient()
    .from(TABLE)
    .upsert({
      ...row,
      status: "queued",
      claimed_at: null,
      error: null,
      updated_at: new Date().toISOString(),
    });
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function updateSubmission(
  id: string,
  patch: Partial<Omit<SubmissionRow, "drive_item_id">>,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await createAdminClient()
    .from(TABLE)
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("drive_item_id", id);
  return error ? { ok: false, error: error.message } : { ok: true };
}

/**
 * 발송 선점 — passed → sending 을 조건부로 바꾼다. 0행이면 다른 사람이 먼저 잡았거나
 * 이미 보냈다. 두 사람이 동시에 눌러도 세종에는 한 통만 간다.
 */
export async function claimForSending(id: string): Promise<boolean> {
  const { data, error } = await createAdminClient()
    .from(TABLE)
    .update({ status: "sending", updated_at: new Date().toISOString() })
    .eq("drive_item_id", id)
    .eq("status", "passed")
    .select("drive_item_id");
  if (error) {
    console.error("[sms-doc] claim for sending:", error);
    return false;
  }
  return (data ?? []).length > 0;
}
