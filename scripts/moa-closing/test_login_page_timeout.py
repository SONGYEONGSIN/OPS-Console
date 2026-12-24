#!/usr/bin/env python3
"""로그인 페이지 열기의 페이지 로드 한도·실패 원인 단위 테스트 (실제 크롬·네트워크 안 씀).

실행: cd scripts/moa-closing && python test_login_page_timeout.py

재현 근거(2026-12-24 09:00): Moa 로그인 페이지가 느리게 열려 `driver.get` 이 urllib3
`ReadTimeoutError (read timeout=120)` 로 끝났다. 페이지 로드 한도가 기본 300초라 클라이언트
읽기 한도(120초)가 먼저 끊겼고, `TimeoutException` 만 받는 재시도를 못 타 첫 시도에서 끝났다.
실패 원인(페이지 로드 초과 / 로그인 폼 대기 초과)은 경고 줄과 최종 예외 첫 줄에 남아야 한다 —
예외 첫 줄이 실행 기록·실패 알림에 그대로 올라간다.
"""
import contextlib
import io
import unittest
from unittest import mock

from selenium.common.exceptions import TimeoutException, WebDriverException
from selenium.webdriver.chromium.remote_connection import ChromiumRemoteConnection
from selenium.webdriver.common.timeouts import Timeouts
from selenium.webdriver.remote.remote_connection import RemoteConnection

import scrape

# chromedriver 기본 페이지 로드 한도(실측 driver.timeouts.page_load == 300.0).
DEFAULT_PAGE_LOAD_SEC = 300.0
# 한도를 넘긴 chromedriver 가 로드를 멈추고 답을 돌려보내기까지 둘 여유.
CLIENT_TIMEOUT_MARGIN_SEC = 15
# RemoteConnection 생성자가 덮어쓰는 클래스 속성 — 테스트 밖으로 새지 않게 되돌린다.
CONNECTION_CLASS_STATE = ("_timeout", "_ca_certs", "_client_config", "extra_headers", "user_agent")
# chromedriver 가 페이지 로드 한도를 넘겼을 때 메시지의 첫 줄.
LOAD_TIMEOUT_LINE = "timeout: Timed out receiving message from renderer: 59.869"


class FakeDriver:
    """페이지 로드 한도와 driver.get 결과만 흉내 내는 최소 드라이버."""

    def __init__(self, get_errors=(), page_load=DEFAULT_PAGE_LOAD_SEC, restore_error=None):
        self.page_load = page_load
        self.original_page_load = page_load
        # driver.get 호출마다 하나씩 꺼낸다 — None 이거나 다 쓰면 성공.
        self._get_errors = list(get_errors)
        self._restore_error = restore_error  # 원래 값으로 되돌리는 순간 낼 예외
        self.page_load_at_get = []  # driver.get 이 불린 순간의 페이지 로드 한도

    @property
    def timeouts(self):
        return Timeouts(page_load=self.page_load)

    def set_page_load_timeout(self, seconds):
        if self._restore_error is not None and seconds == self.original_page_load:
            raise self._restore_error
        self.page_load = seconds

    def get(self, url):
        self.page_load_at_get.append(self.page_load)
        err = self._get_errors.pop(0) if self._get_errors else None
        if err is not None:
            raise err


def _load_timeout():
    """chromedriver 가 페이지 로드 한도를 넘겼을 때 selenium 이 내는 예외 — 메시지가 여러 줄이다."""
    return TimeoutException(f"{LOAD_TIMEOUT_LINE}\n  (Session info: chrome=131.0.6778.86)")


def _form_wait_timeout():
    """WebDriverWait.until 이 기다리다 내는 예외 — 메시지가 빈 문자열이다."""
    return TimeoutException("")


