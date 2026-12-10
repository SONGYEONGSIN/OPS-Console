import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  downloadItem,
  getItemMeta,
  moveItem,
  replaceContent,
  uploadBytesToPath,
} from "@/lib/microsoft/drive-items";
import { kstFormat } from "@/lib/kst-format";
import { DOCS_FOLDER, SMS_ROOT_PATH } from "../types";
import { judgeSubmission } from "./judge";
import { reorderPdf } from "./reorder";
import { parsePageReads } from "./verify-prompt";
import type { VerifyResult } from "./schemas";

/**
 * 회사 PC 판독 보고 처리 — 판정·재정렬·폴더 이동은 모두 여기(서버)서 한다. 폴러는 읽기만 한다.
 *
 * 상태 갱신은 늘 `status='verifying'` 조건부다 — 10분을 넘겨 다른 폴러가 다시 가져간 뒤
 * 늦게 온 보고가 새 판독을 덮지 않게.
 */

export type VerifyReport =
  { id: string; eTag: string; raw: string } | { id: string; error: string };

export type VerifyReportOutcome =
  { ok: true } | { ok: false; status: number; error: string };

const TABLE = "sms_doc_submissions";
const ORIGINALS_PATH = `${SMS_ROOT_PATH}/99. 이전 자료/제출서류 원본`;
const REVIEWED_SUFFIX = "완료/검토완료";
const REVIEWED_PATH = `${SMS_ROOT_PATH}/${DOCS_FOLDER}/${REVIEWED_SUFFIX}`;

