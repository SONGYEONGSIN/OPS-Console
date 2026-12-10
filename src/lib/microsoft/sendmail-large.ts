import "server-only";
import { getGraphToken } from "./auth";

/**
 * 첨부가 큰 메일 — 초안을 만들고 첨부를 붙인 뒤 보낸다.
 *
 * `sendGraphMail`(sendMail 한 번)은 합산 4MB 한도라 학교 제출서류 통합 PDF 를
 * 못 싣는다. Graph 규격대로 3MB 이하는 초안에 base64 로 넣고, 넘으면 첨부
 * 업로드 세션으로 조각내어 올린다.
 *
 * 던지지 않는다 — 실패는 `{ ok:false, error }`.
 */

const GRAPH = "https://graph.microsoft.com/v1.0";

/** 초안 본문에 바로 넣을 수 있는 첨부 한도(Graph 규격 3MB). */
const INLINE_LIMIT = 3 * 1024 * 1024;
/** 첨부 조각은 320KiB 배수, 4MB 이하여야 한다. */
const CHUNK_SIZE = 10 * 320 * 1024;

type Recipient = { email: string; name?: string };

export type SendLargeMailArgs = {
  senderUserId: string;
  to: Recipient[];
  cc?: Recipient[];
  subject: string;
  html: string;
  attachment: { name: string; contentType: string; bytes: Buffer };
};

type Result = { ok: true; messageId: string } | { ok: false; error: string };

function toGraphRecipients(list: Recipient[]) {
  return list.map((r) => ({
    emailAddress: r.name
      ? { address: r.email, name: r.name }
      : { address: r.email },
  }));
}

async function failOf(
  res: Response,
  label: string,
): Promise<{ ok: false; error: string }> {
  let text = "";
  try {
    text = (await res.text()).slice(0, 500);
  } catch {
    // 본문을 못 읽어도 상태 코드는 남긴다
  }
  return {
    ok: false,
    error: `[sendmail-large] ${label} graph_${res.status}: ${text}`,
  };
}

export async function sendGraphMailWithLargeAttachment(
  args: SendLargeMailArgs,
): Promise<Result> {
  try {
    return await send(args);
  } catch (e) {
    return {
      ok: false,
      error: `[sendmail-large] ${e instanceof Error ? e.message : String(e)}`,
    };
  }
}

async function send(args: SendLargeMailArgs): Promise<Result> {
  const { senderUserId, to, cc, subject, html, attachment } = args;
  const auth = { Authorization: `Bearer ${await getGraphToken()}` };
  const userBase = `${GRAPH}/users/${encodeURIComponent(senderUserId)}`;
  const inline = attachment.bytes.length <= INLINE_LIMIT;

  const message: Record<string, unknown> = {
    subject,
    body: { contentType: "HTML", content: html },
    toRecipients: toGraphRecipients(to),
    ...(cc && cc.length > 0 ? { ccRecipients: toGraphRecipients(cc) } : {}),
    ...(inline
      ? {
          attachments: [
            {
              "@odata.type": "#microsoft.graph.fileAttachment",
              name: attachment.name,
              contentType: attachment.contentType,
              contentBytes: attachment.bytes.toString("base64"),
            },
          ],
        }
      : {}),
  };

  const draftRes = await fetch(`${userBase}/messages`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify(message),
  });
  if (!draftRes.ok) return failOf(draftRes, "draft");
  const messageId = ((await draftRes.json()) as { id: string }).id;
  const messageUrl = `${userBase}/messages/${encodeURIComponent(messageId)}`;

  if (!inline) {
    const uploaded = await uploadAttachment(messageUrl, auth, attachment);
    if (!uploaded.ok) return uploaded;
  }

  const sendRes = await fetch(`${messageUrl}/send`, {
    method: "POST",
    headers: auth,
  });
  if (sendRes.status !== 202 && !sendRes.ok) return failOf(sendRes, "send");
  return { ok: true, messageId };
}

async function uploadAttachment(
  messageUrl: string,
  auth: Record<string, string>,
  attachment: SendLargeMailArgs["attachment"],
): Promise<{ ok: true } | { ok: false; error: string }> {
  const total = attachment.bytes.length;
  const sessionRes = await fetch(
    `${messageUrl}/attachments/createUploadSession`,
    {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({
        attachmentItem: {
          attachmentType: "file",
          name: attachment.name,
          size: total,
        },
      }),
    },
  );
  if (!sessionRes.ok) return failOf(sessionRes, "createUploadSession");
  const { uploadUrl } = (await sessionRes.json()) as { uploadUrl: string };

  for (let start = 0; start < total; start += CHUNK_SIZE) {
    const end = Math.min(start + CHUNK_SIZE, total) - 1;
    const res = await fetch(uploadUrl, {
      method: "PUT",
      // 세션 URL 자체가 인증이다 — Authorization 을 붙이지 않는다.
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Range": `bytes ${start}-${end}/${total}`,
      },
      body: new Uint8Array(attachment.bytes.subarray(start, end + 1)),
    });
    if (!res.ok) return failOf(res, `chunk ${start}-${end}`);
  }
  return { ok: true };
}
