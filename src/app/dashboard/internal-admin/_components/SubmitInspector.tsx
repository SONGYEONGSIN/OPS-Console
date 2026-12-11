"use client";

import { useState, useTransition } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { useRouter } from "next/navigation";
import { InspectorPanel } from "../../_components/inspector/InspectorPanel";
import { Divider } from "../../_components/inspector/list-variants/shared";
import type { SubmitListRow } from "@/features/sms-sender/submit/queries";
import type { VerifyResult } from "@/features/sms-sender/submit/schemas";
import { sendSubmission } from "@/features/sms-sender/submit/actions";
import {
  FIXED_CC,
  FIXED_TO,
  defaultBody,
  defaultSubject,
} from "@/features/sms-sender/submit/mail";
import { kstDateTime } from "@/lib/kst-format";
import {
  SUBMIT_STATUS_LABEL,
  verifyProgress,
  folderLabel,
  submitStatusBadge,
} from "./submit-status";

/** SchoolInspector 와 같은 섹션 머리 — 작은 대문자 제목 + 오른쪽 건수. */
function Section({
  title,
  count,
  children,
}: {
  title: string;
  count?: string;
  children: ReactNode;
}) {
  return (
    <section>
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h4 className="text-xs uppercase tracking-[0.06em] text-muted">
          {title}
        </h4>
        {count !== undefined && (
          <span className="text-xs tabular-nums text-ink">{count}</span>
        )}
      </div>
      {children}
    </section>
  );
}

