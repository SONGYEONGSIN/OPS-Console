import "server-only";
import { sendGraphMail } from "@/lib/microsoft/sendmail";
import type { ReportMail } from "./report-mail/layout";

/**
 * 자동화 보고 발송 — 보내는 사람 해석 + 메일 전달.
 *
 * 실패 알림·일일 보고·배정 제안·경쟁률 관리자 요약·브리핑 초안 알림이 모두 `sendReportMail` 로
 * 본인 메일함에서 본인에게 간다(앱 권한 sendMail). 보내는 계정은 경쟁률 점검·팀 뉴스레터와 같고,
 * env 이름의 `TEAMS_` 는 Teams 노트 채팅으로 보내던 때의 이름 그대로 두었다(운영 env 를 바꾸지 않게).
 * `reportSender` 는 주간업무보고 Teams 그룹채팅 발신(`ops-weekly/notify/deliver.ts`)도 쓴다.
 */

const SENDER_DEFAULT = "ys1114@jinhakapply.com";

export function reportSender(): string {
  return (
    process.env.TEAMS_AUTOMATION_SENDER ||
    process.env.TEAMS_BRIEFING_SENDER ||
    SENDER_DEFAULT
  );
}

export type ReportSendResult = {
  sent: boolean;
  dryRun?: true;
  error?: string;
};

/**
 * 보고 메일 1통 — 보내는 사람 = 받는 사람 = `reportSender()`(앱 권한 sendMail). 보낸편지함에는
 * 남기지 않는다 — 본인에게 오는 알림이 보낸편지함까지 채우지 않게. **예외를 올리지 않는다** — 보고는
 * 관측용이라 발송 실패가 잡 실행 결과를 뒤집으면 안 된다. 실패는 반환값으로만 드러낸다.
 */
export async function sendReportMail(
  mail: ReportMail,
): Promise<ReportSendResult> {
  if (process.env.AUTOMATION_REPORT_DRY_RUN === "true") {
    return { sent: false, dryRun: true };
  }
  const me = reportSender();
  try {
    const result = await sendGraphMail({
      senderUserId: me,
      toEmail: me,
      subject: mail.subject,
      html: mail.html,
      saveToSentItems: false,
    });
    return result.ok ? { sent: true } : { sent: false, error: result.error };
  } catch (e) {
    return { sent: false, error: e instanceof Error ? e.message : String(e) };
  }
}
