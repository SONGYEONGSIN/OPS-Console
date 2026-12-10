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
};

/** 파일명 `(학교) SMS 발신용 …pdf` → 현황표 학교명. 규칙 밖 이름은 확장자를 뗀 이름. */
export function schoolOfFile(fileName: string): string {
  const name = pdfSchoolName(fileName);
  return name ? canonicalSchoolName(name) : fileName.replace(/\.pdf$/i, "");
}

const isPdf = (name: string) => /\.pdf$/i.test(name);
const isSubmitted = (folder: string) => folder.startsWith("완료/제출완료");

/** 발송 대상 — 제출 서류 폴더의 통합 PDF 중 아직 제출완료로 안 간 것 + DB 상태 */
export async function listSubmitRows(): Promise<
  { ok: true; rows: SubmitListRow[] } | { ok: false; message: string }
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

  const rows = files
    .filter((f) => isPdf(f.name) && !isSubmitted(f.folder))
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
      };
    });
  return { ok: true, rows };
}
