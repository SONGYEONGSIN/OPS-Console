#!/usr/bin/env python3
"""Moa 서비스조회 스크래퍼 → OPS-Console /api/closing/ingest.

설계: .claude/plans/20260607-moa-closing-scrape.md (Phase 2).

흐름:
  실행 주기 게이트(off주 exit 0) → Chrome 기동 → Moa 로그인 → SMS 2FA(우편함 pop, make baseline-diff 폴백)
  → ServiceSearch 학년도 오픈일 범위 검색 → '엑셀저장' 다운로드 → 11컬럼 파싱
  → 작성마감 < 스크래핑시각 필터 → ISO8601(+09:00) 직렬화 → POST 인제스트.

  주기는 RUN_INTERVAL_WEEKS로 결정(1=매주/주간, 2=격주). 현재 운영 기준은 주간(1).

결정된 로직(주기 게이트/학년도/SMS 폴링/인제스트/필터)은 TS 단일 소스
(features/closing/{biweekly-gate,academic-year}.ts)와 동치로 구현했다.

╔══════════════════════════════════════════════════════════════════════╗
║ 확정됨 (공개 로그인 페이지 캡처):                                          ║
║   - MOA_LOGIN_URL = https://moa.jinhakapply.com/User/Login (SSR/ASP.NET) ║
║   - 로그인/2FA 셀렉터: #txtUserID #txtPassWord #txtSANum #btnLogin        ║
║   - #btnLogin 이중용도: 1차=SMS발송(Validate), 2차=인증확인               ║
║   - 폼 POST /User/LoginProcess + __RequestVerificationToken(CSRF)        ║
║                                                                        ║
║ ⚠️ CAPTCHA(#secCaptcha/#txtCaptchaCode, img /User/Captcha):              ║
║   평소 display:none, 로그인 실패(Status<0) 후 노출. 헤드리스가 1회라도      ║
║   실패하면 캡차로 잠김 → 첫 시도 성공 필수. 본 스크립트는 캡차 감지 시 abort. ║
║                                                                        ║
║ 확정됨 (라이브 디스커버리):                                                ║
║   - ServiceSearch = /Foundation/ServiceSearch                           ║
║   - 오픈일 input: #txtOpenFromTime/#txtOpenToTime, 포맷 'YYYY-MM-DD HH:MM' ║
║   - ⚠️ ddlManager(운영자)가 로그인 운영자로 기본 선택 → ''(전체)로 비워야 함  ║
║   - 엑셀저장 = JS GetUnivServiceListToExcel() (#searchForm POST)          ║
║   - 엑셀은 암호화(CDFV2) → MOA_EXCEL_PASSWORD + msoffcrypto 복호           ║
║                                                                        ║
║ ✅ 전체 플로우 라이브 검증됨 (2026-06-07):                                 ║
║   - 자동 2FA: 웹훅 baseline-diff → SMS '[…] 인증번호는 [123456] 입니다'     ║
║     → 대괄호 숫자 추출 → 로그인 성공 (수동 입력 없음).                        ║
║   - 엑셀 복호 = VelvetSweatshop(기본키). 14컬럼 전부 매핑, 430건 파싱 OK.   ║
║                                                                        ║
║ 운영 전 남은 것: GH Secrets 등록 + 워크플로 1회 실행 검증 + 인제스트 실전송.   ║
║ 검증용: CLOSING_DRY_RUN=true → 추출까지만(인제스트 미전송).                  ║
╚══════════════════════════════════════════════════════════════════════╝
"""

import os
import re
import sys
import time
import glob
import tempfile
from datetime import datetime, timedelta, timezone, date

# 로컬 실행(작업 스케줄러) 편의 — 레포 루트의 .env.local 자동 로드. CI는 파일이 없어 무시되고
# 이미 설정된 환경변수(GH Secrets)는 덮어쓰지 않는다(load_dotenv 기본 override=False).
try:
    from dotenv import load_dotenv

    _repo_root = os.path.dirname(
        os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    )
    load_dotenv(os.path.join(_repo_root, ".env.local"))
except Exception:  # noqa: BLE001 — dotenv 미설치/파일 없음은 무시
    pass

import requests
import sms_inbox  # 같은 폴더 — 우편함(Supabase) 인증번호 클라이언트
from selenium import webdriver
from selenium.webdriver.chrome.options import Options
from selenium.webdriver.chrome.service import Service
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.support import expected_conditions as EC
from selenium.common.exceptions import (

    NoAlertPresentException,
    SessionNotCreatedException,
    TimeoutException,
    UnexpectedAlertPresentException,
)

# undetected-chromedriver는 데이터센터(GH Actions)에서 Cloudflare 우회 시도용. residential
# (회사/가정) IP는 plain selenium으로도 통과하므로 기본은 plain. Python 3.12+는 distutils
# 제거로 uc import가 실패 → 그 경우 None으로 두고 자동 plain 폴백.
try:
    import undetected_chromedriver as uc
except Exception:  # noqa: BLE001
    uc = None

KST = timezone(timedelta(hours=9))

# ── URL / 셀렉터 (전부 라이브 디스커버리로 확정) ──────────────────────────
# 로그인/ServiceSearch 모두 SSR(ASP.NET MVC).
MOA_LOGIN_URL = os.getenv("MOA_LOGIN_URL", "https://moa.jinhakapply.com/User/Login")
SERVICE_SEARCH_URL = os.getenv(
    "SERVICE_SEARCH_URL", "https://moa.jinhakapply.com/Foundation/ServiceSearch"
)