function PagesTable({ result }: { result: VerifyResult }) {
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-line text-left text-xs text-muted">
          <th className="py-1 pr-2">쪽</th>
          <th className="py-1 pr-2">서류</th>
          <th className="py-1">발급일</th>
        </tr>
      </thead>
      <tbody>
        {result.pages.map((p) => (
          <tr key={p.page} className="border-b border-line-soft">
            <td className="py-1 pr-2 tabular-nums">{p.page}</td>
            <td className="py-1 pr-2">{p.kind}</td>
            <td className="py-1 tabular-nums">{p.issueDate ?? "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Lines({ items, tone }: { items: string[]; tone: string }) {
  return (
    <ul className={`space-y-1 text-sm ${tone}`}>
      {items.map((t) => (
        <li key={t}>{t}</li>
      ))}
    </ul>
  );
}

type StepState = "done" | "current" | "todo";

const VERIFY_STEPS = ["요청 접수", "회사 PC 판독", "판정·결과"] as const;
/** 대기·판독 중에는 늘 같은 자리다 — 요청은 접수됐고, 회사 PC 판독을 기다리거나 하는 중. */
const STEP_STATES: StepState[] = ["done", "current", "todo"];

const STEP_MARK: Record<StepState, string> = {
  done: "border-ink bg-ink text-cream",
  current: "border-vermilion bg-vermilion text-cream",
  todo: "border-line-soft bg-paper text-muted",
};

/**
 * 검증 진행 단계 — 판정은 서버가 판독 보고를 받는 즉시(수 초) 끝내므로 따로 진행 칸을 두지
 * 않는다. 회사 PC 판독이 끝나면 곧바로 결과·발송 폼으로 바뀐다(목록이 5초마다 다시 받는다).
 */
function VerifySteps({
  row,
  progress,
}: {
  row: SubmitListRow;
  progress: string;
}) {
  return (
    <ol aria-label="검증 진행" className="space-y-3">
      {VERIFY_STEPS.map((label, i) => {
        const state = STEP_STATES[i];
        return (
          <li key={label} data-state={state} className="flex gap-3">
            <span
              aria-hidden
              className={`flex h-5 w-5 shrink-0 items-center justify-center border text-xs tabular-nums ${STEP_MARK[state]}`}
            >
              {i + 1}
            </span>
            <div className="min-w-0">
              <p
                className={`text-sm ${state === "todo" ? "text-muted" : "text-ink"}`}
              >
                {label}
              </p>
              {state === "current" && (
                <p
                  suppressHydrationWarning
                  className={`mt-0.5 text-xs ${row.stalled ? "text-vermilion" : "text-muted"}`}
                >
                  {progress}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function Verdict({ row, now }: { row: SubmitListRow; now: number }) {
  const { result } = row;
  const progress = verifyProgress(row, now);
  return (
    <Section title="검증 결과" count={kstDateTime(row.verifiedAt)}>
      <p className="mb-3">
        <span className={submitStatusBadge(row.status)}>
          {SUBMIT_STATUS_LABEL[row.status]}
        </span>
      </p>
      {/* 진행 중이면 지난 판독 결과보다 진행이 먼저다 — 다시 검증 중인데 옛 결과가 보이면 안 된다. */}
      {progress ? (
        <VerifySteps row={row} progress={progress} />
      ) : result ? (
        <div className="space-y-3">
          <PagesTable result={result} />
          {result.judgement.failures.length > 0 && (
            <Lines items={result.judgement.failures} tone="text-vermilion" />
          )}
          {result.judgement.warnings.length > 0 && (
            <div>
              <p className="mb-1 text-xs text-muted">경고</p>
              <Lines items={result.judgement.warnings} tone="text-ink" />
            </div>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted">아직 판독 결과가 없습니다</p>
      )}
      {row.error && <p className="mt-3 text-sm text-vermilion">{row.error}</p>}
    </Section>
  );
}

type SendNotice = { moved: boolean; dryRun: boolean };

const FIELD =
  "w-full border border-line-soft bg-field-bg px-2 py-1.5 text-sm text-ink focus:border-ink focus:bg-white focus:outline-none";
const CHIP =
  "inline-flex items-center gap-1 bg-line-soft px-2 py-0.5 text-xs text-ink";
const SEND_BUTTON =
  "border border-ink bg-paper px-4 py-1.5 text-sm text-ink hover:bg-ink hover:text-cream disabled:cursor-not-allowed disabled:opacity-50";

/** 쉼표·공백으로 끝난 조각은 칩이 되고, 마지막 덜 친 조각만 입력칸에 남는다. */
function splitDraft(value: string): { done: string[]; rest: string } {
  const parts = value.split(/[,\s]+/);
  const rest = parts.pop() ?? "";
  return { done: parts.map((p) => p.trim()).filter(Boolean), rest };
}

function addUnique(list: string[], items: string[]): string[] {
  const next = [...list];
  for (const it of items) if (!next.includes(it)) next.push(it);
  return next;
}

/**
 * 발송 폼 — 받는 사람 고정 둘(지울 수 없음) + 직접 입력한 주소, 참조 송영신 고정.
 * 주소 검증은 서버(`mergeRecipients`)가 한다 — 화면은 모으기만 한다.
 */
function SendForm({
  row,
  senderName,
  onSent,
}: {
  row: SubmitListRow;
  senderName: string;
  onSent: (n: SendNotice) => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [extra, setExtra] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [subject, setSubject] = useState(() => defaultSubject(row.school));
  const [body, setBody] = useState(() => defaultBody(row.school, senderName));
  const [acked, setAcked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasWarnings = (row.result?.judgement.warnings.length ?? 0) > 0;

  const onDraft = (value: string) => {
    const { done, rest } = splitDraft(value);
    if (done.length > 0) setExtra((l) => addUnique(l, done));
    setDraft(rest);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const v = draft.trim();
    if (v) setExtra((l) => addUnique(l, [v]));
    setDraft("");
  };
  const onSend = () => {
    setError(null);
    const extraTo = addUnique(extra, draft.trim() ? [draft.trim()] : []);
    startTransition(async () => {
      const res = await sendSubmission({
        itemId: row.itemId,
        extraTo,
        subject,
        body,
        warningsAcknowledged: acked,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      onSent({ moved: res.moved, dryRun: res.dryRun });
      router.refresh();
    });
  };

  return (
    <div className="space-y-3 text-sm">
      <div>
        <p className="mb-1 text-xs text-muted">받는 사람</p>
        <div className="flex flex-wrap gap-1">
          {FIXED_TO.map((r) => (
            <span key={r.email} className={CHIP} title={r.email}>
              {r.name}
            </span>
          ))}
          {extra.map((addr) => (
            <span key={addr} className={CHIP}>
              {addr}
              <button
                type="button"
                aria-label={`${addr} 빼기`}
                onClick={() => setExtra((l) => l.filter((a) => a !== addr))}
                className="px-1 hover:bg-ink hover:text-cream"
              >
                ×
              </button>
            </span>
          ))}
        </div>
        <input
          aria-label="받는 사람 추가"
          value={draft}
          onChange={(e) => onDraft(e.target.value)}
          onKeyDown={onKey}
          placeholder="메일 주소 입력 후 Enter"
          className={`mt-2 ${FIELD}`}
        />
      </div>
      <p className="text-xs text-muted">
        참조 {FIXED_CC.map((r) => r.name).join(", ")}
      </p>
      <label className="block">
        <span className="mb-1 block text-xs text-muted">제목</span>
        <input
          aria-label="제목"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          className={FIELD}
        />
      </label>
      <label className="block">
        <span className="mb-1 block text-xs text-muted">본문</span>
        <textarea
          aria-label="본문"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={9}
          className={FIELD}
        />
      </label>
      <p className="text-xs text-muted">첨부: {row.fileName}</p>
      {hasWarnings && (
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={acked}
            onChange={(e) => setAcked(e.target.checked)}
          />
          경고를 확인했습니다
        </label>
      )}
      <button
        type="button"
        onClick={onSend}
        disabled={pending || (hasWarnings && !acked)}
        className={SEND_BUTTON}
      >
        발송
      </button>
      {error && <p className="text-vermilion">{error}</p>}
    </div>
  );
}

function noticeText(n: SendNotice): string {
  if (n.dryRun)
    return "MAIL_DRY_RUN — 실제로 보내지 않았습니다(기록만 남겼습니다)";
  return n.moved
    ? "발송했습니다. 제출완료 폴더로 옮겼습니다."
    : "발송했습니다. 다만 제출완료 폴더로 옮기지 못했습니다 — 아래 오류를 확인해 직접 옮겨 주세요.";
}

function Body({
  row,
  now,
  senderName,
}: {
  row: SubmitListRow;
  now: number;
  senderName: string;
}) {
  // 발송 성공 뒤 새로고침으로 상태가 sent 가 되면 폼이 사라진다 — 알림은 그 밖에 둔다.
  const [notice, setNotice] = useState<SendNotice | null>(null);
  return (
    <>
      {/* 인스펙터 머리(InspectorChrome 모양). header 가 아니라 div — 목록 제목 간격 가드(list-heading-gap)는 목록 패널 머리를 본다. */}
      <div className="mb-6 border-b-2 border-ink pb-4">
        <div className="space-y-1">
          <p className="text-2xs uppercase tracking-[0.18em] text-vermilion">
            인스펙터 · 제출서류
          </p>
          <h3 className="text-xl font-bold tracking-[-0.01em] text-ink">
            {row.school}
          </h3>
          <p className="text-xs text-muted">{folderLabel(row.folder)}</p>
          {row.webUrl && (
            <a
              href={row.webUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-block text-sm text-ink underline"
            >
              통합 PDF 열기
            </a>
          )}
        </div>
      </div>

      <div className="space-y-5">
        <Verdict row={row} now={now} />
        {notice && <p className="text-sm text-ink">{noticeText(notice)}</p>}
        {row.status === "passed" && (
          <>
            <Divider />
            <Section title="발송">
              <SendForm row={row} senderName={senderName} onSent={setNotice} />
            </Section>
          </>
        )}
        {row.status === "sent" && (
          <>
            <Divider />
            <Section title="발송">
              <p className="text-sm">
                보낸 시각 ·{" "}
                <span className="tabular-nums">{kstDateTime(row.sentAt)}</span>
              </p>
            </Section>
          </>
        )}
      </div>
    </>
  );
}

/** 학교 제출서류 한 파일 — 판독 결과(쪽 순서표·실패·경고)와, 통과했으면 발송 폼. */
export function SubmitInspector({
  row,
  now,
  senderName,
  onClose,
}: {
  row: SubmitListRow | null;
  /** 목록을 만든 시각 — '몇 분째' 의 기준 */
  now: number;
  senderName: string;
  onClose: () => void;
}) {
  return (
    <InspectorPanel open={row !== null} onClose={onClose}>
      {row && (
        <Body key={row.itemId} row={row} now={now} senderName={senderName} />
      )}
    </InspectorPanel>
  );
}
