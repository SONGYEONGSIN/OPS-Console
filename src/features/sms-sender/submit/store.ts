import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { SubmissionRow } from "./schemas";

/** `sms_doc_submissions` 읽기·쓰기 — 쓰기는 service_role 만 가능하므로 전부 admin client. */
const TABLE = "sms_doc_submissions";

export type ListedSubmission = Pick<
  SubmissionRow,
  "drive_item_id" | "status" | "verify_result" | "verified_at" | "sent_at" | "error"
>;

export async function loadSubmissionRows(): Promise<
  { ok: true; rows: ListedSubmission[] } | { ok: false; message: string }
> {
  const { data, error } = await createAdminClient()
    .from(TABLE)
    .select("drive_item_id, status, verify_result, verified_at, sent_at, error");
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
  if (error) throw new Error(`발송 상태를 불러오지 못했습니다: ${error.message}`);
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
