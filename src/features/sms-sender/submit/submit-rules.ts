/**
 * 세종에 내는 SMS 발신번호 사전등록 통합 PDF 의 기준 — 판정·판독 프롬프트·화면이 모두 여기서 읽는다.
 *
 * 쪽 순서는 사용자 지시(2026-12-10). 위탁계약서는 학교·진학 날인이 함께 있는 1장만 맨 끝.
 * 법인인감증명서·신분증은 다른 서류로 대체하거나 빠질 수 있어(세종 문의 중) 없으면 경고만 한다.
 */
export const SUBMIT_DOC_ORDER = [
  "위임장",
  "신청서",
  "법인인감증명서",
  "사업자등록증",
  "이용증명원",
  "신분증",
  "재직증명서",
  "위탁계약서",
] as const;
export type SubmitDoc = (typeof SUBMIT_DOC_ORDER)[number];

/** 기준 8종 밖이지만 붙어 올 수 있는 서류 — 재직증명서 뒤·위탁계약서 앞에 둔다 */
export const OPTIONAL_DOCS = ["종사자수증빙", "초과등록사유서"] as const;
export type OptionalDoc = (typeof OPTIONAL_DOCS)[number];

export type PageKind = SubmitDoc | OptionalDoc | "기타";
export const PAGE_KINDS: readonly PageKind[] = [
  ...SUBMIT_DOC_ORDER,
  ...OPTIONAL_DOCS,
  "기타",
];

export const CONDITIONAL: readonly SubmitDoc[] = ["법인인감증명서", "신분증"];
export const REQUIRED: readonly SubmitDoc[] = SUBMIT_DOC_ORDER.filter(
  (d) => !CONDITIONAL.includes(d),
);

/** 발급일로부터 몇 개월까지 유효한가 — 그 날 당일까지 유효 */
export const VALIDITY_MONTHS: Partial<Record<SubmitDoc, number>> = {
  이용증명원: 1,
  법인인감증명서: 3,
  재직증명서: 3,
};