SELECTORS = {
    # 로그인/2FA — #btnLogin 이중용도(1차=SMS발송 Validate(), 2차=인증확인).
    "login_id": os.getenv("SEL_LOGIN_ID", "#txtUserID"),
    "login_pw": os.getenv("SEL_LOGIN_PW", "#txtPassWord"),
    "login_submit": os.getenv("SEL_LOGIN_SUBMIT", "#btnLogin"),
    "sms_code_input": os.getenv("SEL_SMS_INPUT", "#txtSANum"),
    "sms_submit": os.getenv("SEL_SMS_SUBMIT", "#btnLogin"),
    # 캡차 — 로그인 실패 후에만 노출(#secCaptcha display:none). 첫 시도 성공 시 불필요.
    "captcha_section": os.getenv("SEL_CAPTCHA_SECTION", "#secCaptcha"),
    # ServiceSearch — 오픈일 범위 input(flatpickr, 포맷 'YYYY-MM-DD HH:MM').
    "open_from": os.getenv("SEL_OPEN_FROM", "txtOpenFromTime"),  # id (JS value 주입)
    "open_to": os.getenv("SEL_OPEN_TO", "txtOpenToTime"),
    # ⚠️ 운영자/개발자/카테고리 드롭다운 — 로그인 운영자로 기본 선택됨(예: 송영신).
    #    전체 마감 서비스를 받으려면 반드시 ''(선택=전체)로 비워야 함.
    "ddl_manager": os.getenv("SEL_DDL_MANAGER", "ddlManager"),
    "ddl_developer": os.getenv("SEL_DDL_DEVELOPER", "ddlDeveloper"),
    "ddl_category": os.getenv("SEL_DDL_CATEGORY", "ddlMOACategoryName"),
}

# 엑셀 다운로드 = JS 함수 호출(searchForm POST → 암호화 xlsx URL). 버튼 클릭 대신 직접 호출.
EXCEL_DOWNLOAD_JS = "GetUnivServiceListToExcel()"

# 엑셀 헤더 → 내부 키. 실 다운로드 확인: 14컬럼 전부 적재.
EXCEL_COLUMN_MAP = {
    "접수구분": "admission_type",
    "서비스ID": "service_id",
    "대학명": "university_name",
    "지역": "region",
    "서비스명": "service_name",
    "대학구분": "university_type",
    "카테고리": "category",
    "운영자": "operator_name",
    "개발자": "developer_name",
    "작성시작": "write_start_at",
    "작성마감": "write_end_at",
    "결제시작": "pay_start_at",
    "결제마감": "pay_end_at",
    "단독여부": "solo",
}

# Moa SMS 포맷 확인: "[Web발신][내부관리자] 본인확인 인증번호는 [123456] 입니다."
# → 코드가 대괄호 안. \[(\d+)\]가 정확히 매치(다른 [한글] 브라켓은 숫자 아니라 불매치).
# --- 콘솔 출력 인코딩 ---
#
# Windows 에서 `python` 을 그냥 부르면 stdout 이 cp949 라, 로그의 한글이 깨지거나
# `—` 같은 글자에서 **UnicodeEncodeError 로 죽는다.** 2026-09-03 SMS 웹훅 이중화가
# "다음 주소로 넘어갑니다" 를 찍다 그렇게 멈춰, 백업으로 넘어가기 직전에 끝났다.
#
# `errors="replace"` 를 함께 둔다 — 못 쓰는 글자가 있어도 로그 한 줄 때문에
# 스크립트가 죽는 일은 없어야 한다.
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError):
        pass  # 파이프가 아닌 환경에서는 재설정이 없을 수 있다.

SMS_CODE_PATTERN = re.compile(os.getenv("MOA_SMS_CODE_REGEX", r"\[(\d+)\]"))


# ── 결정된 로직 (TS 단일 소스와 동치) ──────────────────────────────────


# 실행 주기(주). 1=매주(주간), 2=격주. biweekly-gate.ts RUN_INTERVAL_WEEKS와 동치.
RUN_INTERVAL_WEEKS = 1


def should_run_this_week(now: datetime, anchor_monday: str) -> bool:
    """biweekly-gate.ts shouldRunThisWeek 동치. anchor 경과 주 / RUN_INTERVAL_WEEKS."""

    def monday_of(d: date) -> date:
        return d - timedelta(days=d.weekday())  # Mon=0

    now_kst = now.astimezone(KST).date()
    this_monday = monday_of(now_kst)
    anchor = monday_of(date.fromisoformat(anchor_monday))
    diff_weeks = round((this_monday - anchor).days / 7)
    return diff_weeks % RUN_INTERVAL_WEEKS == 0


def academic_year_range(now: datetime):
    """academic-year.ts academicYearRangeKST 동치. {start,end} (date,time)."""
    now_kst = now.astimezone(KST)
    start_year = now_kst.year if now_kst.month >= 3 else now_kst.year - 1
    end_year = start_year + 1
    is_leap = (end_year % 4 == 0 and end_year % 100 != 0) or end_year % 400 == 0
    end_day = 29 if is_leap else 28
    return {
        "start": {"date": f"{start_year}-03-01", "time": "00:01"},
        "end": {"date": f"{end_year}-02-{end_day:02d}", "time": "23:59"},
    }


def _fetch_sms_body(url: str) -> str | None:
    """make 웹훅 GET → SMS 본문. None은 '못 읽음'(본문에 코드가 없는 것과 구분)."""
    try:
        res = requests.get(url, timeout=10)
        res.raise_for_status()
    except requests.RequestException as e:
        print(f"[WARN] SMS GET 실패: {e}")
        return None
    return res.text or ""


def _extract_code(body: str) -> str | None:
    m = SMS_CODE_PATTERN.search(body)
    return m.group(1) if m else None


def fetch_sms_code(url: str) -> str | None:
    """make 웹훅 GET → 응답=SMS 본문. 정규식으로 인증번호 추출(없으면 None)."""
    body = _fetch_sms_body(url)
    return _extract_code(body) if body is not None else None


