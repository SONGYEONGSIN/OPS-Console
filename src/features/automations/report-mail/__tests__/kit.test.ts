import { describe, it, expect } from "vitest";
import {
  CSS,
  bar,
  button,
  escapeHtml,
  gap,
  head,
  kv,
  p,
  preheader,
  rule,
} from "../kit";

/**
 * jinhak-inspect 정시 알림 메일(js_mail_kit.py · js_mail.py)의 부품을 옮긴 것이라 값이 원본과 같아야 한다
 * (항목 칸 너비·값 칸 꺾기만 일부러 다르다 — kit.ts 주석).
 * 메일 앱은 <style> 을 믿을 수 없어 모양이 인라인 스타일에 있다 — 글자만이 아니라 모양까지 단언한다.
 */

const FONT =
  "Pretendard,'Malgun Gothic','맑은 고딕',Apple SD Gothic Neo,sans-serif";

describe("escapeHtml", () => {
  it("< > & \" ' 를 모두 바꾼다 — 작은따옴표까지(파이썬 html.escape 와 같다)", () => {
    expect(escapeHtml(`<a href="x">Tom's & co</a>`)).toBe(
      "&lt;a href=&quot;x&quot;&gt;Tom&#x27;s &amp; co&lt;/a&gt;",
    );
  });
});

describe("p — 글 한 단락", () => {
  it("Pretendard 글꼴 스택에 줄 높이는 글자 크기 × 1.55 반올림(15px → 23px)", () => {
    expect(p("본문", 15)).toBe(
      `<p style="margin:0;font-family:${FONT};font-size:15px;line-height:23px;color:#1c1b1a;word-break:keep-all;">본문</p>`,
    );
  });

  it("기본은 16px 먹색 — 줄 높이 25px", () => {
    expect(p("본문")).toContain(
      "font-size:16px;line-height:25px;color:#1c1b1a;",
    );
  });

  it("색·굵게·위 여백을 받는다", () => {
    expect(p("x", 13, "#5b5a56", { bold: true, margin: "12px 0 0" })).toBe(
      `<p style="margin:12px 0 0;font-family:${FONT};font-size:13px;line-height:20px;color:#5b5a56;word-break:keep-all;font-weight:bold;">x</p>`,
    );
  });
});

describe("gap", () => {
  it("높이만 있는 빈 칸 — 줄 높이·글자 크기로 메일 앱이 키우지 못하게", () => {
    expect(gap(14)).toBe(
      '<div style="height:14px;line-height:14px;font-size:0">&nbsp;</div>',
    );
  });
});

describe("bar — 초록 띠", () => {
  it("2px 칠한 칸(bgcolor + background) — Outlook 에서도 같은 두께", () => {
    expect(bar()).toBe(
      '<tr><td height="2" bgcolor="#006547" style="height:2px;line-height:2px;font-size:0;background:#006547">&nbsp;</td></tr>',
    );
  });
});

describe("rule — 섹션 사이 회색 선", () => {
  it("1px #dddcd6 칠한 칸, 위 여백은 인자로", () => {
    const html = rule(26);
    expect(html).toContain('<tr><td style="padding:26px 0 0">');
    expect(html).toContain(
      '<td height="1" bgcolor="#dddcd6" style="height:1px;line-height:1px;font-size:0;mso-line-height-rule:exactly;background:#dddcd6">&nbsp;</td>',
    );
  });
});

describe("head — 섹션 머리", () => {
  it("16px 초록 굵게", () => {
    expect(head("실패 1건")).toBe(
      `<p style="margin:0;font-family:${FONT};font-size:16px;line-height:25px;color:#006547;word-break:keep-all;"><b>실패 1건</b></p>`,
    );
  });
});

