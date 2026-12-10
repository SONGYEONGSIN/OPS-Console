import { OPTIONAL_DOCS, SUBMIT_DOC_ORDER } from "./submit-rules";
import { pageReadSchema } from "./schemas";
import type { PageRead } from "./judge";

/**
 * 회사 PC 판독(Claude Read)에 주는 지시문 — 서버가 만든다. 규칙을 고칠 때 회사 PC 를 안 만진다.
 *
 * 판독은 **쪽마다 무엇인지·발급일·날인**만 읽게 한다. 빠진 서류·순서·기한 판정은
 * 서버(`judgeSubmission`)가 한다 — 모델이 판정까지 하면 같은 파일에 다른 결론이 나온다.
 */
export function buildVerifyPrompt(): string {
  return [
    "작업 폴더의 PDF 는 SMS 발신번호 사전등록을 위해 세종에 내는 학교 제출 서류 묶음입니다.",
    "Read 로 모든 쪽을 열어 보고, **쪽마다** 어떤 서류인지 판독하세요.",
    "",
    "서류 종류(kind)는 아래 이름 중 하나를 그대로 씁니다.",
    `- 기준 서류: ${SUBMIT_DOC_ORDER.join(", ")}`,
    `- 붙어 올 수 있는 서류: ${OPTIONAL_DOCS.join(", ")}`,
    "- 어디에도 해당하지 않거나 알아볼 수 없는 쪽: 기타",
    "",
    "칸 설명:",
    "- page: 1부터 시작하는 쪽 번호. 모든 쪽을 빠짐없이 적습니다",
    "- issueDate: 이용증명원·법인인감증명서·재직증명서의 발급일(YYYY-MM-DD). 그 밖의 서류이거나 발급일을 읽을 수 없으면 null",
    "- bothSeals: 위탁계약서 쪽에 학교 날인과 진학어플라이 날인이 **함께** 찍혀 있으면 true, 아니면 false. 위탁계약서가 아닌 쪽은 false",
    "",
    "출력 형식: 쪽마다 JSON 한 줄. 다른 설명은 쓰지 마세요.",
    '{"page":1,"kind":"위임장","issueDate":null,"bothSeals":false}',
    '{"page":2,"kind":"이용증명원","issueDate":"YYYY-MM-DD","bothSeals":false}',
  ].join("\n");
}

/** 원문에서 최상위 `{…}`·`[…]` 덩어리를 차례로 뽑는다 — 문자열 안의 괄호는 세지 않는다. */
function jsonChunks(raw: string): string[] | null {
  const chunks: string[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"' && depth > 0) inString = true;
    else if (ch === "{" || ch === "[") {
      if (depth === 0) start = i;
      depth += 1;
    } else if ((ch === "}" || ch === "]") && depth > 0) {
      depth -= 1;
      if (depth === 0) chunks.push(raw.slice(start, i + 1));
    }
  }
  // 닫히지 않은 덩어리가 남았으면 잘린 원문이다 — 일부만 믿지 않는다.
  if (depth !== 0) return null;
  return chunks;
}

/**
 * 판독 원문 → 쪽 목록. 코드펜스·앞뒤 잡문은 허용하고, 깨지거나 스키마에 안 맞는
 * 쪽이 하나라도 있으면 null — 빠진 쪽으로 판정하면 '필수 서류 없음' 으로 잘못 떨어진다.
 */
export function parsePageReads(raw: string): PageRead[] | null {
  const chunks = jsonChunks(raw);
  if (!chunks || chunks.length === 0) return null;
  const items: unknown[] = [];
  for (const chunk of chunks) {
    let value: unknown;
    try {
      value = JSON.parse(chunk);
    } catch {
      return null;
    }
    if (Array.isArray(value)) items.push(...value);
    else items.push(value);
  }
  if (items.length === 0) return null;
  const pages: PageRead[] = [];
  for (const item of items) {
    const parsed = pageReadSchema.safeParse(item);
    if (!parsed.success) return null;
    pages.push(parsed.data);
  }
  return pages;
}