def fetch_baseline_code(url: str, attempts: int = 3, interval_sec: int = 3) -> str | None:
    """제출 '전' baseline — 웹훅을 못 읽으면 재시도 후 중단한다.

    baseline이 None이면 poll_fresh_sms_code의 '직전과 달라졌는가' 판정이 무력화돼
    웹훅에 남아 있던 직전 SMS(이미 만료된 코드)를 새 코드로 오인한다(2026-08-06).
    웹훅을 못 읽은 것과 본문에 코드가 없는 것(첫 실행 등)은 구분한다 — 후자는 정상.
    SMS 미발송 단계라 재시도/중단이 2FA 흐름을 깨지 않는다.
    """
    for i in range(attempts):
        body = _fetch_sms_body(url)
        if body is not None:
            return _extract_code(body)
        if i < attempts - 1:
            time.sleep(interval_sec)
    raise RuntimeError(
        f"SMS 웹훅 응답 없음 {attempts}회 — 중단(직전 코드 오인 방지). "
        "MAKE_SMS_CODE_URL 확인 필요."
    )


def sms_urls(env: dict | None = None) -> list[str]:
    """웹훅 주소를 순서대로 모은다 — 주 + 백업.

    make 계정을 둘 두고 **같은 문자함**을 두 경로로 읽는다(무료 한도 대비).
    키 이름을 갈라야 한다 — 같은 이름을 두 줄 쓰면 뒤엣것이 앞엣것을 덮어써서
    백업이 백업이 아니라 유일한 값이 된다.
    """
    src = os.environ if env is None else env
    raw = [src.get("MAKE_SMS_CODE_URL", ""), src.get("MAKE_SMS_CODE_URL_2", "")]
    return [u.strip() for u in raw if u and u.strip()]


def pick_baseline(
    urls: list[str], attempts: int = 3, interval_sec: int = 3
) -> tuple[str, str | None]:
    """살아 있는 웹훅을 고르고 그 baseline 을 함께 돌려준다.

    **고른 URL 을 반드시 돌려주는 이유**: 호출부가 A 로 baseline 을 읽고 B 로
    폴링하면, 두 make 시나리오의 동기화 시점이 달라 B 에 남아 있던 지난 SMS 가
    baseline 과 달라 보인다 → 만료된 코드를 새 코드로 오인한다(2026-08-06 사고와
    같은 형태). 고른 뒤에는 흐름 내내 그 URL 만 쓴다.

    **코드를 주는 쪽을 고른다.** 응답만 하고 코드가 없는 곳에 눌러앉으면 폴링이
    3분을 다 쓰고 `baseline 미변경` 으로 죽는다 — 실패 문구가 '코드를 못 받았다'가
    아니라 '안 바뀌었다'라 원인이 가려진다. 백업 시나리오가 망가져 `Accepted` 만
    돌려주던 2026-09-07~08 이 그랬다.

    **코드가 없는 것이 곧 고장은 아니다** — 첫 실행이라 문자가 없을 수 있다.
    그래서 아무도 코드를 안 주면 응답한 첫 곳을 쓴다(baseline=None).

    코드를 주는 첫 URL 에서 끝내므로 **평소에는 GET 이 안 늘어난다** — 뒤는
    앞이 코드를 못 줄 때만 본다.
    """
    first_alive: tuple[str, str | None] | None = None
    for url in urls:
        for i in range(attempts):
            body = _fetch_sms_body(url)
            if body is not None:
                code = _extract_code(body)
                if code is not None:
                    return url, code
                if first_alive is None:
                    first_alive = (url, None)
                print(f"[WARN] {url[-12:]} — 응답은 오는데 코드가 없습니다")
                break
            if i < attempts - 1:
                time.sleep(interval_sec)
        else:
            print(f"[WARN] SMS 웹훅 응답 없음 — 다음 주소로 넘어갑니다")
    if first_alive is not None:
        return first_alive
    raise RuntimeError(
        f"SMS 웹훅 {len(urls)}곳 모두 응답 없음 — 중단(직전 코드 오인 방지). "
        "MAKE_SMS_CODE_URL / MAKE_SMS_CODE_URL_2 확인 필요."
    )


def poll_intervals(
    timeout_sec: int, fast_window_sec: int = 30, fast_sec: int = 5, slow_sec: int = 20
) -> list[int]:
    """폴링 간격 — **초반만 촘촘히** 본다.

    3초 고정이면 180초에 60번 GET 한다. baseline 3회를 더해 실행당 63회,
    하루 한 번만 돌아도 월 1,890 operations 다 — make 무료 한도(1,000)의 두 배라
    2026-09-03 주 계정이 `Queue is full` 로 막혔다.

    SMS 는 대개 5~15초에 온다. 그 구간만 5초로 보고 뒤는 20초로 늦춘다.
    최악이어도 총 16회라 한 달 치가 한도 안에 든다. 빨리 오면 두세 번에 끝난다.
    """
    out: list[int] = []
    elapsed = 0
    while elapsed < timeout_sec:
        step = fast_sec if elapsed < fast_window_sec else slow_sec
        step = min(step, timeout_sec - elapsed)
        if step <= 0:
            break
        out.append(step)
        elapsed += step
    return out or [min(fast_sec, timeout_sec)]


def poll_fresh_sms_code(url: str, baseline: str | None, timeout_sec: int, interval_sec: int) -> str:
    """baseline-diff 폴링 — baseline과 달라진 새 코드를 반환. 타임아웃 시 raise."""
    # `interval_sec` 는 초반 간격으로만 쓴다 — 뒤는 늦춰 make 크레딧을 아낀다.
    for step in poll_intervals(timeout_sec, fast_sec=interval_sec):
        code = fetch_sms_code(url)
        if code and code != baseline:
            print(f"[OK] 새 SMS 코드 수신 (…{sms_inbox.mask_code(code)})")
            return code
        time.sleep(step)
    raise RuntimeError(f"SMS 코드 폴링 타임아웃 ({timeout_sec}s) — baseline 미변경")


