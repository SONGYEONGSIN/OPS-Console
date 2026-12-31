/**
 * Google 'Holidays in South Korea' 공개 캘린더 iCal feed.
 * 인증 불필요, 외부 종속성 없음. Next fetch revalidate로 24h 캐시.
 */
export type Holiday = {
  /** 'YYYY-MM-DD' (KST 날짜) */
  date: string;
  title: string;
};

const KOREAN_HOLIDAYS_ICS_URL =
  "https://calendar.google.com/calendar/ical/ko.south_korea%23holiday%40group.v.calendar.google.com/public/basic.ics";

/**
 * 휴일로 치지 않는 날(MM-DD). Google 은 12/31 섣달 그믐날을 기념일로 싣지만
 * 근무일이다(2026-12-31 사용자 지시). 이날도 '공휴일'로 표시된 일정은 휴일이다.
 */
const WORKING_DAYS_MMDD: ReadonlySet<string> = new Set(["12-31"]);

/** 근무일로 정한 날인데 공휴일 표시가 없으면 true — 결과에서 뺀다. */
function isWorkingDay(date: string, description: string | null): boolean {
  if (!WORKING_DAYS_MMDD.has(date.slice(5))) return false;
  return !description?.startsWith("공휴일");
}

/**
 * ICS 텍스트 → Holiday[]. DTSTART;VALUE=DATE만 처리 (종일 이벤트).
 * 12/31 은 DESCRIPTION 이 '공휴일'로 시작할 때만 남긴다(WORKING_DAYS_MMDD).
 */
export function parseIcs(text: string): Holiday[] {
  const holidays: Holiday[] = [];
  const lines = text.split(/\r?\n/);
  let inEvent = false;
  let date: string | null = null;
  let title: string | null = null;
  let description: string | null = null;

  for (const line of lines) {
    if (line === "BEGIN:VEVENT") {
      inEvent = true;
      date = null;
      title = null;
      description = null;
      continue;
    }
    if (line === "END:VEVENT") {
      if (inEvent && date && title && !isWorkingDay(date, description)) {
        holidays.push({ date, title });
      }
      inEvent = false;
      continue;
    }
    if (!inEvent) continue;

    // DTSTART;VALUE=DATE:YYYYMMDD
    const dtMatch = /^DTSTART(?:;[^:]+)?:(\d{8})$/.exec(line);
    if (dtMatch) {
      const ymd = dtMatch[1];
      date = `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;
      continue;
    }
    // SUMMARY:...
    if (line.startsWith("SUMMARY:")) {
      title = line.slice("SUMMARY:".length).trim();
    }
    // DESCRIPTION:공휴일 또는 기념일\n... — 앞머리만 본다(접혀 이어지는 줄은 무시)
    if (line.startsWith("DESCRIPTION:")) {
      description = line.slice("DESCRIPTION:".length);
    }
  }

  return holidays;
}

/** Google 한국 공휴일 캘린더 fetch + 파싱. 24h revalidate 캐시. */
export async function fetchKoreanHolidays(): Promise<Holiday[]> {
  const res = await fetch(KOREAN_HOLIDAYS_ICS_URL, {
    next: { revalidate: 86400 },
  });
  if (!res.ok) return [];
  const text = await res.text();
  return parseIcs(text);
}
