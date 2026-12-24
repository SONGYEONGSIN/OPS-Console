/**
 * 자동화 보고 메일 부품 — jinhak-inspect 정시 알림 메일(`js_mail_kit.py` · `js_mail.py`)에서 옮겼다.
 *
 * 메일 앱은 <style> 을 믿을 수 없어 모양을 인라인 스타일과 hex 색으로 적는다(Tailwind 를 쓸 수 없다).
 * 그래서 색·글꼴·칸 너비는 이 파일 한 곳에만 둔다. 값은 원본과 같다 — 고치면 jinhak 메일과 꼴이 갈린다.
 * 일부러 다르게 둔 것은 그 자리 주석에 적었다(항목 칸 너비·값 칸 꺾기).
 *
 * `p`·`head` 는 escape 한 HTML 을 받고, `kv`·`button`·`preheader` 는 글을 받아 스스로 escape 한다(원본과 같다).
 */

/** 초록 — 띠·섹션 머리·단추 글 (js_mail_kit.ACCENT) */
const ACCENT = "#006547";
/** 연초록 — 단추 바탕 (js_mail_kit.TINT) */
const TINT = "#e4f0e9";
/** 먹색 — 내용 글 (js_mail_kit.INK) */
export const INK = "#1c1b1a";
/** 회색 — 작은 줄·항목·꼬리말 (js_mail_kit.SUB) */
export const SUB = "#5b5a56";
/** 미리보기 글 색 (js_mail_kit.GROUND). 메일 바탕색은 넣지 않는다 — 메일 앱 바탕을 따른다 */
const GROUND = "#dedad2";
/** 섹션 사이 선 · 항목│값 세로선 (js_mail.RULE) */
const RULE = "#dddcd6";
/** 머리의 안내 글 (js_summary.hero 의 flag 색) */
export const NOTE = "#9a3412";

/** Pretendard, 없으면 맑은 고딕 (js_mail_kit.FONT) */
export const FONT =
  "Pretendard,'Malgun Gothic','맑은 고딕',Apple SD Gothic Neo,sans-serif";
/** 웹폰트 — 틀이 non-mso 분기 안에서 건다 (js_mail_kit.WEBFONT) */
export const WEBFONT =
  "https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.min.css";

/**
 * 「항목」 칸 너비 — 원본(js_mail.LABEL_W)은 108 이다. 경쟁률 관리자 메일은 항목 칸에 대학명이 와서 넓혔다:
 * 웹폰트를 안 받는 메일 앱은 맑은 고딕으로 그려 한글 한 자가 14px 이라, '서울과학기술대학교'(9자 126px)에
 * 오른쪽 여백 10 을 더한 136 이 한 줄에 드는 가장 작은 8 단위 값이다(Pretendard 로만 재면 128, 2026-12-24).
 */
const LABEL_W = 136;

/**
 * 휴대폰 규칙 — js_mail.CSS(= js_mail_kit.CSS + 단추)에서 그림 규칙(.hero·.heroc)과
 * 단추 칸 규칙(.btnc)을 뺐다. 이 틀에는 그림이 없고, 단추는 칸이 아니라 머리 안에 둔다.
 */
export const CSS =
  "@media (max-width:480px){.col{display:block!important;width:100%!important;padding-right:0!important}" +
  ".colr{padding-top:6px!important;text-align:left!important}" +
  ".h1{font-size:24px!important;line-height:34px!important}}" +
  "@media (max-width:480px){.btn{padding:13px 20px!important}}";

/** < > & " ' 를 바꾼다 — 작은따옴표까지 (js_mail_kit.e = 파이썬 html.escape(quote=True)) */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");
}

/** 높이만 있는 빈 칸 (js_mail_kit.gap) */
export function gap(h: number): string {
  return `<div style="height:${h}px;line-height:${h}px;font-size:0">&nbsp;</div>`;
}

/** 글 한 단락 — 줄 높이는 크기 × 1.55 반올림. `html` 은 escape 한 것 (js_mail_kit.p) */
export function p(
  html: string,
  size = 16,
  color: string = INK,
  { bold = false, margin = "0" }: { bold?: boolean; margin?: string } = {},
): string {
  return (
    `<p style="margin:${margin};font-family:${FONT};font-size:${size}px;` +
    `line-height:${Math.round(size * 1.55)}px;color:${color};word-break:keep-all;` +
    `${bold ? "font-weight:bold;" : ""}">${html}</p>`
  );
}

/** 초록 띠 2px — 칠한 칸이라 Outlook 에서도 같은 두께 (js_mail_kit.bar) */
export function bar(): string {
  return `<tr><td height="2" bgcolor="${ACCENT}" style="height:2px;line-height:2px;font-size:0;background:${ACCENT}">&nbsp;</td></tr>`;
}

/** 섹션 사이 회색 1px 선 — 칠한 칸이라 Outlook 에서도 같은 두께 (js_summary.rule) */
export function rule(top: number): string {
  return (
    `<tr><td style="padding:${top}px 0 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">` +
    `<tr><td height="1" bgcolor="${RULE}" style="height:1px;line-height:1px;font-size:0;mso-line-height-rule:exactly;` +
    `background:${RULE}">&nbsp;</td></tr></table></td></tr>`
  );
}