def prepare_sms_source(env: dict) -> sms_inbox.SmsSource:
    """로그인 제출 '전'에 인증번호 소스를 **하나** 고른다 — 우편함(Supabase) 우선, make 폴백.

    순서가 '제출 전'인 이유: 우편함은 비우면서 점유하고, make 는 baseline 을 읽어야
    새 문자를 가려낼 수 있다. 둘 다 문자가 오기 전에 끝나야 한다.

    우편함이 살아 있으면 make 웹훅은 **한 번도 부르지 않는다** — 크레딧 0. 우편함 장애
    (`InboxUnavailable`)만 make 로 넘어가고, 점유 충돌(`LeaseHeldError`)은 그대로
    올린다 — 폴백하면 SMS 두 통이 한 폰에 겹쳐 서로의 코드를 가져간다(§3.2).
    창구 키(base_url/secret/sms_consumer)가 없는 호출자는 바로 make 다(discover.py 호환).
    """
    base_url, secret, consumer = env.get("base_url"), env.get("secret"), env.get("sms_consumer")
    if base_url and secret and consumer:
        # 폴링 상한은 poll_inbox_code 가 리스 TTL 안으로 잘라낸다(POLL_CAP_SEC) — env 값 하나로
        # 스크래퍼가 통째로 서지 않게.
        try:
            cleared = sms_inbox.reset_inbox(base_url, secret, consumer)
        except sms_inbox.InboxUnavailable as e:
            print(f"[WARN] 우편함 준비 실패 — make 웹훅으로 넘어갑니다: {e}")
        else:
            print(f"[INFO] SMS 소스: 우편함 (Supabase) — 비움 {cleared}건")
            return sms_inbox.SmsSource("inbox")
    url, baseline = pick_baseline(env["sms_urls"])
    print(f"[INFO] SMS 소스: make 웹훅 (…{url[-12:]})")
    return sms_inbox.SmsSource("make", url, baseline)


def await_sms_code(source: sms_inbox.SmsSource, env: dict) -> str:
    """제출 '후' — 고른 소스에서만 기다린다. 섞으면 지난 문자를 새 코드로 오인한다."""
    if source.kind == "inbox":
        return sms_inbox.poll_inbox_code(
            env["base_url"], env["secret"], env["sms_consumer"], env["sms_timeout"]
        )
    return poll_fresh_sms_code(source.url, source.baseline, env["sms_timeout"], env["sms_interval"])


def sms_source_label(source: sms_inbox.SmsSource) -> str:
    """실행 기록용 — 폴백이 조용히 일어나면 크레딧이 계속 타는데 아무도 모른다."""
    return "우편함" if source.kind == "inbox" else "make"


def post_ingest(base_url: str, secret: str, scraped_at: str, rows: list[dict]) -> None:
    """POST /api/closing/ingest (Bearer CRON_SECRET). 빈 배열은 호출하지 않는다."""
    url = f"{base_url.rstrip('/')}/api/closing/ingest"
    res = requests.post(
        url,
        headers={"Authorization": f"Bearer {secret}", "Content-Type": "application/json"},
        json={"scraped_at": scraped_at, "rows": rows},
        timeout=30,
    )
    res.raise_for_status()
    print(f"[OK] 인제스트 완료: {res.json()}")


def post_run_log(
    base_url: str, secret: str, status: str, service_count: int, message: str
) -> None:
    """POST /api/closing/run-log — 실행 결과 보고(best-effort).

    OPS 인스펙터에 실행 흔적(success/skipped/failed)을 남기기 위함. 보고 실패가
    스크랩 성패에 영향 주지 않도록 예외를 삼킨다. base_url/secret 없으면 skip.
    """
    if not base_url or not secret:
        return
    try:
        url = f"{base_url.rstrip('/')}/api/closing/run-log"
        requests.post(
            url,
            headers={
                "Authorization": f"Bearer {secret}",
                "Content-Type": "application/json",
            },
            json={
                "status": status,
                "service_count": service_count,
                "message": message[:1000],
            },
            timeout=15,
        )
        print(f"[OK] 실행기록 보고: {status} ({service_count})")
    except Exception as exc:  # noqa: BLE001 — best-effort 보고
        print(f"[WARN] 실행기록 보고 실패(무시): {exc}")


def _decrypt_if_needed(path: str):
    """Moa 엑셀은 서버 생성 시 표준 기본 키로 암호화(CDFV2/OLE). 복호 → BytesIO. 평문이면 path.

    기본 키 'VelvetSweatshop' = Excel이 "암호 없이 암호화"에 쓰는 공개 상수(비밀 아님).
    Moa 다운로드가 이 키를 사용함이 확인됨. 운영자별 비밀번호 아님.
    (다른 키로 바뀌면 MOA_EXCEL_PASSWORD env로 override.)
    """
    with open(path, "rb") as f:
        magic = f.read(4)
    if magic != b"\xd0\xcf\x11\xe0":  # OLE 매직 아님 → 평문 xlsx(zip)
        return path
    pw = os.getenv("MOA_EXCEL_PASSWORD") or "VelvetSweatshop"
    import io
    import msoffcrypto

    buf = io.BytesIO()
    with open(path, "rb") as f:
        office = msoffcrypto.OfficeFile(f)
        office.load_key(password=pw)
        office.decrypt(buf)
    buf.seek(0)
    return buf


