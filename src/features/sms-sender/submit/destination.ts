import { kstFormat } from "@/lib/kst-format";

export type SubmittedFolder = "접수" | "PIMS" | "접수+PIMS";

/** 발송 뒤 옮길 `완료/제출완료/…` 하위 폴더 — 현황표 `_학교` 의 접수·PIMS 칸이 정한다. 못 정하면 null. */
export function submittedFolderFor(
  school: { apply: boolean; pims: boolean } | null,
): SubmittedFolder | null {
  if (!school) return null;
  if (school.apply && school.pims) return "접수+PIMS";
  if (school.apply) return "접수";
  if (school.pims) return "PIMS";
  return null;
}

const YMD = kstFormat({ year: "numeric", month: "2-digit", day: "2-digit" });

/** 오늘(KST) YYYY-MM-DD — 발급기한 판정용 */
export function kstToday(now: Date = new Date()): string {
  const parts = Object.fromEntries(
    YMD.formatToParts(now).map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** `99. 이전 자료/제출서류 원본` 에 둘 이름 — `{YYYYMMDD}_{원래 이름}`, 날짜는 KST */
export function archiveName(fileName: string, now: Date = new Date()): string {
  const parts = Object.fromEntries(
    YMD.formatToParts(now).map((p) => [p.type, p.value]),
  );
  return `${parts.year}${parts.month}${parts.day}_${fileName}`;
}