const KST_DATE = kstFormat({
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** KST 날짜 YYYY-MM-DD */
function kstDate(now: Date): string {
  const parts = KST_DATE.formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

type Patch = Record<string, unknown>;

async function save(id: string, patch: Patch, now: Date): Promise<void> {
  const admin = createAdminClient();
  const { error } = await admin
    .from(TABLE)
    .update({ ...patch, updated_at: now.toISOString() })
    .eq("drive_item_id", id)
    .eq("status", "verifying");
  if (error)
    console.error("[sms-doc-verify] 상태 저장 실패:", id, error.message);
}

function fail(id: string, error: string | null, now: Date, extra: Patch = {}) {
  return save(id, { status: "failed", error, ...extra }, now);
}

/** 원본을 보관하고 쪽 순서를 바꿔 덮어쓴다. 성공하면 새 eTag, 실패하면 오류 문구. */
async function rewrite(
  driveId: string,
  id: string,
  fileName: string,
  eTag: string,
  order: number[],
  pageCount: number,
  today: string,
): Promise<{ ok: true; eTag: string } | { ok: false; error: string }> {
  // 받은 바이트를 그대로 보관한다 — copyItem 은 비동기라 곧이어 덮어쓰면 재정렬본을 뜰 수 있다.
  const downloaded = await downloadItem(driveId, id);
  if (!downloaded.ok)
    return { ok: false, error: `파일을 받지 못했습니다: ${downloaded.error}` };
  if (downloaded.eTag !== eTag)
    return {
      ok: false,
      error: "판독 중 파일이 바뀌었습니다 — 다시 검증하세요",
    };

  const backupName = `${today.replaceAll("-", "")}_${fileName}`;
  const archived = await uploadBytesToPath(
    driveId,
    ORIGINALS_PATH,
    backupName,
    downloaded.bytes,
  );
  if (!archived.ok)
    return {
      ok: false,
      error: `원본을 보관하지 못했습니다: ${archived.error}`,
    };

  let reordered: Uint8Array;
  try {
    reordered = await reorderPdf(
      new Uint8Array(downloaded.bytes),
      order,
      pageCount,
    );
  } catch (e) {
    return {
      ok: false,
      error: `쪽 순서를 바꾸지 못했습니다: ${e instanceof Error ? e.message : String(e)}`,
    };
  }

  const replaced = await replaceContent(
    driveId,
    id,
    Buffer.from(reordered),
    eTag,
  );
  if (!replaced.ok) {
    return {
      ok: false,
      error: replaced.conflict
        ? "판독 중 파일이 바뀌었습니다 — 다시 검증하세요"
        : `재정렬한 파일을 저장하지 못했습니다: ${replaced.error}`,
    };
  }
  return { ok: true, eTag: replaced.eTag };
}

/**
 * 통과한 파일을 `완료/검토완료` 로 옮긴다. 옮기면 eTag 가 바뀌므로 다시 읽은 값을 돌려준다
 * (발송 때 eTag 대조가 이 값을 본다). 이동 실패는 통과를 유지하고 오류 문구만 준다.
 * 판독한 뒤 파일이 바뀌었으면 `changed` — 옮긴 뒤 eTag 를 저장하면 판독 안 한 내용이
 * 통과로 굳는다.
 */
async function moveToReviewed(
  driveId: string,
  id: string,
  eTag: string,
): Promise<{ eTag: string; error: string | null; changed?: true }> {
  const meta = await getItemMeta(driveId, id);
  if (!meta.ok)
    return { eTag, error: `검토완료 폴더로 옮기지 못했습니다: ${meta.error}` };
  if (meta.item.eTag !== eTag) return { eTag, error: null, changed: true };
  if (meta.item.parentPath.endsWith(REVIEWED_SUFFIX))
    return { eTag, error: null };

  const moved = await moveItem(driveId, id, REVIEWED_PATH);
  if (!moved.ok)
    return { eTag, error: `검토완료 폴더로 옮기지 못했습니다: ${moved.error}` };

  const after = await getItemMeta(driveId, id);
  if (!after.ok) {
    return {
      eTag,
      error: `검토완료 폴더로 옮겼지만 새 버전을 읽지 못했습니다 — 다시 검증하세요: ${after.error}`,
    };
  }
  return { eTag: after.item.eTag, error: null };
}

export async function processVerifyReport(
  report: VerifyReport,
  now: Date = new Date(),
): Promise<VerifyReportOutcome> {
  const admin = createAdminClient();
  const { data: row } = await admin
    .from(TABLE)
    .select("drive_item_id, file_name, status")
    .eq("drive_item_id", report.id)
    .maybeSingle();
  if (!row) return { ok: false, status: 404, error: "없는 파일입니다" };
  const { file_name: fileName, status } = row as {
    file_name: string;
    status: string;
  };
  if (status !== "verifying") {
    return { ok: false, status: 409, error: `판독 중이 아닙니다(${status})` };
  }

  const id = report.id;
  if ("error" in report) {
    await fail(id, `판독 실패: ${report.error.slice(0, 500)}`, now);
    return { ok: true };
  }

  const pages = parsePageReads(report.raw);
  if (!pages) {
    await fail(id, "판독 결과를 읽지 못했습니다", now);
    return { ok: true };
  }

  const today = kstDate(now);
  const judgement = judgeSubmission(pages, today);
  const verifyResult: VerifyResult = {
    pages,
    judgement,
    readAt: now.toISOString(),
  };
  if (judgement.verdict === "failed") {
    await fail(id, null, now, { verify_result: verifyResult });
    return { ok: true };
  }

  const driveId = process.env.SHAREPOINT_DRIVE_ID;
  if (!driveId) {
    await fail(id, "SHAREPOINT_DRIVE_ID 환경 변수 미설정", now, {
      verify_result: verifyResult,
    });
    return { ok: true };
  }

  let eTag = report.eTag;
  if (judgement.reorder) {
    const rewritten = await rewrite(
      driveId,
      id,
      fileName,
      eTag,
      judgement.reorder,
      pages.length,
      today,
    );
    if (!rewritten.ok) {
      await fail(id, rewritten.error, now, { verify_result: verifyResult });
      return { ok: true };
    }
    eTag = rewritten.eTag;
  }

  const moved = await moveToReviewed(driveId, id, eTag);
  if (moved.changed) {
    await fail(id, "판독 중 파일이 바뀌었습니다 — 다시 검증하세요", now, {
      verify_result: verifyResult,
    });
    return { ok: true };
  }
  await save(
    id,
    {
      status: "passed",
      verified_etag: moved.eTag,
      verify_result: verifyResult,
      verified_at: now.toISOString(),
      error: moved.error,
    },
    now,
  );
  return { ok: true };
}
