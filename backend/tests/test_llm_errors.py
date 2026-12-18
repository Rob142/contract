"""LiteLLM 호출: 모델이 거부하는 선택 인자는 빼고 다시 부르고, 실패 원인은 code로 구분한다."""

from types import SimpleNamespace
from typing import Any

import litellm
import pytest
from fastapi.testclient import TestClient
from litellm import exceptions as E

from app.analysis.llm import (
    FallbackLlmProvider,
    LiteLlmProvider,
    LlmOutputError,
    LlmResult,
    LlmTransientError,
    LlmUnavailableError,
    get_provider,
)
from tests.conftest import register

API = "/api/v1"
SCHEMA = {"type": "object", "properties": {"status": {"type": "string"}}, "required": ["status"]}


def ok_response() -> Any:
    message = SimpleNamespace(content='{"status": "ok"}')
    choice = SimpleNamespace(finish_reason="stop", message=message)
    return SimpleNamespace(
        choices=[choice],
        model="gemini-3.8-flash",
        usage=SimpleNamespace(prompt_tokens=3, completion_tokens=2),
    )


def provider() -> LiteLlmProvider:
    return LiteLlmProvider(model_id="gemini/gemini-3.8-flash", api_key="k", timeout_seconds=5)


def script(monkeypatch: pytest.MonkeyPatch, outcomes: list[Exception | Any]) -> list[dict[str, Any]]:
    """litellm.completion이 outcomes를 차례로 돌려주거나 던지게 하고, 받은 인자를 기록한다."""
    calls: list[dict[str, Any]] = []

    def fake(**kwargs: Any) -> Any:
        calls.append(dict(kwargs))
        outcome = outcomes[len(calls) - 1]
        if isinstance(outcome, Exception):
            raise outcome
        return outcome

    monkeypatch.setattr(litellm, "completion", fake)
    return calls


def unsupported(param: str) -> E.UnsupportedParamsError:
    return E.UnsupportedParamsError(
        message=f"gemini does not support parameters: ['{param}'], for model=gemini-3.8-flash.",
        llm_provider="gemini",
        model="gemini-3.8-flash",
    )


def test_temperature_is_dropped_when_model_rejects_it(monkeypatch: pytest.MonkeyPatch) -> None:
    calls = script(monkeypatch, [unsupported("temperature"), ok_response()])
    res = provider().generate_json("sys", "ping", SCHEMA, max_output_tokens=64)
    assert res.data == {"status": "ok"}
    assert "temperature" in calls[0] and "temperature" not in calls[1]
    assert "response_format" in calls[1]  # 받아 주는 인자는 그대로 둔다


def test_each_rejected_param_is_dropped_once(monkeypatch: pytest.MonkeyPatch) -> None:
    calls = script(monkeypatch, [unsupported("response_format"), unsupported("temperature"), ok_response()])
    provider().generate_json("sys", "ping", SCHEMA, max_output_tokens=64)
    assert len(calls) == 3
    assert "response_format" not in calls[1] and "temperature" in calls[1]
    assert "response_format" not in calls[2] and "temperature" not in calls[2]


def test_unrelated_bad_request_is_not_retried(monkeypatch: pytest.MonkeyPatch) -> None:
    bad = E.BadRequestError(message="messages must not be empty", model="m", llm_provider="gemini")
    calls = script(monkeypatch, [bad])
    with pytest.raises(LlmOutputError) as caught:
        provider().generate_json("sys", "ping", SCHEMA, max_output_tokens=64)
    assert caught.value.code == "llm_request_rejected"
    assert "messages must not be empty" in str(caught.value)
    assert len(calls) == 1


