import "server-only";
import { sendGraphMail } from "@/lib/microsoft/sendmail";

export type ApprovalNoticeKind =
  | "request"
  | "director-request"
  | "rejected"
  | "approved";

export type ApprovalNotice = {
  kind: ApprovalNoticeKind;
  /** 동작한 사람 — 본인 메일함에서 보낸다. */
  senderEmail: string;
  to: { email: string; name: string } | null;
  report: { title: string; university: string | null; authorName: string };
  /** rejected 만 */
  reason?: string;
};

export type ApprovalNoticeResult =
  | { status: "sent" | "dry_run" | "skipped" }
  | { status: "failed"; error: string };

const KIND_LABEL: Record<ApprovalNoticeKind, string> = {
  request: "경위서 승인 요청",
  "director-request": "경위서 부장 승인 요청",
  rejected: "경위서 반려",
  approved: "경위서 승인 완료",
};

const KIND_LEAD: Record<ApprovalNoticeKind, string> = {
  request: "아래 경위서의 승인을 요청드립니다.",
  "director-request": "팀장 승인이 끝난 경위서의 부장 승인을 요청드립니다.",
  rejected: "아래 경위서가 반려되었습니다. 사유를 확인하고 고쳐 다시 요청해 주세요.",
  approved: "아래 경위서의 승인이 끝났습니다. 대학에 발송할 수 있습니다.",
};

/** 메일 링크 주소 — 다른 메일(주간보고 알림·뉴스레터)과 같은 env·기본값. 상대경로는 메일에서 깨진다. */
function appBaseUrl(): string {
  return (
    process.env.NEXT_PUBLIC_APP_URL ??
    process.env.FOLIO_BASE_URL ??
    "http://localhost:3000"
  ).replace(/\/+$/, "");
}

/** Graph 가 응답하지 않을 때 결재 처리(로그·화면 갱신)를 붙잡지 않게 끊는 시간. */
const SEND_TIMEOUT_MS = 15_000;

/** 요청 종류는 승인 대기 목록으로, 결과 종류는 사고보고 목록으로 보낸다. */
function linkFor(kind: ApprovalNoticeKind): string {
  const path =
    kind === "request" || kind === "director-request"
      ? "/dashboard/incidents?report=pending"
      : "/dashboard/incidents";
  return `${appBaseUrl()}${path}`;
}

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escMultiline(s: string): string {
  return esc(s).replace(/\n/g, "<br>");
}

export function buildApprovalNoticeMail(n: ApprovalNotice): {
  subject: string;
  html: string;
} {
  const { title, university, authorName } = n.report;
  const target = university ? `${university} ${title}` : title;
  const subject = `[운영부 상황실] ${KIND_LABEL[n.kind]} — ${target}`;

  const rows = [
    `경위서: ${esc(title)}`,
    ...(university ? [`대학: ${esc(university)}`] : []),
    `작성자: ${esc(authorName)}`,
    ...(n.kind === "rejected" && n.reason
      ? [`반려 사유: ${escMultiline(n.reason)}`]
      : []),
  ];
  const link = linkFor(n.kind);
  const html = `<div style="font-family:sans-serif;line-height:1.7;color:#15120c">${[
    "안녕하세요.",
    "",
    KIND_LEAD[n.kind],
    "",
    ...rows,
    "",
    `<a href="${esc(link)}">사고보고 목록에서 보기</a>`,
    "",
    "[운영부 상황실] 자동 발송 메일입니다.",
  ].join("<br>")}</div>`;

  return { subject, html };
}

export async function sendApprovalNotice(
  n: ApprovalNotice,
): Promise<ApprovalNoticeResult> {
  if (!n.to || n.to.email === n.senderEmail) return { status: "skipped" };
  if (process.env.MAIL_DRY_RUN === "true") return { status: "dry_run" };

  const { subject, html } = buildApprovalNoticeMail(n);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<ApprovalNoticeResult>((resolve) => {
    timer = setTimeout(
      () => resolve({ status: "failed", error: "메일 발송 시간 초과(15초)" }),
      SEND_TIMEOUT_MS,
    );
  });
  try {
    const send = sendGraphMail({
      senderUserId: n.senderEmail,
      toEmail: n.to.email,
      toName: n.to.name,
      subject,
      html,
    }).then(
      (r): ApprovalNoticeResult =>
        r.ok ? { status: "sent" } : { status: "failed", error: r.error },
    );
    return await Promise.race([send, timeout]);
  } catch (e) {
    return {
      status: "failed",
      error: e instanceof Error ? e.message : String(e),
    };
  } finally {
    clearTimeout(timer);
  }
}