/** 섹션 머리 — 16px 초록 굵게. `html` 은 escape 한 것 (js_mail.head) */
export function head(html: string): string {
  return p(`<b>${html}</b>`, 16, ACCENT);
}

/**
 * 「항목 │ 값」 한 줄 — 값은 한 줄에 사실 하나.
 * - 값이 "\t" 로 시작하면 13px 회색 「·」 들인 줄
 * - 항목이 "\t" 로 시작하면 갈래 줄(13px · 10px 들임 · 위 여백 8)
 */
export type KvRow = { label: string; values: string[] };

/**
 * 「항목 │ 값」 두 칸 표 — 항목은 `LABEL_W` 칸의 회색 작은 글, 값은 세로선 오른쪽.
 * 칸 너비를 고정해 긴 글이 항목 칸을 줄여 표마다 값 자리가 어긋나는 일을 막는다.
 * 세로선은 값 칸 왼쪽 테두리라 Outlook 표에서도 남는다. 항목·값은 여기서 escape 한다 (js_mail.kv)
 *
 * 값 칸은 공백 없는 긴 글(주소)도 칸 안에서 꺾는다 — 원본에 없는 것으로, 휴대폰 폭에서 링크오류 주소가
 * 칸 밖으로 넘쳐 화면이 옆으로 밀렸다. 한글 낱말은 글의 keep-all 그대로 안 쪼갠다. `word-wrap` 은
 * `overflow-wrap` 의 옛 별칭이라 뒤에 적힌 쪽이 이긴다 — `anywhere` 를 뒤에 둬야 새 메일 앱에서 산다.
 */
export function kv(rows: KvRow[]): string {
  const tr = rows.map(({ label, values }, i) => {
    const sub = label.startsWith("\t");
    const pad = i === 0 ? 0 : sub ? 8 : 12;
    const name = p(
      `<span style="word-break:keep-all;overflow-wrap:anywhere">${escapeHtml(label.trim())}</span>`,
      sub ? 13 : 14,
      SUB,
    );
    return (
      `<tr><td valign="top" width="${LABEL_W}" style="width:${LABEL_W}px;padding:${pad + 1}px 10px 0 ${sub ? 10 : 0}px">${name}</td>` +
      `<td valign="top" style="padding:${pad}px 0 0 12px;border-left:1px solid ${RULE};word-wrap:break-word;overflow-wrap:anywhere">${values.map(kvValue).join("")}</td></tr>`
    );
  });
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="table-layout:fixed">` +
    `<colgroup><col width="${LABEL_W}"><col></colgroup>${tr.join("")}</table>`
  );
}

/**
 * 값 한 줄 (js_mail._val 의 두 갈래) — "\t" 로 시작하면 13px 「·」 들인 줄(내어쓰기라 꺾여도 글 첫 자리에,
 * 밑줄 뒤에서 꺾음), 아니면 15px 먹색. ◆ 줄·「확인할 것」·프로시저 이름 갈래와 js_mail.tidy(개조식으로
 * 끝 바꾸기)는 정시 점검표 전용이라 옮기지 않았다 — tidy 는 글을 고쳐 쓴다.
 */
function kvValue(v: string, j: number): string {
  if (v.startsWith("\t")) {
    return (
      `<p style="margin:2px 0 0 21px;text-indent:-11px;font-family:${FONT};font-size:13px;line-height:20px;` +
      `color:${SUB};word-break:keep-all">·&nbsp;${escapeHtml(v.slice(1)).replace(/_/g, "_<wbr>")}</p>`
    );
  }
  return p(escapeHtml(v), 15, INK, { margin: j ? "3px 0 0" : "0" });
}

/**
 * 단추 — 연초록 칠 · 초록 굵은 글, 높이 36. 클래식 Outlook 은 VML 둥근 사각형, 나머지 앱은 a.
 * 두 갈래가 같은 주소를 가리킨다. 주소·글은 여기서 escape 한다 (js_mail.button)
 */
export function button(url: string, label: string): string {
  const href = escapeHtml(url);
  const text = escapeHtml(label);
  // 파이썬 len 처럼 글자(코드 포인트) 수로 센다
  const width = 14 * Array.from(label).length + 40;
  const vml =
    `<!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" ` +
    `href="${href}" style="height:36px;v-text-anchor:middle;width:${width}px" arcsize="50%" stroke="f" fillcolor="${TINT}">` +
    `<w:anchorlock/><center style="color:${ACCENT};font-family:Pretendard,'Malgun Gothic',sans-serif;font-size:14px;` +
    `font-weight:bold">${text}</center></v:roundrect><![endif]-->`;
  const a =
    `<!--[if !mso]><!-- --><a class="btn" href="${href}" style="display:inline-block;background:${TINT};border-radius:22px;padding:9px 18px;` +
    `font-family:${FONT};font-size:14px;line-height:18px;color:${ACCENT};font-weight:bold;text-decoration:none;white-space:nowrap;` +
    `mso-hide:all">${text}</a><!--<![endif]-->`;
  return vml + a;
}

/** 받은편지함 목록에서 제목 다음에 보이는 글 — 본문에서는 숨긴다. 글은 여기서 escape 한다 (js_mail_kit.preheader) */
export function preheader(text: string): string {
  return (
    `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${GROUND};opacity:0">` +
    `${escapeHtml(text)}${"&#8199;&#65279;&#847; ".repeat(30)}</div>`
  );
}
