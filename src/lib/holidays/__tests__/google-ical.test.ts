import { describe, it, expect } from "vitest";
import { parseIcs } from "../google-ical";

const SAMPLE_ICS = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Google Inc//Google Calendar 70.9054//EN
X-WR-CALNAME:Holidays in South Korea
BEGIN:VEVENT
DTSTART;VALUE=DATE:20260101
DTEND;VALUE=DATE:20260102
SUMMARY:신정
UID:20260101_holiday@google.com
END:VEVENT
BEGIN:VEVENT
DTSTART;VALUE=DATE:20260301
DTEND;VALUE=DATE:20260302
SUMMARY:삼일절
UID:20260301_holiday@google.com
END:VEVENT
BEGIN:VEVENT
DTSTART;VALUE=DATE:20260505
DTEND;VALUE=DATE:20260506
SUMMARY:어린이날
UID:20260505_holiday@google.com
END:VEVENT
END:VCALENDAR
`;

describe("parseIcs — Google Korean holidays ics", () => {
  it("VEVENT 3건을 Holiday[]로 파싱", () => {
    const holidays = parseIcs(SAMPLE_ICS);
    expect(holidays).toHaveLength(3);
  });

  it("DTSTART;VALUE=DATE:YYYYMMDD → 'YYYY-MM-DD' 정규화", () => {
    const holidays = parseIcs(SAMPLE_ICS);
    expect(holidays[0].date).toBe("2026-01-01");
    expect(holidays[1].date).toBe("2026-03-01");
    expect(holidays[2].date).toBe("2026-05-05");
  });

  it("SUMMARY 한국어 그대로 보존", () => {
    const holidays = parseIcs(SAMPLE_ICS);
    expect(holidays[0].title).toBe("신정");
    expect(holidays[1].title).toBe("삼일절");
    expect(holidays[2].title).toBe("어린이날");
  });

  it("VEVENT 블록 외부 텍스트는 무시", () => {
    const noisy = `garbage line\n${SAMPLE_ICS}\ntrailing junk`;
    expect(parseIcs(noisy)).toHaveLength(3);
  });

  it("DTSTART 누락 VEVENT는 결과에서 제외 (방어)", () => {
    const ics = `BEGIN:VCALENDAR
BEGIN:VEVENT
SUMMARY:이상한 일정
END:VEVENT
END:VCALENDAR`;
    expect(parseIcs(ics)).toHaveLength(0);
  });

  it("빈 문자열 → 빈 배열", () => {
    expect(parseIcs("")).toEqual([]);
  });
});

// 2026-12-31 받은 실제 feed 의 VEVENT 모양(필드·순서·CRLF) 그대로.
// DESCRIPTION 은 접히지 않은 한 줄이다(실제 feed 확인).
// DESCRIPTION 의 `\\n` 은 iCal 이스케이프(백슬래시+n)다 — 줄바꿈이 아니다.
const OBSERVANCE =
  "기념일\\n기념일을 숨기려면 Google Calendar 설정 > 대한민국의 휴일 캘린더로 이동하세요.";
const PUBLIC_HOLIDAY = "공휴일";

function vevent(
  start: string,
  end: string,
  summary: string,
  description?: string,
): string[] {
  return [
    "BEGIN:VEVENT",
    `DTSTART;VALUE=DATE:${start}`,
    `DTEND;VALUE=DATE:${end}`,
    "DTSTAMP:20261231T072946Z",
    `UID:${start}_1csv83v0c999du06aha7lnb8gs@google.com`,
    "CLASS:PUBLIC",
    "CREATED:20240522T193425Z",
    ...(description === undefined ? [] : [`DESCRIPTION:${description}`]),
    "LAST-MODIFIED:20240522T193425Z",
    "SEQUENCE:0",
    "STATUS:CONFIRMED",
    `SUMMARY:${summary}`,
    "END:VEVENT",
  ];
}

function feed(...events: string[][]): string {
  return [
    "BEGIN:VCALENDAR",
    "PRODID:-//Google Inc//Google Calendar 70.9054//EN",
    "VERSION:2.0",
    ...events.flat(),
    "END:VCALENDAR",
  ].join("\r\n");
}

describe("parseIcs — 12/31 은 근무일 (2026-12-31 사용자 지시)", () => {
  it.each([
    ["20261231", "20270101"],
    ["20271231", "20280101"],
  ])("%s 섣달 그믐날(기념일)은 휴일에서 뺀다", (start, end) => {
    const ics = feed(vevent(start, end, "섣달 그믐날", OBSERVANCE));
    expect(parseIcs(ics)).toEqual([]);
  });

  it("12/31 이라도 DESCRIPTION 이 공휴일이면 휴일로 남긴다", () => {
    const ics = feed(
      vevent("20261231", "20270101", "임시공휴일", PUBLIC_HOLIDAY),
    );
    expect(parseIcs(ics)).toEqual([
      { date: "2026-12-31", title: "임시공휴일" },
    ]);
  });

  it("12/31 에 DESCRIPTION 이 없으면 휴일에서 뺀다", () => {
    const ics = feed(vevent("20261231", "20270101", "섣달 그믐날"));
    expect(parseIcs(ics)).toEqual([]);
  });

  it("앞 일정의 공휴일 표시가 DESCRIPTION 없는 12/31 로 새지 않는다", () => {
    const ics = feed(
      vevent("20261225", "20261226", "크리스마스", PUBLIC_HOLIDAY),
      vevent("20261231", "20270101", "섣달 그믐날"),
    );
    expect(parseIcs(ics).map((h) => h.date)).toEqual(["2026-12-25"]);
  });

  it("12/31 은 제목이 달라도 뺀다 — 판별은 날짜로 한다", () => {
    const ics = feed(vevent("20261231", "20270101", "제야", OBSERVANCE));
    expect(parseIcs(ics)).toEqual([]);
  });

  it("12/24 크리스마스 이브(기념일)는 지금처럼 휴일이다", () => {
    const ics = feed(
      vevent("20261224", "20261225", "크리스마스 이브", OBSERVANCE),
    );
    expect(parseIcs(ics)).toEqual([
      { date: "2026-12-24", title: "크리스마스 이브" },
    ]);
  });

  it("12/25 크리스마스·1/1 새해첫날(공휴일)은 휴일이다", () => {
    const ics = feed(
      vevent("20261225", "20261226", "크리스마스", PUBLIC_HOLIDAY),
      vevent("20270101", "20270102", "새해첫날", PUBLIC_HOLIDAY),
    );
    expect(parseIcs(ics)).toEqual([
      { date: "2026-12-25", title: "크리스마스" },
      { date: "2027-01-01", title: "새해첫날" },
    ]);
  });

  it("실제 feed 에서 뽑은 일정(CRLF)을 함께 읽으면 12/31 섣달 그믐날만 빠진다", () => {
    const ics = feed(
      vevent("20261224", "20261225", "크리스마스 이브", OBSERVANCE),
      vevent("20261225", "20261226", "크리스마스", PUBLIC_HOLIDAY),
      vevent("20261231", "20270101", "섣달 그믐날", OBSERVANCE),
      vevent("20270101", "20270102", "새해첫날", PUBLIC_HOLIDAY),
    );
    expect(parseIcs(ics).map((h) => h.date)).toEqual([
      "2026-12-24",
      "2026-12-25",
      "2027-01-01",
    ]);
  });
});
