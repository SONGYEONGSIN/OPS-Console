import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getDownloadUrl } from "@/lib/microsoft/drive-items";
import { buildVerifyPrompt } from "@/features/sms-sender/submit/verify-prompt";
import { processVerifyReport } from "@/features/sms-sender/submit/verify-flow";

/**
 * 학교 제출서류 판독 폴러 endpoint — `Authorization: Bearer ${CRON_SECRET}`.
 *   GET  → 판독 대기 1건을 claim 하고 내려받기 주소 + 프롬프트를 준다.
 *   POST → 판독 원문(또는 실패)을 보고 → 서버가 판정·재정렬·이동한다(verify-flow.ts).
 *
 * 우편물 판독(`/api/postal/extract`)과 같은 구조다 — 판단은 서버, 폴러는 실행만.
 */

const TABLE = "sms_doc_submissions";
/** 폴러가 죽어 verifying 에 묶인 건을 다시 가져가는 기준 — 폴러 판독 타임아웃(10분)과 같다. */
const STALE_CLAIM_MS = 10 * 60 * 1000;

/** 재정렬(받기·쪽 묶기·덮어쓰기)과 폴더 이동이 보고 안에서 돈다. */
export const maxDuration = 60;

function guard(request: NextRequest): NextResponse | null {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json(
      { ok: false, error: "CRON_SECRET 환경 변수 미설정" },
      { status: 500 },
    );
  }
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json(
      { ok: false, error: "unauthorized" },
      { status: 401 },
    );
  }
  return null;
}

type Candidate = {
  drive_item_id: string;
  status: string;
  claimed_at: string | null;
};

export async function GET(request: NextRequest) {
  const denied = guard(request);
  if (denied) return denied;

  const driveId = process.env.SHAREPOINT_DRIVE_ID;
  if (!driveId) {
    return NextResponse.json(
      { ok: false, error: "SHAREPOINT_DRIVE_ID 환경 변수 미설정" },
      { status: 500 },
    );
  }

  const admin = createAdminClient();
  const now = new Date();
  const staleBefore = new Date(now.getTime() - STALE_CLAIM_MS).toISOString();
  const { data: candidates, error: findError } = await admin
    .from(TABLE)
    .select("drive_item_id, status, claimed_at")
    .or(
      `status.eq.queued,and(status.eq.verifying,claimed_at.lt.${staleBefore})`,
    )
    .order("updated_at", { ascending: true })
    .limit(1);
  if (findError) {
    return NextResponse.json(
      { ok: false, error: findError.message },
      { status: 500 },
    );
  }
  const pick = (candidates as Candidate[] | null)?.[0];
  if (!pick) return NextResponse.json({ ok: true, job: null });

  // 조건부 update — 두 폴러가 같은 행을 집어도 한쪽만 바뀐다. 묶인 verifying 은
  // claimed_at 까지 맞아야 한다(그새 다른 폴러가 다시 가져갔으면 claimed_at 이 다르다).
  let claim = admin
    .from(TABLE)
    .update({
      status: "verifying",
      claimed_at: now.toISOString(),
      updated_at: now.toISOString(),
    })
    .eq("drive_item_id", pick.drive_item_id)
    .eq("status", pick.status);
  if (pick.status === "verifying" && pick.claimed_at) {
    claim = claim.eq("claimed_at", pick.claimed_at);
  }
  const { data: claimed, error: claimError } = await claim
    .select("drive_item_id, file_name")
    .maybeSingle();
  if (claimError) {
    return NextResponse.json(
      { ok: false, error: claimError.message },
      { status: 500 },
    );
  }
  if (!claimed) return NextResponse.json({ ok: true, job: null });
  const row = claimed as { drive_item_id: string; file_name: string };

  const download = await getDownloadUrl(driveId, row.drive_item_id);
  if (!download.ok) {
    await admin
      .from(TABLE)
      .update({
        status: "failed",
        error: `내려받기 주소를 받지 못했습니다: ${download.error}`,
        updated_at: new Date().toISOString(),
      })
      .eq("drive_item_id", row.drive_item_id)
      .eq("status", "verifying");
    return NextResponse.json({ ok: true, job: null });
  }

  return NextResponse.json({
    ok: true,
    job: {
      id: row.drive_item_id,
      fileName: row.file_name,
      downloadUrl: download.url,
      eTag: download.eTag,
      prompt: buildVerifyPrompt(),
    },
  });
}

const reportSchema = z.union([
  z.object({ id: z.string().min(1), eTag: z.string().min(1), raw: z.string() }),
  z.object({ id: z.string().min(1), error: z.string() }),
]);

export async function POST(request: NextRequest) {
  const denied = guard(request);
  if (denied) return denied;

  const parsed = reportSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "형식 오류" },
      { status: 400 },
    );
  }

  const outcome = await processVerifyReport(parsed.data);
  if (!outcome.ok) {
    return NextResponse.json(
      { ok: false, error: outcome.error },
      { status: outcome.status },
    );
  }
  return NextResponse.json({ ok: true });
}
