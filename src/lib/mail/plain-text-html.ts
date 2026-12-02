/**
 * 평문(사용자가 textarea 에 쓴 메모) → 메일 본문 HTML.
 *
 * Outlook(Word 렌더링 엔진)은 `white-space: pre-wrap` 을 무시해서, 줄바꿈과 들여쓰기를
 * 스타일에 맡기면 받은 편지함에서 한 문단으로 붙는다. 그래서 마크업으로 직접 살린다:
 * 줄은 `<br>`, 선두 공백과 2칸 이상 공백 런은 `&nbsp;`(단일 공백은 줄이 접히도록 남긴다).
 *
 * escape 를 이 함수 안에서 먼저 하므로 호출부는 원문을 넘긴다(이중 escape 금지).
 * 개발·테스트 오픈안내(`open-notices/mail-html.ts`)는 URL 앵커까지 하는 별도 규칙이라 합치지 않는다.
 */

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function lineToHtml(line: string): string {
  return escapeHtml(line).replace(/^ +| {2,}/g, (run) =>
    "&nbsp;".repeat(run.length),
  );
}

export function plainTextToMailHtml(text: string): string {
  return text.replace(/\r\n?/g, "\n").split("\n").map(lineToHtml).join("<br>");
}
