import { kstFormat } from "@/lib/kst-format";
import {
  CSS,
  FONT,
  INK,
  NOTE,
  SUB,
  WEBFONT,
  bar,
  button,
  escapeHtml,
  gap,
  head,
  kv,
  p,
  preheader,
  rule,
  type KvRow,
} from "./kit";

/**
 * 자동화 보고 메일 틀 — jinhak-inspect 요약 메일(`js_summary.py`)의 FRAME · hero · section · rule · footer.
 *
 * 머리(작은 줄 · 제목 · 줄 · 안내 · 단추) → 띠 → 섹션들(사이에 선) → 띠 → 꼬리말.
 * 원본에서 바꾼 것은 셋뿐이다: 머리 이름 「요강이」→「운영부 상황실」, 그림(cid) 없음,
 * 글 치환(base_words: MOA→기초자료) 없음. 글은 모두 여기서 escape 하므로 부르는 쪽은 맨 글을 넘긴다.
 */

export type { KvRow } from "./kit";

/** 섹션 하나 — 줄도 표도 없으면 그리지 않는다 */
export type ReportSection = {
  /** 16px 초록 굵은 머리 */
  title: string;
  /** 머리 아래 13px 회색 설명 */
  why?: string;
  /** 15px 먹색 줄 — 표보다 먼저 */
  lines?: string[];
  /** 「항목 │ 값」 표 */
  rows?: KvRow[];
};

type HeroLine = { label?: string; text: string };

export type ReportMailInput = {
  /** 접두 없이 — `[운영부 상황실] ` 은 여기서 붙인다 */
  subject: string;
  /** 받은편지함 목록에서 제목 다음에 보이는 글 */
  preheader: string;
  /** 작은 줄 「운영부 상황실 · {kind} · {M월 D일 (요일) HH:mm}」 */
  kind: string;
  /** 26px 굵은 제목 */
  title: string;
  /** 제목 아래 15px 줄 — label 이 있으면 회색 label + 값(위 10px), 없으면 글만(위 6px) */
  lines?: HeroLine[];
  /** 13px 안내(#9a3412) — 줄마다 위 12px */
  notes?: string[];
  /** 안내 아래 단추 하나 */
  action?: { href: string; label: string };
  /** 차례대로 그린다. 빈 섹션은 건너뛰고, 하나도 없으면 머리 아래 띠 하나로 끝난다 */
  sections: ReportSection[];
};

export type ReportMail = { subject: string; html: string };

const BRAND = "운영부 상황실";

/** 작은 줄 날짜 「12월 24일 (목) 11:00」 (js_summary.hero 의 day) */
const DAY = kstFormat({
  month: "long",
  day: "numeric",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
});
/** 꼬리말 시각 — 조각을 「12-24 11:00」 으로 잇는다 */
const STAMP = kstFormat({
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

/** 꼬리말 위 빈 칸 30px (js_summary.SPACE) */
const SPACE =
  '<tr><td style="height:30px;line-height:30px;font-size:0">&nbsp;</td></tr>';

export function renderReportMail(
  input: ReportMailInput,
  now: Date,
): ReportMail {
  const sections = input.sections.filter(hasContent);
  const body = sections.flatMap((s, i) =>
    i === 0 ? [section(s, 28)] : [rule(26), section(s, 26)],
  );
  const tail = sections.length > 0 ? [SPACE, bar()] : [];
  const rows = [hero(input, now), bar(), ...body, ...tail, footer(now)];
  return {
    subject: `[${BRAND}] ${input.subject}`,
    html: frame(input.preheader, rows.join("")),
  };
}

function hasContent(s: ReportSection): boolean {
  return (s.lines?.length ?? 0) > 0 || (s.rows?.length ?? 0) > 0;
}

/**
 * 틀 (js_summary.FRAME) — 바탕색 없음(메일 앱 바탕을 따른다), 본문 폭 600.
 * html 의 VML 이름공간은 단추를 쓰는 js_mail 틀(_mail_html)에서 가져왔다.
 */
function frame(pre: string, rows: string): string {
  return (
    '<!DOCTYPE html><html lang="ko" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">' +
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">' +
    `<!--[if !mso]><!--><link href="${WEBFONT}" rel="stylesheet"><!--<![endif]-->` +
    `<style>${CSS}</style></head><body style="margin:0;padding:0">${preheader(pre)}` +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">' +
    '<tr><td align="center" style="padding:32px 20px">' +
    '<!--[if mso]><table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->' +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px">${rows}</table>` +
    "<!--[if mso]></td></tr></table><![endif]-->" +
    "</td></tr></table></body></html>"
  );
}

/** 머리 (js_summary.hero) — 단추는 js_mail 이 글 아래 단추에 쓰는 10px 여백으로 단다 */
function hero(input: ReportMailInput, now: Date): string {
  const small = p(
    escapeHtml(`${BRAND} · ${input.kind} · ${DAY.format(now)}`),
    13,
    SUB,
  );
  const h1 =
    `<h1 class="h1" style="margin:0;font-family:${FONT};font-size:26px;line-height:36px;color:${INK};font-weight:bold;` +
    `letter-spacing:-0.02em;word-break:keep-all">${escapeHtml(input.title)}</h1>`;
  const lines = (input.lines ?? []).map(heroLine).join("");
  const notes = (input.notes ?? [])
    .map((n) => p(escapeHtml(n), 13, NOTE, { margin: "12px 0 0" }))
    .join("");
  const action = input.action
    ? `<div style="margin:10px 0 0">${button(input.action.href, input.action.label)}</div>`
    : "";
  return `<tr><td style="padding:0 0 24px">${small}${gap(14)}${h1}${lines}${notes}${action}</td></tr>`;
}

/** 머리의 15px 줄 — label 이 있으면 js_summary 의 건수 줄(회색 label, 위 10px), 없으면 제목 다음 줄(위 6px) */
function heroLine({ label, text }: HeroLine): string {
  return label
    ? p(
        `<span style="color:${SUB}">${escapeHtml(label)}</span>&nbsp; ${escapeHtml(text)}`,
        15,
        INK,
        { margin: "10px 0 0" },
      )
    : p(escapeHtml(text), 15, INK, { margin: "6px 0 0" });
}

/** 섹션 (js_summary.section) — 줄 다음에 표가 오면 머리와 표 사이처럼 10px 띄운다 */
function section(s: ReportSection, top: number): string {
  const why = s.why ? p(escapeHtml(s.why), 13, SUB, { margin: "2px 0 0" }) : "";
  const lines = (s.lines ?? [])
    .map((l, i) => p(escapeHtml(l), 15, INK, { margin: i ? "6px 0 0" : "0" }))
    .join("");
  const table = s.rows?.length ? kv(s.rows) : "";
  const between = lines && table ? gap(10) : "";
  return `<tr><td style="padding:${top}px 0 0">${head(escapeHtml(s.title))}${why}${gap(10)}${lines}${between}${table}</td></tr>`;
}

/** 꼬리말 (js_summary.footer) */
function footer(now: Date): string {
  return `<tr><td align="center" style="padding:20px 0 8px">${p(`<b style="color:${INK}">${BRAND}</b> · ${stamp(now)} 보냄`, 13, SUB)}</td></tr>`;
}

/** `MM-dd HH:mm`, 한국 시각 (js_summary.footer 의 now.strftime("%m-%d %H:%M")) */
function stamp(now: Date): string {
  const parts = STAMP.formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((x) => x.type === type)?.value ?? "";
  return `${part("month")}-${part("day")} ${part("hour")}:${part("minute")}`;
}