def parse_excel(path: str) -> list[dict]:
    """엑셀(암호화 복호 후) → 14컬럼 매핑 → 인제스트 row.

    검색 결과 '전체'를 적재한다(마감 전/후 구분 없음). write_end_at은 DB 필수(not-null)라
    작성마감일자가 아예 없는 행만 스킵한다.
    """
    from openpyxl import load_workbook

    wb = load_workbook(_decrypt_if_needed(path), read_only=True, data_only=True)
    ws = wb.active
    rows_iter = ws.iter_rows(values_only=True)
    header = [str(c).strip() if c is not None else "" for c in next(rows_iter)]
    idx = {EXCEL_COLUMN_MAP[h]: i for i, h in enumerate(header) if h in EXCEL_COLUMN_MAP}

    missing = [k for k in EXCEL_COLUMN_MAP.values() if k not in idx]
    if missing:
        raise RuntimeError(f"엑셀 헤더 불일치 — 누락 컬럼: {missing} / 실제 헤더: {header}")

    out: list[dict] = []
    for raw in rows_iter:
        if raw is None or all(c is None for c in raw):
            continue
        get = lambda key: raw[idx[key]] if idx.get(key) is not None else None
        write_end = to_kst_iso(get("write_end_at"))
        if write_end is None:
            continue  # write_end_at은 DB 필수(not-null) — 마감일자 없는 행은 적재 불가
        out.append(
            {
                "service_id": int(get("service_id")),
                "university_name": str(get("university_name") or "").strip(),
                "region": _opt(get("region")),
                "service_name": str(get("service_name") or "").strip(),
                "university_type": _opt(get("university_type")),
                "category": _opt(get("category")),
                "admission_type": _opt(get("admission_type")),
                "operator_name": _opt(get("operator_name")),
                "developer_name": _opt(get("developer_name")),
                "write_start_at": to_kst_iso(get("write_start_at")),
                "write_end_at": write_end,
                "pay_start_at": to_kst_iso(get("pay_start_at")),
                "pay_end_at": to_kst_iso(get("pay_end_at")),
                "solo": _to_bool(get("solo")),
            }
        )
    return out


def _opt(v) -> str | None:
    s = str(v).strip() if v is not None else ""
    return s or None


def _to_bool(v) -> bool:
    return str(v).strip() in ("Y", "y", "true", "True", "1", "단독", "O")


def to_kst_iso(v) -> str | None:
    """Moa 표시값(datetime 또는 'YYYY-MM-DD HH:MM')을 KST(+09:00) ISO8601로."""
    if v is None or str(v).strip() == "":
        return None
    if isinstance(v, datetime):
        dt = v if v.tzinfo else v.replace(tzinfo=KST)
        return dt.astimezone(KST).isoformat()
    s = str(v).strip().replace("/", "-")
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%d"):
        try:
            return datetime.strptime(s, fmt).replace(tzinfo=KST).isoformat()
        except ValueError:
            continue
    raise ValueError(f"날짜 파싱 실패: {v!r}")


# ── 브라우저 / Moa DOM (LIVE DISCOVERY) ────────────────────────────────


def _find_chrome_binary() -> str | None:
    """CHROME_BIN env 우선, 없으면 Windows 표준 설치 경로 자동 탐지."""
    env_bin = os.getenv("CHROME_BIN")
    if env_bin and os.path.exists(env_bin):
        return env_bin
    for cand in (
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    ):
        if os.path.exists(cand):
            return cand
    return env_bin or None


# 크롬 시작 재시도 — 회사 PC 부하 중 `Chrome instance exited` 한 번에 실행 전체가 끝났다(2026-10-21).
# setup_driver 는 Moa 로그인·SMS 단계 전에 불리므로 이 단계만 다시 해도 SMS 점유와 무관하다.
# chromedriver 로그는 일부러 안 남긴다 — 명령 로그에 send_keys 로 보낸 비밀번호·SMS 코드가 평문으로 남는다.
DRIVER_START_ATTEMPTS = 2
DRIVER_RETRY_WAIT_SEC = 15


def _stop_service(service) -> None:
    """실패한 시도의 chromedriver 프로세스 정리 — stop() 오류가 원래 예외를 가리지 않게 삼킨다."""
    try:
        service.stop()
    except Exception:  # noqa: BLE001
        pass


def _start_plain_chrome(opts):
    """plain selenium 크롬 생성 — SessionNotCreatedException 만 한 번 더 시도한다."""
    for attempt in range(1, DRIVER_START_ATTEMPTS + 1):
        service = Service()
        try:
            return webdriver.Chrome(options=opts, service=service)
        except Exception as e:
            _stop_service(service)
            if not isinstance(e, SessionNotCreatedException):
                raise
            if attempt >= DRIVER_START_ATTEMPTS:
                raise
            print(
                f"[WARN] 크롬 시작 실패({attempt}/{DRIVER_START_ATTEMPTS}) — "
                f"{DRIVER_RETRY_WAIT_SEC}초 뒤 다시 시도합니다: {e}"
            )
            time.sleep(DRIVER_RETRY_WAIT_SEC)


def setup_driver(download_dir: str, headless: bool):
    """Chrome 드라이버 — 기본은 plain selenium. CLOSING_USE_UC=true면 undetected-chromedriver.

    residential(회사/가정) IP는 plain selenium으로도 Cloudflare를 통과한다(검증됨). uc는
    데이터센터(GH Actions) 봇 탐지 회피용으로만 의미가 있었고 Python 3.12+는 import 불가 →
    미가용/미지정 시 자동 plain. 드라이버는 Selenium Manager(selenium 4.x)가 자동 관리.
    """
    chrome_bin = _find_chrome_binary()
    use_uc = os.getenv("CLOSING_USE_UC", "").lower() == "true" and uc is not None
    prefs = {
        "download.default_directory": download_dir,
        "download.prompt_for_download": False,
    }

    if use_uc:
        opts = uc.ChromeOptions()
        opts.add_argument("--no-sandbox")
        opts.add_argument("--disable-dev-shm-usage")
        opts.add_argument("--window-size=1400,1000")
        opts.add_experimental_option("prefs", prefs)
        cv = os.getenv("CHROME_VERSION", "")
        major = cv.split(".")[0] if cv else ""
        version_main = int(major) if major.isdigit() else None
        driver = uc.Chrome(
            options=opts,
            headless=headless,
            use_subprocess=True,
            browser_executable_path=chrome_bin,
            version_main=version_main,
        )
    else:
        opts = Options()
        if headless:
            opts.add_argument("--headless=new")
        opts.add_argument("--no-sandbox")
        opts.add_argument("--disable-dev-shm-usage")
        opts.add_argument("--disable-gpu")
        opts.add_argument("--window-size=1400,1000")
        opts.add_experimental_option("prefs", prefs)
        if chrome_bin:
            opts.binary_location = chrome_bin
        driver = _start_plain_chrome(opts)

    # 다운로드 경로 CDP 재지정(일부 환경에서 prefs 무시).
    try:
        driver.execute_cdp_cmd(
            "Page.setDownloadBehavior",
            {"behavior": "allow", "downloadPath": download_dir},
        )
    except Exception:  # noqa: BLE001
        pass
    return driver


