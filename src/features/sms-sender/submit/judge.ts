import {
  SUBMIT_DOC_ORDER,
  REQUIRED,
  CONDITIONAL,
  VALIDITY_MONTHS,
  type PageKind,
  type SubmitDoc,
} from "./submit-rules";

/** 판독 결과 한 쪽 — page 는 1부터, issueDate 는 YYYY-MM-DD */
export type PageRead = {
  page: number;
  kind: PageKind;
  issueDate: string | null;
  bothSeals?: boolean;
};

export type Judgement = {
  verdict: "passed" | "failed";
  failures: string[];
  warnings: string[];
  /** 새 쪽 순서(원래 쪽 번호). 지금 그대로면 null. 실패면 null */
  reorder: number[] | null;
};

const CONTRACT: SubmitDoc = "위탁계약서";
const OTHER_RANK = SUBMIT_DOC_ORDER.indexOf("재직증명서") + 0.5;

function rankOf(kind: PageKind): number {
  const i = (SUBMIT_DOC_ORDER as readonly string[]).indexOf(kind);
  return i >= 0 ? i : OTHER_RANK;
}

/** 발급일 + N개월(말일 넘치면 그 달 말일로) */
function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const total = m - 1 + months;
  const ty = y + Math.floor(total / 12);
  const tm = total % 12;
  const last = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  const day = Math.min(d, last);
  return `${ty}-${String(tm + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function judgeSubmission(pages: PageRead[], todayKst: string): Judgement {
  const failures: string[] = [];
  const warnings: string[] = [];
  const present = new Set(pages.map((p) => p.kind));

  for (const doc of REQUIRED) {
    if (!present.has(doc)) failures.push(`필수 서류 없음: ${doc}`);
  }
  for (const doc of CONDITIONAL) {
    if (!present.has(doc)) warnings.push(`${doc} 없음(대체·생략 가능 — 확인 필요)`);
  }

  for (const [doc, months] of Object.entries(VALIDITY_MONTHS) as [SubmitDoc, number][]) {
    const of = pages.filter((p) => p.kind === doc);
    if (of.length === 0) continue;
    const dates = of.map((p) => p.issueDate).filter((d): d is string => !!d).sort();
    if (dates.length === 0) {
      failures.push(`${doc} 발급일을 읽지 못했습니다`);
      continue;
    }
    const issued = dates[dates.length - 1];
    if (todayKst > addMonths(issued, months)) {
      failures.push(`${doc} 발급기한 초과(${issued} 발급, ${months}개월)`);
    }
  }

  const contract = pages.filter((p) => p.kind === CONTRACT);
  const sealed = contract.find((p) => p.bothSeals);
  if (contract.length > 0 && !sealed) {
    failures.push("위탁계약서: 학교·진학 날인이 함께 있는 쪽이 없습니다");
  }
  if (sealed && contract.length > 1) {
    warnings.push(`위탁계약서 ${contract.length}쪽 중 날인 쪽 1장만 남깁니다`);
  }

  const unknown = pages.filter((p) => p.kind === "기타");
  if (unknown.length > 0) {
    warnings.push(`알 수 없는 쪽: ${unknown.map((p) => `${p.page}쪽`).join(", ")}`);
  }

  if (failures.length > 0) {
    return { verdict: "failed", failures, warnings, reorder: null };
  }

  const kept = pages.filter((p) => p.kind !== CONTRACT || p === sealed);
  const order = kept
    .map((p, i) => ({ p, i }))
    .sort((a, b) => rankOf(a.p.kind) - rankOf(b.p.kind) || a.i - b.i)
    .map(({ p }) => p.page);
  const original = pages.map((p) => p.page);
  const same =
    order.length === original.length && order.every((n, i) => n === original[i]);

  return { verdict: "passed", failures, warnings, reorder: same ? null : order };
}
