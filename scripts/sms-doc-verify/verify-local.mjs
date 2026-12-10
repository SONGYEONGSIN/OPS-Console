// 학교 제출서류 판독 — 회사 PC 상주 폴러
//
// 통합 PDF 의 쪽마다 무슨 서류인지·발급일·날인을 읽으려면 Claude 가 필요한데
// 구독(OAuth)은 이 PC 에만 있다. 우편물 판독과 같은 구조다 — 화면의 [서류 검증]이
// 큐에 쌓고, 여기서 claim 해 Agent SDK 가 PDF 를 Read 로 읽고, 원문을 서버에 보고한다.
//
// **판단은 서버에 있다.** 프롬프트·판정(필수 서류·순서·발급기한)·재정렬·폴더 이동을
// 모두 서버가 한다. 이 PC 는 읽기만 하고 Graph 자격도 갖지 않는다.
//
// 필요 env (.env.local): OPS_CONSOLE_BASE_URL · CRON_SECRET
// 실행: node scripts/sms-doc-verify/verify-local.mjs

import { fetchWithTimeout } from "../lib/fetch-timeout.mjs";
import { config } from "dotenv";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { query } from "@anthropic-ai/claude-agent-sdk";

config({ path: ".env.local" });

const BASE = (process.env.OPS_CONSOLE_BASE_URL ?? "").replace(/\/$/, "");
const SECRET = process.env.CRON_SECRET;
const POLL_MS = Number(process.env.SMS_DOC_VERIFY_POLL_MS ?? 3000);
const HTTP_TIMEOUT_MS = 20_000;
/** 보고 안에서 서버가 재정렬(받기·묶기·덮어쓰기)까지 한다 — 서버 maxDuration 과 같은 60초. */
const REPORT_TIMEOUT_MS = 60_000;
/** 쪽이 많은 PDF(10MB)도 있다. 10분이면 이상 상황이다. */
const TIMEOUT_MS = 600_000;
const IDLE_LOG_MS = 5 * 60 * 1000;

// PDF 만 읽으면 된다. MCP 격리는 어시스턴트·우편물과 같은 이유 — 이 PC 의
// 메일·Teams·노션에 에이전트가 닿으면 안 된다.
const ALLOWED = ["Read"];
const DISALLOWED = ["Bash", "Write", "Edit", "NotebookEdit", "Task", "WebFetch", "WebSearch", "Glob", "Grep"];

if (!BASE || !SECRET) {
  console.error("[sms-doc] OPS_CONSOLE_BASE_URL / CRON_SECRET 미설정 — 종료");
  process.exit(1);
}

const endpoint = `${BASE}/api/sms-doc-verify`;
const headers = { authorization: `Bearer ${SECRET}` };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = () => new Date().toLocaleTimeString("ko-KR", { hour12: false });
const http = (url, init = {}, ms = HTTP_TIMEOUT_MS) => fetchWithTimeout(url, init, ms);

async function claim() {
  const res = await http(endpoint, { headers });
  if (!res.ok) throw new Error(`claim ${res.status}`);
  return (await res.json()).job ?? null;
}

async function report(body) {
  const res = await http(endpoint, {
    method: "POST",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify(body),
  }, REPORT_TIMEOUT_MS);
  if (!res.ok) throw new Error(`report ${res.status}`);
}

/** PDF 를 임시 폴더에 받아 그 폴더를 cwd 로 열고 Read 시킨다. */
async function read(job) {
  const dir = await mkdtemp(join(tmpdir(), "sms-doc-"));
  try {
    const pdf = await http(job.downloadUrl, {}, 120_000);
    if (!pdf.ok) throw new Error(`PDF 내려받기 실패 ${pdf.status}`);
    const fileName = "submission.pdf";
    await writeFile(join(dir, fileName), Buffer.from(await pdf.arrayBuffer()));

    const ac = new AbortController();
    let timedOut = false;
    const run = query({
      prompt: `${job.prompt}\n\n파일: ${fileName}`,
      options: {
        cwd: dir,
        allowedTools: ALLOWED,
        disallowedTools: DISALLOWED,
        permissionMode: "bypassPermissions",
        strictMcpConfig: true,
        mcpServers: {},
        settingSources: [],
        abortController: ac,
      },
    });
    const timer = setTimeout(() => {
      timedOut = true;
      ac.abort();
    }, TIMEOUT_MS);

    // 텍스트 블록을 모은다 — m.result 는 마지막 블록만 준다(어시스턴트에서 겪은 답 잘림).
    const texts = [];
    let result = "";
    try {
      for await (const m of run) {
        if (m.type === "assistant")
          for (const b of m.message.content ?? [])
            if (b.type === "text" && b.text.trim()) texts.push(b.text.trim());
        if (m.type === "result") result = m.result ?? "";
      }
    } catch (e) {
      if (timedOut) throw new Error("10분을 넘겨 중단했습니다");
      throw e;
    } finally {
      clearTimeout(timer);
    }
    return texts.length > 0 ? texts.join("\n\n") : result;
  } finally {
    // 신분증·인감증명서가 들어 있다. 판독이 끝나면 바로 지운다.
    await rm(dir, { recursive: true, force: true });
  }
}

console.log(`[sms-doc] 폴링 시작 — ${endpoint} (${POLL_MS}ms)`);

let lastIdle = 0;
let failStreak = 0;

for (;;) {
  let job = null;
  try {
    job = await claim();
    if (failStreak > 0) {
      console.log(`[sms-doc] ${stamp()} 서버 복구 (실패 ${failStreak}건 뒤)`);
      failStreak = 0;
    }
  } catch (e) {
    failStreak += 1;
    if (failStreak === 1 || failStreak % 10 === 0)
      console.error(`[sms-doc] ${stamp()} claim 실패 ${failStreak}건째: ${e.message}`);
    await sleep(POLL_MS * 5);
    continue;
  }

  if (!job) {
    const now = Date.now();
    if (now - lastIdle >= IDLE_LOG_MS) {
      console.log(`[sms-doc] ${stamp()} 대기 중`);
      lastIdle = now;
    }
    await sleep(POLL_MS);
    continue;
  }

  console.log(`[sms-doc] claim ${job.id} (${job.fileName})`);
  const t0 = Date.now();
  try {
    const raw = await read(job);
    await report({ id: job.id, eTag: job.eTag, raw });
    console.log(`[sms-doc] 완료 ${job.id} — ${((Date.now() - t0) / 1000).toFixed(1)}초`);
  } catch (e) {
    console.error(`[sms-doc] 실패 ${job.id}: ${e.message}`);
    await report({ id: job.id, error: e.message }).catch((e2) =>
      console.error(`[sms-doc] 실패 보고도 실패: ${e2.message}`),
    );
  }
}