def _dump_page(driver, label: str) -> None:
    """실패 진단용 — 현재 URL/타이틀 + 페이지 소스 힌트를 로그에 남기고,
    스크린샷·전체 HTML을 파일로 저장(워크플로가 artifact로 업로드).

    로그인 폼 미등장이 (1)셀렉터 변경인지 (2)차단/점검/캡차 페이지인지 즉시 판별한다.
    """
    try:
        out = os.getenv("CLOSING_DUMP_DIR", ".")
        print(f"[DUMP:{label}] url={driver.current_url} title={driver.title!r}")
        src = driver.page_source or ""
        print(f"[DUMP:{label}] page_source 길이={len(src)}")
        hints = [
            "txtUserID",
            "txtUserPwd",
            "secCaptcha",
            "점검",
            "차단",
            "Access Denied",
            "blocked",
            "Just a moment",
            "Cloudflare",
        ]
        found = [kw for kw in hints if kw.lower() in src.lower()]
        print(f"[DUMP:{label}] 힌트 포함: {found if found else '없음'}")
        try:
            driver.save_screenshot(os.path.join(out, f"fail-{label}.png"))
        except Exception as exc:  # noqa: BLE001
            print(f"[DUMP:{label}] 스크린샷 실패: {exc}")
        with open(os.path.join(out, f"fail-{label}.html"), "w", encoding="utf-8") as f:
            f.write(src[:300000])
        print(f"[DUMP:{label}] 저장: fail-{label}.png / fail-{label}.html")
    except Exception as exc:  # noqa: BLE001 — 덤프 실패는 무시
        print(f"[DUMP:{label}] 덤프 실패(무시): {exc}")


def _wait_cloudflare_clear(driver, timeout_sec: int = 45, poll_sec: int = 3) -> None:
    """Cloudflare 'Just a moment' JS 챌린지가 자동 통과되길 대기.

    uc(undetected-chromedriver)가 챌린지를 자동 처리하므로, JS 실행 시간을 주면
    타이틀이 'Just a moment...'에서 실제 로그인 페이지로 바뀐다. timeout 내 안 바뀌면
    그대로 진행(이후 login_id 대기가 최종 판정).
    """
    deadline = time.monotonic() + timeout_sec
    while time.monotonic() < deadline:
        title = (driver.title or "").lower()
        if "just a moment" not in title and "moment" not in title:
            return
        print("[INFO] Cloudflare 챌린지 통과 대기 중...")
        time.sleep(poll_sec)


# 로그인 페이지 열기에만 거는 페이지 로드 한도. 클라이언트 읽기 한도(120초)보다 짧아야 느린 로드가
# TimeoutException 으로 끝나 재시도된다 — 기본 300초라 ReadTimeoutError 로 실행이 끝났다(2026-12-24).
# 평소 로드는 1초 안팎(2026-12-24 실측 0.9초)이라 120초 아래 여유를 두고도 60초면 충분하다.
LOGIN_PAGE_LOAD_TIMEOUT_SEC = 60


def _login_timeout_reason(msg: str | None) -> tuple[str, str]:
    """로그인 페이지 열기 실패의 (원인, 해석). 예외 첫 줄이 실행 기록·실패 알림에 그대로 올라간다.

    페이지 로드 한도 초과는 chromedriver 메시지가 있고(첫 줄만 쓴다), WebDriverWait 초과는 비어 있다.
    """
    lines = (msg or "").strip().splitlines()
    if lines:
        return lines[0], "Moa 응답 지연 의심"
    return "로그인 폼 대기 초과", "Cloudflare 차단/페이지 변경 의심 (artifact의 fail-login.html/png 확인)"


def _open_login_page(driver, wait, attempts: int = 3) -> None:
    """로그인 페이지 진입 + (Cloudflare 챌린지 통과 대기) + 로그인 폼 등장 대기.

    자격증명 제출 '전' 단계라 일시적 지연/챌린지에는 안전하게 재시도한다. attempts회
    모두 실패하면 실패 페이지를 덤프하고 명확한 RuntimeError를 올린다.
    (SMS 미발송 단계이므로 재시도가 2FA 흐름을 깨지 않음.)
    """
    original_page_load = driver.timeouts.page_load  # 로그인 뒤 단계는 원래 한도로 돈다
    driver.set_page_load_timeout(LOGIN_PAGE_LOAD_TIMEOUT_SEC)
    try:
        last_msg = None  # 마지막 TimeoutException 메시지 — 실패 원인을 가른다
        for i in range(attempts):
            try:
                driver.get(MOA_LOGIN_URL)
                _wait_cloudflare_clear(driver)
                wait.until(
                    EC.presence_of_element_located(
                        (By.CSS_SELECTOR, SELECTORS["login_id"])
                    )
                )
                return
            except TimeoutException as e:
                last_msg = e.msg
                cause, _ = _login_timeout_reason(last_msg)
                print(f"[WARN] 로그인 페이지 열기 실패 (시도 {i + 1}/{attempts}): {cause} — 재시도")
                time.sleep(3)
        _dump_page(driver, "login")
        cause, hint = _login_timeout_reason(last_msg)
        raise RuntimeError(f"로그인 페이지 열기 {attempts}회 실패(마지막: {cause}) — {hint}")
    finally:
        try:
            driver.set_page_load_timeout(original_page_load)
        except Exception as exc:  # noqa: BLE001 — 되돌리기 실패가 원래 예외를 가리지 않게 삼킨다
            print(f"[WARN] 페이지 로드 한도를 {original_page_load}초로 되돌리지 못했습니다: {exc}")


