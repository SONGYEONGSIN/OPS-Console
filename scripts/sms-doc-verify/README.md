# 학교 제출서류 판독 폴러 (회사 PC)

내부관리자 › SMS 발신번호 등록 › **학교 제출서류 발송** 탭의 [서류 검증]을 처리한다.

1. 화면이 `sms_doc_submissions.status='queued'` 로 쌓는다.
2. 이 폴러가 `GET /api/sms-doc-verify` 로 한 건을 가져간다(`verifying`).
3. 내려받은 PDF 를 Agent SDK(`Read` 만 허용, MCP 격리)로 쪽마다 읽는다.
4. 원문을 `POST /api/sms-doc-verify` 로 보고한다. 판정·재정렬·폴더 이동은 서버가 한다.

폴러가 죽어 `verifying` 에 10분 넘게 묶인 건은 다음 claim 이 다시 가져간다.

## 등록

관리자 PowerShell 에서 1회:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\sms-doc-verify\register-verify-task.ps1
```

사전 조건: 이 PC 에서 `claude` 로그인, 레포 `.env.local` 에 `OPS_CONSOLE_BASE_URL`·`CRON_SECRET`, `npm ci`.

로그: 레포 루트 `sms-doc-verify-poller.log`