@pytest.mark.parametrize(
    ("error", "expected_type", "code"),
    [
        (
            E.AuthenticationError(message="bad key", llm_provider="gemini", model="m"),
            LlmUnavailableError,
            "llm_auth_failed",
        ),
        (
            E.NotFoundError(message="no such model", model="m", llm_provider="gemini"),
            LlmUnavailableError,
            "llm_model_not_found",
        ),
        (
            E.RateLimitError(message="quota", llm_provider="gemini", model="m"),
            LlmTransientError,
            "llm_rate_limited",
        ),
        (E.Timeout(message="slow", model="m", llm_provider="gemini"), LlmTransientError, "llm_timeout"),
        (
            E.APIConnectionError(message="down", llm_provider="gemini", model="m", request=None),
            LlmTransientError,
            "llm_unavailable",
        ),
    ],
)
def test_failures_get_distinct_codes(
    monkeypatch: pytest.MonkeyPatch, error: Exception, expected_type: type, code: str
) -> None:
    script(monkeypatch, [error])
    with pytest.raises(expected_type) as caught:
        provider().generate_json("sys", "ping", SCHEMA, max_output_tokens=64)
    assert caught.value.code == code  # type: ignore[attr-defined]


def test_test_endpoint_reports_the_specific_code(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    register(client)
    body = {"mode": "commercial", "model": "gemini/gemini-3.8-flash", "api_key": "k"}

    script(monkeypatch, [E.RateLimitError(message="quota", llm_provider="gemini", model="m")])
    res = client.post(f"{API}/llm/test", json=body)
    assert res.status_code == 409 and res.json()["error"]["code"] == "llm_rate_limited"

    script(monkeypatch, [unsupported("top_p")])
    res = client.post(f"{API}/llm/test", json=body)
    assert res.status_code == 409 and res.json()["error"]["code"] == "llm_request_rejected"
    assert "top_p" in res.json()["error"]["message"]

    # temperature만 거부하는 모델은 인자를 빼고 성공한다
    script(monkeypatch, [unsupported("temperature"), ok_response()])
    res = client.post(f"{API}/llm/test", json=body)
    assert res.status_code == 200 and res.json()["ok"] is True


@pytest.mark.parametrize(
    ("mode", "bad_url"),
    [
        ("commercial", "http://169.254.169.254/latest/meta-data/"),
        ("local", "http://169.254.169.254/latest/meta-data/"),
        ("commercial", "file:///etc/passwd"),
        ("local", "http://api:8000/v1"),
        ("commercial", "http://db:5432"),
        ("local", "http://0.0.0.0:11434"),
        ("commercial", "http://127.0.0.1:8000"),
        ("commercial", "http://localhost:11434"),
        ("commercial", "https://user:pass@api.openai.com/v1"),
    ],
)
def test_f05_ssrf_blocks_unsafe_api_base(client: TestClient, mode: str, bad_url: str) -> None:
    register(client)
    res1 = client.post(
        f"{API}/users/me/llm-models",
        json={"mode": mode, "model": "gpt-4o", "api_base": bad_url, "api_key": "k"},
    )
    assert res1.status_code == 422 and res1.json()["error"]["code"] == "invalid_api_base"

    field = "local_llm_api_base" if mode == "local" else "commercial_llm_api_base"
    res2 = client.patch(f"{API}/users/me", json={field: bad_url})
    assert res2.status_code == 422 and res2.json()["error"]["code"] == "invalid_api_base"

    res3 = client.post(
        f"{API}/llm/test",
        json={"mode": mode, "model": "gpt-4o", "api_base": bad_url, "api_key": "k"},
    )
    assert res3.status_code == 422 and res3.json()["error"]["code"] == "invalid_api_base"

    with pytest.raises(LlmUnavailableError) as caught:
        LiteLlmProvider(model_id="openai/gpt-4o", api_key="k", api_base=bad_url, mode=mode)  # type: ignore[arg-type]
    assert caught.value.code == "invalid_api_base"


def test_f05_allows_expected_local_and_commercial_urls(client: TestClient) -> None:
    register(client)
    ok_local = client.post(
        f"{API}/users/me/llm-models",
        json={"mode": "local", "model": "qwen2.5:7b", "api_base": "http://host.docker.internal:11434"},
    )
    assert ok_local.status_code == 201
    ok_comm = client.post(
        f"{API}/users/me/llm-models",
        json={
            "mode": "commercial",
            "model": "gpt-4o",
            "api_base": "https://api.openai.com/v1",
            "api_key": "k",
        },
    )
    assert ok_comm.status_code == 201


def test_commercial_provider_falls_back_to_gemini_on_primary_failure(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.core.config import get_settings

    monkeypatch.setenv("FH_LLM_COMMERCIAL_PROVIDER", "gemini")
    monkeypatch.setenv("FH_AI_MODEL", "gpt-4o-mini")
    monkeypatch.setenv("FH_AI_API_KEY", "sk-primary-test")
    monkeypatch.setenv("FH_GEMINI_API_KEY", "gm-fallback-test")
    monkeypatch.setenv("FH_GEMINI_MODEL", "gemini-2.5-flash")
    get_settings.cache_clear()
    try:
        prov = get_provider("commercial")
        assert isinstance(prov, FallbackLlmProvider)
        assert prov.provider == "openai"

        # Primary(OpenAI)가 한도 초과로 실패하면 Gemini 예비 모델로 자동 전환된다
        def fail_primary(*_a: Any, **_kw: Any) -> LlmResult:
            raise LlmTransientError("rate limited", "llm_rate_limited")

        def ok_gemini(*_a: Any, **_kw: Any) -> LlmResult:
            return LlmResult(
                data={"status": "from_gemini"},
                model_id="gemini-2.5-flash",
                input_tokens=5,
                output_tokens=3,
            )

        monkeypatch.setattr(prov._primary, "generate_json", fail_primary)
        monkeypatch.setattr(prov._fallback, "generate_json", ok_gemini)

        res = prov.generate_json("sys", "ping", SCHEMA, max_output_tokens=64)
        assert res.data == {"status": "from_gemini"}
        assert res.model_id == "gemini-2.5-flash"
    finally:
        get_settings.cache_clear()


def test_ai_chat_deducts_free_credits_when_falling_back_to_gemini(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.core.config import get_settings

    register(client)
    before = client.get(f"{API}/ai/credits").json()["balance"]
    assert before == 30

    monkeypatch.setenv("FH_LLM_COMMERCIAL_PROVIDER", "gemini")
    monkeypatch.setenv("FH_AI_MODEL", "gpt-4o-mini")
    monkeypatch.setenv("FH_AI_API_KEY", "sk-primary-test")
    monkeypatch.setenv("FH_GEMINI_API_KEY", "gm-fallback-test")
    monkeypatch.setenv("FH_GEMINI_MODEL", "gemini-2.5-flash")
    get_settings.cache_clear()
    try:
        # OpenAI 호출은 인증 실패(만료)를 던지고, Gemini 예비 모델이 정상 응답한다
        auth_err = E.AuthenticationError(message="expired", llm_provider="openai", model="gpt-4o-mini")
        script(monkeypatch, [auth_err])
        monkeypatch.setattr(
            "app.analysis.llm.GeminiProvider.generate_json",
            lambda _self, _s, _u, _sc, _m: LlmResult(
                data={"reply": "제미나이 예비 연결로 정상 답변드려요.", "links": []},
                model_id="gemini-2.5-flash",
                input_tokens=10,
                output_tokens=12,
            ),
        )
        res = client.post(f"{API}/ai/chat", json={"message": "오늘 진행 중인 프로젝트 요약해 줘"})
        assert res.status_code == 200
        body = res.json()
        assert body["mode"] == "llm"
        assert body["credits_used"] == 1
        assert body["credits_remaining"] == before - 1
        assert "제미나이 예비 연결" in body["reply"]

        after = client.get(f"{API}/ai/credits").json()["balance"]
        assert after == before - 1
    finally:
        get_settings.cache_clear()