def login_and_2fa(driver, wait, env) -> sms_inbox.SmsSource:
    """Moa 로그인 + SMS 2FA. #btnLogin 이중용도(1차 SMS발송 → 2차 인증확인).

    인증번호 소스는 제출 '전'에 하나 고른다(우편함 우선, make 폴백 — prepare_sms_source)
    → 제출 후 그 소스에서만 기다린다(await_sms_code). 고른 소스를 돌려주므로
    호출부가 실행 기록에 남길 수 있다.
    캡차(#secCaptcha)가 보이면 자동 해결 불가 → 즉시 abort(첫 시도 성공 필수).
    """
    _open_login_page(driver, wait)
    driver.find_element(By.CSS_SELECTOR, SELECTORS["login_id"]).send_keys(env["username"])
    driver.find_element(By.CSS_SELECTOR, SELECTORS["login_pw"]).send_keys(env["password"])

    source = prepare_sms_source(env)  # 제출 전: 우편함 비우기·점유 or make baseline
    driver.find_element(By.CSS_SELECTOR, SELECTORS["login_submit"]).click()  # 1차 → SMS 발송
    _wait_login_accepted(driver)  # 실패면 폴링 전에 중단 — 180초 오진 방지

    code = await_sms_code(source, env)  # 제출 후: 고른 소스에서만 기다린다
    wait.until(EC.visibility_of_element_located((By.CSS_SELECTOR, SELECTORS["sms_code_input"])))
    driver.find_element(By.CSS_SELECTOR, SELECTORS["sms_code_input"]).send_keys(code)
    driver.find_element(By.CSS_SELECTOR, SELECTORS["sms_submit"]).click()  # 2차 → 인증확인
    time.sleep(2)
    _abort_if_captcha(driver)
    print("[OK] 로그인 + 2FA 완료")
    return source


def _abort_if_captcha(driver) -> None:
    els = driver.find_elements(By.CSS_SELECTOR, SELECTORS["captcha_section"])
    if els and els[0].is_displayed():
        raise RuntimeError(
            "캡차 노출 감지 — 직전 로그인 실패 추정. 자동 해결 불가, abort. "
            "(자격증명/셀렉터 확인 후 재시도)"
        )


# 1차 제출 후 서버 응답을 기다리는 상한. 응답만 보면 되므로 짧게 잡는다.
LOGIN_STEP_TIMEOUT_SEC = int(os.getenv("MOA_LOGIN_STEP_TIMEOUT_SEC", "15"))


def _visible(driver, selector: str) -> bool:
    els = driver.find_elements(By.CSS_SELECTOR, selector)
    return bool(els) and els[0].is_displayed()


def _wait_login_accepted(driver, timeout_sec: int = LOGIN_STEP_TIMEOUT_SEC) -> None:
    """1차 제출 결과 판정 — SMS 단계 진입(성공) / 캡차·무반응(실패).

    자격증명이 틀리면 SMS가 아예 발송되지 않는데, 그대로 폴링에 들어가면 180초를
    기다린 뒤 'SMS 코드 폴링 타임아웃'으로 죽어 원인이 로그에 남지 않는다
    (2026-08-03 재현 — 실제 원인은 Moa 비밀번호 변경이었다).

    캡차 검사만으로는 부족하다. `_abort_if_captcha`는 click 직후 즉시 실행돼
    서버 응답이 돌아오기 전 화면을 보므로 실패를 놓친다. 여기서는 응답을 기다렸다가
    판정한다. 실패하면 재시도하지 않는다 — 반복 실패는 계정 잠금으로 이어진다.
    """

    def state(d):
        if _visible(d, SELECTORS["captcha_section"]):
            return "captcha"
        if _visible(d, SELECTORS["sms_code_input"]):
            return "sms"
        return False

    # 제출 직후 뜬 native alert(예: 자격증명 오류)은 원인이 그대로 적혀 있다.
    alert_text = _accept_alert_if_present(driver)
    if alert_text:
        raise RuntimeError(f"로그인 실패 — 중단(계정 잠금 방지): {alert_text}")

    try:
        result = WebDriverWait(driver, timeout_sec).until(state)
    except UnexpectedAlertPresentException as e:
        # 대기 중 뒤늦게 뜬 alert — selenium이 예외에 텍스트를 담아 준다.
        raise RuntimeError(
            f"로그인 실패 — 중단(계정 잠금 방지): {getattr(e, 'alert_text', None) or e}"
        ) from e
    except TimeoutException:
        raise RuntimeError(
            "로그인 실패 — 중단(계정 잠금 방지): 인증번호 입력 단계로 넘어가지 "
            "않았습니다. MOA_USERNAME/MOA_PASSWORD 확인 필요."
        ) from None

    if result == "captcha":
        raise RuntimeError(
            "로그인 실패 — 중단(계정 잠금 방지): 캡차가 노출됐습니다"
            "(직전 로그인 실패). 자격증명 확인 후 재시도."
        )


def _accept_alert_if_present(driver) -> str | None:
    """떠 있는 native alert를 읽어 수용(accept)한다. 없으면 None.

    처리하지 않으면 다음 webdriver 명령이 UnexpectedAlertPresentException으로 죽어
    원인이 드러나지 않는다(audit.py 동일 처리).
    """
    try:
        alert = driver.switch_to.alert
        text = alert.text
        alert.accept()
        return text
    except NoAlertPresentException:
        return None


