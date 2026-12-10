import "server-only";
import { fetchDocFiles, SourceFetchError } from "../source";
import { pdfSchoolName } from "../parse";
import { canonicalSchoolName } from "../aliases";
import { loadSubmissionRows } from "./store";
import type { SubmissionStatus, VerifyResult } from "./schemas";

export type SubmitListRow = {
  itemId: string;
  fileName: string;
  school: string;
  /** DOCS_FOLDER 아래 상대 경로, "" = 최상위 */
  folder: string;
  webUrl: string;
  status: SubmissionStatus;
  result: VerifyResult | null;
  verifiedAt: string | null;
  sentAt: string | null;
  error: string | null;
  /** 대기 줄의 검증 요청 시각(그 밖은 null) */
  requestedAt: string | null;
  /** 판독 줄의 회사 PC 가 가져간 시각(그 밖은 null) */
  claimedAt: string | null;
  /** 회사 PC 가 아직 안 가져갔거나 판독에서 멈춘 것 같다 — 폴러가 꺼져 있을 때 드러낸다 */
  stalled: boolean;
};

const QUEUE_STALE_MS = 2 * 60 * 1000;
const CLAIM_STALE_MS = 10 * 60 * 1000;

function isStalled(
  r: {
    status: SubmissionStatus;
    updated_at: string;
    claimed_at: string | null;
  },
  now: number,
): boolean {
  if (r.status === "queued")
    return now - Date.parse(r.updated_at) > QUEUE_STALE_MS;
  if (r.status === "verifying" && r.claimed_at)
    return now - Date.parse(r.claimed_at) > CLAIM_STALE_MS;
  return false;
}

/** 파일명 `(학교) SMS 발신용 …pdf` → 현황표 학교명. 규칙 밖 이름은 확장자를 뗀 이름. */
export function schoolOfFile(fileName: string): string {
  const name = pdfSchoolName(fileName);
  return name ? canonicalSchoolName(name) : fileName.replace(/\.pdf$/i, "");
}

const isPdf = (name: string) => /\.pdf$/i.test(name);
const isSubmitted = (folder: string) => folder.startsWith("완료/제출완료");
/**
 * 검토완료 폴더는 이 기능이 통과시켜 옮긴 것(DB 행 있음)만 보인다 — 사람이 예전에 검토해 둔
 * 파일은 목록에서 뺀다(사용자 지시 2026-12-11). 통째로 빼면 통과한 파일을 보낼 길이 없다.
 */
const isReviewed = (folder: string) => folder.startsWith("완료/검토완료");

/** 발송 대상 — 제출 서류 폴더의 통합 PDF 중 아직 제출완료로 안 간 것 + DB 상태 */
export async function listSubmitRows(): Promise<
  /** now — 목록을 만든 시각. 화면이 '몇 분째' 를 이 시각 기준으로 센다(렌더 중 시계 금지). */
  | { ok: true; rows: SubmitListRow[]; now: number }
  | { ok: false; message: string }
> {
  let files;
  try {
    files = await fetchDocFiles();
  } catch (e) {
    if (e instanceof SourceFetchError) return { ok: false, message: e.message };
    console.error("[sms-doc] list files:", e);
    return { ok: false, message: "제출 서류 폴더를 읽지 못했습니다." };
  }
  const db = await loadSubmissionRows();
  if (!db.ok) return db;
  const byId = new Map(db.rows.map((r) => [r.drive_item_id, r]));
  const now = Date.now();

  const rows = files
    .filter(
      (f) =>
        isPdf(f.name) &&
        !isSubmitted(f.folder) &&
        (!isReviewed(f.folder) || byId.has(f.id)),
    )
    .map((f): SubmitListRow => {
      const r = byId.get(f.id);
      return {
        itemId: f.id,
        fileName: f.name,
        school: schoolOfFile(f.name),
        folder: f.folder,
        webUrl: f.webUrl ?? "",
        status: r?.status ?? "unverified",
        result: r?.verify_result ?? null,
        verifiedAt: r?.verified_at ?? null,
        sentAt: r?.sent_at ?? null,
        error: r?.error ?? null,
        requestedAt: r?.status === "queued" ? r.updated_at : null,
        claimedAt: r?.status === "verifying" ? r.claimed_at : null,
        stalled: r ? isStalled(r, now) : false,
      };
    });
  return { ok: true, rows, now };
}