def _selenium_client_read_timeout():
    """설치된 selenium 이 chromedriver 응답을 기다리는 읽기 한도(초). 만들기만 하고 접속은 안 한다."""
    restore = dict.fromkeys(CONNECTION_CLASS_STATE, mock.DEFAULT)
    with mock.patch.multiple(RemoteConnection, create=True, **restore):
        conn = ChromiumRemoteConnection(  # 프록시 환경변수는 안 읽는다 — 읽기 한도와 무관하다
            "http://127.0.0.1:9", vendor_prefix="goog", browser_name="chrome", ignore_proxy=True
        )
        return conn.client_config.timeout


class LoginPageLimitBudgetTest(unittest.TestCase):
    def test_login_limit_leaves_room_under_client_read_timeout(self):
        # 여유를 더해도 읽기 한도 안이어야 느린 로드가 TimeoutException 으로 와 재시도된다.
        read_timeout = _selenium_client_read_timeout()
        if read_timeout is None:
            self.skipTest("설치된 selenium 에 클라이언트 읽기 한도가 없다(무한 대기)")
        self.assertLessEqual(
            scrape.LOGIN_PAGE_LOAD_TIMEOUT_SEC + CLIENT_TIMEOUT_MARGIN_SEC, read_timeout
        )


class OpenLoginPageTimeoutTest(unittest.TestCase):
    def setUp(self):
        # 챌린지 대기·재시도 대기·실패 덤프(파일 쓰기)는 바로 끝나게 바꾼다.
        for target, name in (
            (scrape, "_wait_cloudflare_clear"),
            (scrape, "_dump_page"),
            (scrape.time, "sleep"),
        ):
            patcher = mock.patch.object(target, name)
            patcher.start()
            self.addCleanup(patcher.stop)
        self.wait = mock.Mock(name="wait")  # 따로 정하지 않으면 로그인 폼은 늘 바로 보인다

    def _printed_lines(self, driver):
        """로그인 페이지가 열릴 때까지 돌린 뒤 찍힌 줄들."""
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            scrape._open_login_page(driver, self.wait)
        return out.getvalue().splitlines()

    def _final_error_line(self, driver):
        """모든 시도가 실패했을 때 올라온 예외의 첫 줄 — 실행 기록·실패 알림에 그대로 들어간다."""
        with self.assertRaises(RuntimeError) as ctx:
            scrape._open_login_page(driver, self.wait)
        return str(ctx.exception).splitlines()[0]

    def test_login_page_opens_under_login_limit(self):
        driver = FakeDriver()
        scrape._open_login_page(driver, self.wait)
        self.assertEqual(driver.page_load_at_get, [scrape.LOGIN_PAGE_LOAD_TIMEOUT_SEC])

    def test_retry_attempt_also_opens_under_login_limit(self):
        # 재시도 사이에 되돌리면 두 번째 시도가 다시 300초로 돌아 같은 실패가 난다.
        driver = FakeDriver(get_errors=[_load_timeout()])
        scrape._open_login_page(driver, self.wait)
        self.assertEqual(
            driver.page_load_at_get, [scrape.LOGIN_PAGE_LOAD_TIMEOUT_SEC] * 2
        )

    def test_retries_after_first_load_times_out(self):
        driver = FakeDriver(get_errors=[_load_timeout()])
        scrape._open_login_page(driver, self.wait)  # 예외 없이 끝난다
        self.assertEqual(len(driver.page_load_at_get), 2)

    def test_warning_names_page_load_timeout_first_line(self):
        lines = self._printed_lines(FakeDriver(get_errors=[_load_timeout()]))
        self.assertIn(
            f"[WARN] 로그인 페이지 열기 실패 (시도 1/3): {LOAD_TIMEOUT_LINE} — 재시도", lines
        )

    def test_warning_names_form_wait_timeout(self):
        self.wait.until.side_effect = [_form_wait_timeout(), True]
        lines = self._printed_lines(FakeDriver())
        self.assertIn(
            "[WARN] 로그인 페이지 열기 실패 (시도 1/3): 로그인 폼 대기 초과 — 재시도", lines
        )

    def test_final_error_first_line_names_page_load_timeout(self):
        line = self._final_error_line(FakeDriver(get_errors=[_load_timeout() for _ in range(3)]))
        self.assertIn(LOAD_TIMEOUT_LINE, line)
        self.assertIn("Moa 응답 지연 의심", line)

    def test_final_error_first_line_names_form_wait_timeout(self):
        # 폼 대기 초과는 기존 해석(Cloudflare 차단/페이지 변경 의심, 덤프 확인)을 그대로 둔다.
        self.wait.until.side_effect = [_form_wait_timeout() for _ in range(3)]
        line = self._final_error_line(FakeDriver())
        self.assertIn("로그인 폼 대기 초과", line)
        self.assertIn("Cloudflare 차단/페이지 변경 의심", line)
        self.assertIn("fail-login", line)

    def test_final_error_reports_the_last_cause(self):
        # 앞 두 번은 로그인 폼 대기 초과, 마지막은 페이지 로드 초과 — 마지막 것으로 해석한다.
        self.wait.until.side_effect = [_form_wait_timeout(), _form_wait_timeout()]
        line = self._final_error_line(FakeDriver(get_errors=[None, None, _load_timeout()]))
        self.assertIn("Moa 응답 지연 의심", line)

    def test_failure_dump_runs_under_login_limit(self):
        # 되돌린 뒤 덤프하면 덤프 명령이 로드 대기에 다시 120초씩 매달릴 수 있다.
        limits_at_dump = []
        dump = mock.patch.object(
            scrape,
            "_dump_page",
            side_effect=lambda d, label: limits_at_dump.append(d.timeouts.page_load),
        )
        driver = FakeDriver(get_errors=[_load_timeout() for _ in range(3)])
        with dump, self.assertRaises(RuntimeError):
            scrape._open_login_page(driver, self.wait)
        self.assertEqual(limits_at_dump, [scrape.LOGIN_PAGE_LOAD_TIMEOUT_SEC])

    def test_restores_original_limit_after_success(self):
        driver = FakeDriver()
        scrape._open_login_page(driver, self.wait)
        self.assertEqual(driver.page_load, DEFAULT_PAGE_LOAD_SEC)

    def test_restores_original_limit_after_all_attempts_fail(self):
        driver = FakeDriver(get_errors=[_load_timeout() for _ in range(3)])
        with self.assertRaises(RuntimeError):
            scrape._open_login_page(driver, self.wait)
        self.assertEqual(driver.page_load, DEFAULT_PAGE_LOAD_SEC)

    def test_restores_the_value_the_driver_had(self):
        # 300 을 박아 두지 않고 드라이버에서 읽어 둔 값으로 되돌린다.
        driver = FakeDriver(page_load=250.0)
        scrape._open_login_page(driver, self.wait)
        self.assertEqual(driver.page_load, 250.0)

    def test_restores_original_limit_when_unexpected_error_escapes(self):
        # 재시도 대상이 아닌 오류(예: DNS 실패)로 빠져나가도 되돌린다.
        driver = FakeDriver(
            get_errors=[WebDriverException("unknown error: net::ERR_NAME_NOT_RESOLVED")]
        )
        with self.assertRaises(WebDriverException):
            scrape._open_login_page(driver, self.wait)
        self.assertEqual(driver.page_load, DEFAULT_PAGE_LOAD_SEC)

    def test_restore_failure_does_not_mask_original_error(self):
        driver = FakeDriver(
            get_errors=[_load_timeout() for _ in range(3)],
            restore_error=WebDriverException("invalid session id"),
        )
        with self.assertRaises(RuntimeError) as ctx:
            scrape._open_login_page(driver, self.wait)
        self.assertIn(LOAD_TIMEOUT_LINE, str(ctx.exception))


if __name__ == "__main__":
    unittest.main()