def search_and_download(driver, wait, download_dir: str, ay: dict) -> str:
    """ServiceSearch 오픈일 범위 → 엑셀 다운로드(JS 호출) → 파일 경로.

    오픈일 포맷 'YYYY-MM-DD HH:MM'. 운영자/개발자/카테고리 드롭다운은 ''(전체)로 비운다
    — 로그인 운영자로 기본 선택돼 결과가 본인 담당으로 제한되는 것을 방지.
    엑셀 저장은 GetUnivServiceListToExcel()(searchForm POST)을 직접 호출.
    """
    driver.get(SERVICE_SEARCH_URL)
    wait.until(EC.presence_of_element_located((By.ID, SELECTORS["open_from"])))

    _set_value(driver, SELECTORS["open_from"], f'{ay["start"]["date"]} {ay["start"]["time"]}')
    _set_value(driver, SELECTORS["open_to"], f'{ay["end"]["date"]} {ay["end"]["time"]}')
    for ddl in (SELECTORS["ddl_manager"], SELECTORS["ddl_developer"], SELECTORS["ddl_category"]):
        _set_value(driver, ddl, "")  # '선택'(전체)

    before = set(glob.glob(os.path.join(download_dir, "*.xls*")))
    driver.execute_script(EXCEL_DOWNLOAD_JS)
    return _wait_download(download_dir, before, timeout=60)


def _set_value(driver, element_id: str, value: str) -> None:
    """flatpickr/select에 .value 직접 주입 + change 디스패치 (calendar UI 우회)."""
    driver.execute_script(
        "var el=document.getElementById(arguments[0]);"
        "if(el){el.value=arguments[1];"
        "el.dispatchEvent(new Event('change',{bubbles:true}));}",
        element_id,
        value,
    )


def _wait_download(download_dir: str, before: set, timeout: int) -> str:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        now = set(glob.glob(os.path.join(download_dir, "*.xls*")))
        new = [f for f in (now - before) if not f.endswith(".crdownload")]
        if new:
            print(f"[OK] 엑셀 다운로드: {os.path.basename(new[0])}")
            return new[0]
        time.sleep(1)
    raise RuntimeError("엑셀 다운로드 타임아웃")


# ── main ───────────────────────────────────────────────────────────────


def main() -> int:
    dry_run = os.getenv("CLOSING_DRY_RUN", "").lower() == "true"
    base_url = os.getenv("OPS_CONSOLE_BASE_URL", "")
    secret = os.getenv("CRON_SECRET", "")

    anchor = os.getenv("CLOSING_BIWEEKLY_ANCHOR", "2026-06-08")
    now = datetime.now(timezone.utc)
    if not should_run_this_week(now, anchor):
        print(f"[SKIP] 주기 비실행 주 (anchor={anchor}). 종료.")
        if not dry_run:
            post_run_log(base_url, secret, "skipped", 0, f"주기 off주 (anchor={anchor})")
        return 0

    env = {
        "username": os.getenv("MOA_USERNAME", ""),
        "password": os.getenv("MOA_PASSWORD", ""),
        "sms_urls": sms_urls(),
        "sms_timeout": int(os.getenv("MOA_SMS_POLL_TIMEOUT_SEC", "90")),
        "sms_interval": int(os.getenv("MOA_SMS_POLL_INTERVAL_SEC", "3")),
        "wait_sec": int(os.getenv("MOA_WAIT_SEC", "40")),
        "base_url": base_url,
        "secret": secret,
        "sms_consumer": "closing",  # 우편함 점유 이름 — 서버 zod enum 과 같아야 한다
    }
    # sms_urls 는 계속 필수다 — 우편함이 죽었을 때 폴백이 있는지 시작 전에 알아야 한다.
    missing = [k for k in ("username", "password", "sms_urls") if not env[k]]
    if not dry_run:
        missing += [k for k in ("base_url", "secret") if not env[k]]
    if missing:
        print(f"[FAIL] 환경변수 누락: {missing}")
        if not dry_run:
            post_run_log(base_url, secret, "failed", 0, f"환경변수 누락: {missing}")
        return 1

    headless = os.getenv("HEADLESS_MODE", "true").lower() == "true"
    download_dir = tempfile.mkdtemp(prefix="moa-closing-")
    scraped_at_dt = datetime.now(KST)
    ay = academic_year_range(scraped_at_dt)
    print(f"[INFO] 학년도 검색 범위: {ay['start']['date']} ~ {ay['end']['date']}")

    try:
        driver = setup_driver(download_dir, headless)
        try:
            source = login_and_2fa(driver, WebDriverWait(driver, env["wait_sec"]), env)
            path = search_and_download(
                driver, WebDriverWait(driver, env["wait_sec"]), download_dir, ay
            )
        finally:
            driver.quit()

        rows = parse_excel(path)
        print(
            f"[INFO] 마감 서비스 {len(rows)}건 추출 (scraped_at={scraped_at_dt.isoformat()})"
        )

        if dry_run:
            print("[DRY-RUN] 인제스트 미전송. 추출만 완료.")
            return 0
        sms_note = f"(SMS: {sms_source_label(source)})"
        if not rows:
            print("[INFO] 마감 0건 — 인제스트 미전송(빈 배열 거부 정책).")
            post_run_log(base_url, secret, "success", 0, f"마감 0건 — 적재 없음 {sms_note}")
            return 0

        post_ingest(env["base_url"], env["secret"], scraped_at_dt.isoformat(), rows)
        post_run_log(base_url, secret, "success", len(rows), f"적재 {len(rows)}건 {sms_note}")
        return 0
    except Exception as exc:  # noqa: BLE001 — 실패도 실행기록에 보고 후 재전파
        if not dry_run:
            first = str(exc).strip().splitlines()
            detail = first[0] if first else ""
            msg = f"{type(exc).__name__}: {detail}".strip().rstrip(":").strip()
            post_run_log(base_url, secret, "failed", 0, msg[:300])
        raise


if __name__ == "__main__":
    sys.exit(main())
