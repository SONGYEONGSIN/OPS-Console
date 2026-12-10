import { z } from "zod";

export type Recipient = { email: string; name?: string };

/** 세종 담당 — 고정, 화면에서 지울 수 없다(사용자 지시 2026-12-10) */
export const FIXED_TO: readonly { email: string; name: string }[] = [
  { email: "tpals101228@sejongnetworks.com", name: "윤세민" },
  { email: "bumm73@sejongtelecom.net", name: "이승범" },
];

/** 참조는 송영신 하나. 이이화 이사님은 자동 참조하지 않는다. */
export const FIXED_CC: readonly { email: string; name: string }[] = [
  { email: "ys1114@jinhakapply.com", name: "송영신" },
];

export function defaultSubject(school: string): string {
  return `[진학어플라이] ${school} SMS 발신번호 사전등록 서류 제출`;
}

export function defaultBody(school: string, senderName: string): string {
  return [
    "안녕하세요.",
    "진학어플라이 운영부입니다.",
    "",
    `${school} SMS 발신번호 사전등록 서류를 첨부와 같이 제출드립니다.`,
    "검토 부탁드립니다.",
    "",
    "감사합니다.",
    "",
    `진학어플라이 운영부 ${senderName} 드림`,
  ].join("\n");
}

const email = z.string().email();

/** 고정 2명 + 추가 주소. 추가는 trim·소문자, 고정과 겹치거나 중복이면 뺀다. */
export function mergeRecipients(
  extra: string[],
): { ok: true; to: Recipient[] } | { ok: false; error: string } {
  const seen = new Set(FIXED_TO.map((r) => r.email.toLowerCase()));
  const added: Recipient[] = [];
  for (const raw of extra) {
    const addr = raw.trim().toLowerCase();
    if (!addr) continue;
    if (!email.safeParse(addr).success) {
      return {
        ok: false,
        error: `메일 주소가 올바르지 않습니다: ${raw.trim()}`,
      };
    }
    if (seen.has(addr)) continue;
    seen.add(addr);
    added.push({ email: addr });
  }
  return { ok: true, to: [...FIXED_TO, ...added] };
}

/** 고쳐 쓴 본문(평문) → 메일 HTML. 이스케이프 후 줄바꿈만 <br>. */
export function bodyToHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\n/g, "<br>");
}