describe("kv — 「항목 │ 값」 두 칸 표", () => {
  const html = kv([
    { label: "사유", values: ["엑셀 다운로드 타임아웃", "다시 시도 2회"] },
    { label: "시각", values: ["12. 24. 11:00"] },
  ]);

  it("칸 너비 고정 — table-layout:fixed 에 항목 칸 136px(대학명 9자가 한 줄에 든다)", () => {
    expect(html).toContain(
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="table-layout:fixed">',
    );
    expect(html).toContain('<colgroup><col width="136"><col></colgroup>');
  });

  it("항목은 136px 칸에 14px 회색 글", () => {
    expect(html).toContain(
      '<td valign="top" width="136" style="width:136px;padding:1px 10px 0 0px">',
    );
    expect(html).toContain(
      `<p style="margin:0;font-family:${FONT};font-size:14px;line-height:22px;color:#5b5a56;word-break:keep-all;"><span style="word-break:keep-all;overflow-wrap:anywhere">사유</span></p>`,
    );
  });

  it("값 칸 왼쪽에 1px #dddcd6 세로선 — 위 여백은 첫 줄 0, 다음 줄 12", () => {
    expect(html).toContain(
      '<td valign="top" style="padding:0px 0 0 12px;border-left:1px solid #dddcd6;word-wrap:break-word;overflow-wrap:anywhere">',
    );
    expect(html).toContain(
      '<td valign="top" style="padding:12px 0 0 12px;border-left:1px solid #dddcd6;word-wrap:break-word;overflow-wrap:anywhere">',
    );
    expect(html).toContain('style="width:136px;padding:13px 10px 0 0px"');
  });

  it("값은 한 줄에 사실 하나 — 15px 먹색, 둘째 줄부터 위 여백 3px", () => {
    expect(html).toContain(
      `<p style="margin:0;font-family:${FONT};font-size:15px;line-height:23px;color:#1c1b1a;word-break:keep-all;">엑셀 다운로드 타임아웃</p>`,
    );
    expect(html).toContain(
      `<p style="margin:3px 0 0;font-family:${FONT};font-size:15px;line-height:23px;color:#1c1b1a;word-break:keep-all;">다시 시도 2회</p>`,
    );
  });

  it("값 칸은 공백 없는 긴 주소도 칸 안에서 꺾는다 — 한글 낱말은 keep-all 그대로", () => {
    // 휴대폰 폭에서 링크오류 줄의 주소가 값 칸 밖으로 넘쳐 화면이 옆으로 밀렸다.
    // word-wrap 은 overflow-wrap 의 옛 별칭이라 뒤에 적힌 쪽이 이긴다 — anywhere 를 뒤에 둔다.
    const t = kv([
      {
        label: "가천대학교",
        values: [
          "404 · https://addon.jinhakapply.com/RatioV1/RatioH/Ratio10920591.html",
        ],
      },
    ]);
    expect(t).toContain(
      '<td valign="top" style="padding:0px 0 0 12px;border-left:1px solid #dddcd6;word-wrap:break-word;overflow-wrap:anywhere">',
    );
    expect(t).toContain(
      `<p style="margin:0;font-family:${FONT};font-size:15px;line-height:23px;color:#1c1b1a;word-break:keep-all;">404 · https://addon.jinhakapply.com/RatioV1/RatioH/Ratio10920591.html</p>`,
    );
  });

  it('"\\t" 로 시작하는 값은 13px 회색 「·」 들인 줄 — 꺾여도 글 첫 자리에 맞춘다', () => {
    const t = kv([
      { label: "세팅", values: ["접수 마감 17:00", "\t마감 후 18:00 공개"] },
    ]);
    expect(t).toContain(
      `<p style="margin:2px 0 0 21px;text-indent:-11px;font-family:${FONT};font-size:13px;line-height:20px;color:#5b5a56;word-break:keep-all">·&nbsp;마감 후 18:00 공개</p>`,
    );
  });

  it('"\\t" 들인 줄은 밑줄 뒤에서 꺾일 수 있다', () => {
    const t = kv([{ label: "세팅", values: ["\tRatio_12341_1.html"] }]);
    expect(t).toContain("·&nbsp;Ratio_<wbr>12341_<wbr>1.html</p>");
  });

  it('"\\t" 로 시작하는 항목은 갈래 줄 — 13px, 10px 들이고 위 여백 8', () => {
    const t = kv([
      { label: "결제 전 확인", values: ["a"] },
      { label: "\t갈래", values: ["b"] },
    ]);
    expect(t).toContain('style="width:136px;padding:9px 10px 0 10px"');
    expect(t).toContain(
      '<td valign="top" style="padding:8px 0 0 12px;border-left:1px solid #dddcd6;word-wrap:break-word;overflow-wrap:anywhere">',
    );
    expect(t).toContain(
      'font-size:13px;line-height:20px;color:#5b5a56;word-break:keep-all;"><span style="word-break:keep-all;overflow-wrap:anywhere">갈래</span>',
    );
  });

  it("항목·값을 escape 한다", () => {
    const t = kv([{ label: "<b>잡</b>", values: [`A & "B"`, "\t<i>'C'</i>"] }]);
    expect(t).toContain("&lt;b&gt;잡&lt;/b&gt;");
    expect(t).toContain("A &amp; &quot;B&quot;");
    expect(t).toContain("·&nbsp;&lt;i&gt;&#x27;C&#x27;&lt;/i&gt;");
    expect(t).not.toContain("<b>잡");
    expect(t).not.toContain("<i>");
  });
});

