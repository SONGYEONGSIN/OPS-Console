import { kstFormat } from "@/lib/kst-format";
import { pollerSection, type PollerLine } from "./digest-pollers";
import {
  renderReportMail,
  type ReportMail,
  type ReportSection,
} from "./report-mail/layout";
import type { AutomationCadence, AutomationRunEntry } from "./types";

/**
 * 자동화 일일 보고 — 잡별 상태 판정과 메시지 렌더 (순수).
 *
 * 즉시 실패 알림이 못 잡는 구멍을 메우는 게 목적이다: 잡이 **아예 안 돌면** 실패 이벤트
 * 자체가 없어 알림이 뜰 수가 없다(스케줄러 죽음·회사 PC 꺼짐). 그래서 '오늘 무슨 일이
 * 있었나'가 아니라 '마지막 실행이 주기에 비해 너무 오래됐나'로 판정한다.
 */

/** 일일 보고 메일의 고정 글 — 윤문은 여기만 고친다. 「회사 PC 폴러」 섹션은 digest-pollers.ts 의 POLLER_COPY */
export const DIGEST_COPY = {
  subject: (date: string) => `자동화 일일 보고 — ${date}`,
  /** 작은 줄 「운영부 상황실 · {kind} · 날짜」 */
  kind: "자동화 일일 보고",
  /** 큰 제목과 섹션 머리 */
  failed: (n: number) => `실패 ${n}건`,
  stale: (n: number) => `미실행 ${n}건`,
  /** 실패·미실행·멈춘 폴러가 없을 때 큰 제목 */
  allClear: "이상 없음",
  /** 건수 줄의 회색 머리 */
  countsLabel: "자동화",
  /** 건수 줄·미리보기의 다섯 수 (이 순서) */
  counts: {
    ok: (n: number) => `정상 ${n}`,
    failed: (n: number) => `실패 ${n}`,
    stale: (n: number) => `미실행 ${n}`,
    skipped: (n: number) => `건너뜀 ${n}`,
    off: (n: number) => `꺼짐 ${n}`,
  },
  /** 미리보기 끝·큰 제목 끝 — 멈춘 폴러가 있을 때만 */
  pollersStopped: (n: number) => `폴러 ${n}개 멈춤`,
  notes: [
    "자동화 실행 결과를 하루 한 번 모아 알려드립니다.",
    "실패는 발생 즉시 따로 알림이 갑니다.",
  ],
  /** 미실행 줄 「{잡} │ 마지막 {HH:mm ‖ —}」 */
  lastRun: (time: string) => `마지막 ${time}`,
  /** 미실행 줄의 내용 — 판정(stateOf)이 남긴다 */
  staleOverdue: "예정 주기를 넘도록 실행 없음",
  staleNever: "실행 기록 없음",
  okSection: (n: number) => `정상 ${n}개`,
  /** 정상 칸의 한 줄 「▪ {잡}」 — 기호 ▪(U+25AA)는 사용자 지시(2026-12-25)라 윤문 대상이 아니다 */
  okItem: (job: string) => `▪ ${job}`,
  /** 정상 줄에서 오늘 두 번 이상 돈 잡 */
  runCount: (job: string, n: number) => `${job}(${n})`,
} as const;

export type DigestStatus =
  "failed" | "stale" | "skipped" | "off" | "ok" | "idle";

export type DigestJobState = {
  jobId: string;
  label: string;
  status: DigestStatus;
  lastRunAt: string | null;
  runCount: number;
  failCount: number;
  message: string;
};

export type DigestInput = {
  job: {
    id: string;
    label: string;
    cadence: AutomationCadence;
    manualOnly?: boolean;
  };
  enabled: boolean;
  lastRunAt: string | null;
  /** 오늘(KST) 이 잡의 실행 기록. */
  todayRuns: AutomationRunEntry[];
};

/**
 * 주기별 '이 정도 안 돌면 이상하다' 임계(시간).
 *
 * 실행 예정 시각을 계산하지 않고 임계로만 보는 이유 — 격주 게이트·공휴일·수동 재실행 때문에
 * 예정 시각 대비 판정은 오탐이 잦다. weekday는 금→월 공백(72h)을 넘겨야 하므로 96h.
 */
const STALE_AFTER_HOURS: Record<AutomationCadence, number | null> = {
  hourly: 3,
  weekday: 96,
  daily: 48,
  weekly: 216,
  monthly: 840,
  manual: null,
};

const HOUR_MS = 60 * 60 * 1000;

/** 문제 건이 먼저 보이도록. 같은 등급 안에서는 입력 순서(=registry 순서)를 지킨다. */
const STATUS_ORDER: Record<DigestStatus, number> = {
  failed: 0,
  stale: 1,
  skipped: 2,
  off: 3,
  ok: 4,
  idle: 5,
};

function isStale(
  cadence: AutomationCadence,
  lastRunAt: string | null,
  now: Date,
): boolean {
  const limit = STALE_AFTER_HOURS[cadence];
  if (limit === null) return false;
  if (!lastRunAt) return true;
  const last = new Date(lastRunAt).getTime();
  if (Number.isNaN(last)) return true;
  return now.getTime() - last > limit * HOUR_MS;
}