describe("preheader — 받은편지함 미리보기 글", () => {
  it("본문에서는 숨긴다 — display:none·mso-hide:all, 글은 escape", () => {
    const html = preheader("실패 1건 <긴급>");
    expect(html).toContain(
      '<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:#dedad2;opacity:0">실패 1건 &lt;긴급&gt;',
    );
  });

  it("뒤에 빈 글자 30벌을 붙여 본문 첫 줄이 미리보기로 새지 않게 한다", () => {
    expect(preheader("x").split("&#8199;&#65279;&#847; ").length - 1).toBe(30);
  });
});

describe("button — 단추", () => {
  const html = button(
    "https://ops.example.com/r/briefing/abc?x=1&y=2",
    "미리보기 열기",
  );

  it("클래식 Outlook 용 VML 과 그 밖의 앱용 a 가 같은 주소를 가리킨다", () => {
    const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
    expect(hrefs).toEqual([
      "https://ops.example.com/r/briefing/abc?x=1&amp;y=2",
      "https://ops.example.com/r/briefing/abc?x=1&amp;y=2",
    ]);
    expect(html).toContain(
      '<!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href=',
    );
    expect(html).toContain('<!--[if !mso]><!-- --><a class="btn" href=');
  });

  it("VML 은 높이 36 · 너비 글자 수 × 14 + 40 · 연초록 칠", () => {
    expect(html).toContain(
      'style="height:36px;v-text-anchor:middle;width:138px" arcsize="50%" stroke="f" fillcolor="#e4f0e9"',
    );
  });

  it("a 는 연초록 바탕에 초록 굵은 14px 글, 둥근 모서리", () => {
    expect(html).toContain(
      "display:inline-block;background:#e4f0e9;border-radius:22px;padding:9px 18px;",
    );
    expect(html).toContain(
      "font-size:14px;line-height:18px;color:#006547;font-weight:bold;text-decoration:none;white-space:nowrap;mso-hide:all",
    );
  });

  it("글자를 escape 한다", () => {
    const b = button("https://x", "<열기>");
    expect(b).toContain("&lt;열기&gt;</center>");
    expect(b).toContain("&lt;열기&gt;</a>");
  });
});

describe("CSS — 휴대폰 규칙", () => {
  it("제목 24px · 단추 높이 44 규칙을 담고, 그림 규칙(.hero)은 뺐다", () => {
    expect(CSS).toContain(
      ".h1{font-size:24px!important;line-height:34px!important}",
    );
    expect(CSS).toContain(".btn{padding:13px 20px!important}");
    expect(CSS).not.toContain(".hero");
  });
});