function stateOf(input: DigestInput, now: Date): DigestJobState {
  const { job, enabled, lastRunAt, todayRuns } = input;
  const actual = todayRuns.filter((r) => !r.skipped);
  const failures = actual.filter((r) => !r.ok);
  const base = {
    jobId: job.id,
    label: job.label,
    lastRunAt,
    runCount: actual.length,
    failCount: failures.length,
  };

  if (failures.length > 0) {
    const latest = [...failures].sort((a, b) =>
      b.ranAt.localeCompare(a.ranAt),
    )[0];
    return { ...base, status: "failed", message: latest.message };
  }
  if (actual.length > 0) return { ...base, status: "ok", message: "" };
  if (todayRuns.length > 0)
    return { ...base, status: "skipped", message: todayRuns[0].message };

  // 오늘 기록이 없는 경우 — 안 돌아도 되는 잡인지부터 가린다.
  if (!enabled && !job.manualOnly)
    return { ...base, status: "off", message: "자동 실행 꺼짐" };
  if (!isStale(job.cadence, lastRunAt, now))
    return { ...base, status: "idle", message: "" };
  return {
    ...base,
    status: "stale",
    message: lastRunAt ? DIGEST_COPY.staleOverdue : DIGEST_COPY.staleNever,
  };
}

export function buildDigest(
  inputs: DigestInput[],
  now: Date,
): DigestJobState[] {
  return inputs
    .map((input) => stateOf(input, now))
    .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]);
}

// ── 렌더 ────────────────────────────────────────────────────────────────

const KST = "Asia/Seoul";

function formatTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return kstFormat({
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

/**
 * 두 시각이 같은 KST 날짜인가 — '오늘 실행분' 추림에 쓴다.
 *
 * 서버는 UTC로 돌고 기록도 UTC로 들어오는데, 하루 경계는 KST여야 한다. UTC 기준으로
 * 자르면 오전 9시 이전 실행이 전날로 밀린다.
 */
export function isSameKstDay(iso: string, now: Date): boolean {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return false;
  const day = (x: Date) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: KST }).format(x);
  return day(d) === day(now);
}

/** 제목 날짜 「08. 06.」 — 한국 날짜 */
const SUBJECT_DATE = kstFormat({ month: "2-digit", day: "2-digit" });

/**
 * 일일 보고 메일. `pollers` 가 null 이면 폴러 상태를 못 읽은 것이다 — 폴러 섹션 없이 보낸다.
 * 글은 escape 하지 않고 넘긴다 — 틀(layout)이 전부 escape 한다.
 */
export function renderDigestMail(
  states: DigestJobState[],
  now: Date,
  pollers: PollerLine[] | null,
): ReportMail {
  const counts = countsText(states);
  const down = (pollers ?? []).filter((p) => p.verdict === "stopped").length;
  return renderReportMail(
    {
      subject: DIGEST_COPY.subject(SUBJECT_DATE.format(now)),
      preheader:
        down > 0 ? `${counts} · ${DIGEST_COPY.pollersStopped(down)}` : counts,
      kind: DIGEST_COPY.kind,
      title: titleOf(states, down),
      lines: [{ label: DIGEST_COPY.countsLabel, text: counts }],
      notes: [...DIGEST_COPY.notes],
      sections: digestSections(states, pollers),
    },
    now,
  );
}

function pick(states: DigestJobState[], status: DigestStatus) {
  return states.filter((s) => s.status === status);
}

/**
 * 「실패 n건 · 미실행 n건 · 폴러 n개 멈춤」 — 0 인 것은 빼고, 셋 다 없으면 「이상 없음」.
 * 폴러만 멈춘 날 가장 큰 글자가 「이상 없음」이면 반대로 말한다. 폴러를 못 읽었으면(null) 멈춘 수는 0 이다.
 */
function titleOf(states: DigestJobState[], stoppedPollers: number): string {
  const failed = pick(states, "failed").length;
  const stale = pick(states, "stale").length;
  const parts = [
    ...(failed > 0 ? [DIGEST_COPY.failed(failed)] : []),
    ...(stale > 0 ? [DIGEST_COPY.stale(stale)] : []),
    ...(stoppedPollers > 0 ? [DIGEST_COPY.pollersStopped(stoppedPollers)] : []),
  ];
  return parts.length > 0 ? parts.join(" · ") : DIGEST_COPY.allClear;
}

/** 「정상 n · 실패 n · 미실행 n · 건너뜀 n · 꺼짐 n」 — idle 은 세지 않는다 */
function countsText(states: DigestJobState[]): string {
  const n = (status: DigestStatus) => pick(states, status).length;
  const { ok, failed, stale, skipped, off } = DIGEST_COPY.counts;
  return [
    ok(n("ok")),
    failed(n("failed")),
    stale(n("stale")),
    skipped(n("skipped")),
    off(n("off")),
  ].join(" · ");
}

/** 실패 → 미실행 → 회사 PC 폴러 → 정상. 빈 섹션은 틀이 건너뛴다 */
function digestSections(
  states: DigestJobState[],
  pollers: PollerLine[] | null,
): ReportSection[] {
  const failed = pick(states, "failed");
  const stale = pick(states, "stale");
  const ok = pick(states, "ok");
  const polled = pollers ? pollerSection(pollers) : null;
  return [
    {
      title: DIGEST_COPY.failed(failed.length),
      rows: failed.map((s) => ({
        label: s.label,
        values: [formatTime(s.lastRunAt), s.message],
      })),
    },
    {
      title: DIGEST_COPY.stale(stale.length),
      rows: stale.map((s) => ({
        label: s.label,
        values: [DIGEST_COPY.lastRun(formatTime(s.lastRunAt)), s.message],
      })),
    },
    ...(polled ? [polled] : []),
    {
      title: DIGEST_COPY.okSection(ok.length),
      // 잡 하나당 한 줄 「▪ A(2)」 「▪ B」 — 오늘 두 번 이상 돈 잡만 횟수를 단다
      lines: ok.map((s) =>
        DIGEST_COPY.okItem(
          s.runCount > 1 ? DIGEST_COPY.runCount(s.label, s.runCount) : s.label,
        ),
      ),
    },
  ];
}
