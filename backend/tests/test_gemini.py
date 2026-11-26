import asyncio
import json

import httpx
import pytest

from app.llm import GeminiClient, LLMError, LLMUnavailable, parse_json_text


def ok(text="hi"):
    return httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": text}]},
                                                     "finishReason": "STOP"}], "usageMetadata": {"x": 1}})


def rate_limited(delay="30s", daily=False):
    details = [{"@type": "type.googleapis.com/google.rpc.RetryInfo", "retryDelay": delay}]
    if daily:
        details.append({"@type": "type.googleapis.com/google.rpc.QuotaFailure",
                        "violations": [{"quotaId": "GenerateRequestsPerDayPerProjectPerModel-FreeTier"}]})
    return httpx.Response(429, json={"error": {"code": 429, "message": "quota", "details": details}})


def client_with(handler, keys=("k-aaaa", "k-bbbb", "k-cccc"), **kw):
    calls = []

    def wrapped(request: httpx.Request):
        calls.append((request.headers["x-goog-api-key"], request.url.path, json.loads(request.content)))
        return handler(request, len(calls))
    c = GeminiClient(list(keys), "gemini-main", ["gemini-lite"], transport=httpx.MockTransport(wrapped), **kw)
    return c, calls


def run(coro):
    return asyncio.run(coro)


def test_round_robin_and_payload():
    c, calls = client_with(lambda r, n: ok())
    for _ in range(4):
        run(c.generate("p", system="sys", json_mode=True, history=[{"role": "assistant", "content": "h"}]))
    assert [k for k, _, _ in calls] == ["k-aaaa", "k-bbbb", "k-cccc", "k-aaaa"]
    body = calls[0][2]
    assert body["systemInstruction"]["parts"][0]["text"] == "sys"
    assert body["generationConfig"]["responseMimeType"] == "application/json"
    assert [t["role"] for t in body["contents"]] == ["model", "user"]
    assert calls[0][1].endswith("/models/gemini-main:generateContent")


def test_rate_limited_key_is_skipped():
    c, calls = client_with(lambda r, n: rate_limited() if n == 1 else ok("done"))
    res = run(c.generate("p"))
    assert res.text == "done" and res.key_label.endswith("bbbb")
    run(c.generate("p"))
    assert calls[-1][0] == "k-cccc"  # key a is still cooling down
    assert "gemini-main" in c.status()["keys"][0]["cooling_down"]


def test_all_keys_limited_falls_back_to_next_model():
    c, calls = client_with(lambda r, n: rate_limited() if "gemini-main" in r.url.path else ok("lite"))
    res = run(c.generate("p"))
    assert res.model == "gemini-lite" and res.text == "lite"


def test_everything_limited_raises_without_long_wait():
    c, _ = client_with(lambda r, n: rate_limited("120s"), max_wait_s=5)
    with pytest.raises(LLMUnavailable, match="rate-limited"):
        run(c.generate("p"))


def test_short_cooldown_is_waited_out():
    c, _ = client_with(lambda r, n: rate_limited("0.1s") if n <= 6 else ok("later"), max_wait_s=5)
    assert run(c.generate("p")).text == "later"


def test_daily_quota_parks_key_for_an_hour():
    c, _ = client_with(lambda r, n: rate_limited("10s", daily=True) if n == 1 else ok())
    run(c.generate("p"))
    assert c.status()["keys"][0]["cooling_down"]["gemini-main"] > 3000


def test_invalid_key_is_disabled():
    def h(r, n):
        if r.headers["x-goog-api-key"] == "k-aaaa":
            return httpx.Response(400, json={"error": {"message": "API key not valid. Please pass a valid API key."}})
        return ok()
    c, calls = client_with(h)
    run(c.generate("p"))
    run(c.generate("p"))
    assert [k for k, _, _ in calls].count("k-aaaa") == 1
    assert c.status()["keys"][0]["active"] is False


def test_all_keys_invalid():
    c, _ = client_with(lambda r, n: httpx.Response(403, json={"error": {"message": "denied"}}))
    with pytest.raises(LLMUnavailable, match="invalid or disabled"):
        run(c.generate("p"))


def test_missing_model_falls_back():
    c, _ = client_with(lambda r, n: httpx.Response(404, json={}) if "gemini-main" in r.url.path else ok())
    assert run(c.generate("p")).model == "gemini-lite"
    assert c.status()["unavailable_models"] == ["gemini-main"]


def test_bad_request_is_not_retried():
    c, calls = client_with(lambda r, n: httpx.Response(400, json={"error": {"message": "bad schema"}}))
    with pytest.raises(LLMError, match="bad schema"):
        run(c.generate("p"))
    assert len(calls) == 1


def test_server_error_moves_to_next_key():
    c, calls = client_with(lambda r, n: httpx.Response(503, json={}) if n == 1 else ok())
    run(c.generate("p"))
    assert [k for k, _, _ in calls] == ["k-aaaa", "k-bbbb"]


def test_thoughts_skipped_and_truncation_flagged():
    c, _ = client_with(lambda r, n: httpx.Response(200, json={"candidates": [{"content": {"parts": [
        {"text": "thinking", "thought": True}, {"text": "answer"}]}, "finishReason": "STOP"}]}))
    assert run(c.generate("p")).text == "answer"
    c, _ = client_with(lambda r, n: httpx.Response(200, json={"candidates": [{"content": {"parts": [
        {"text": "{\"a\":"}]}, "finishReason": "MAX_TOKENS"}]}))
    with pytest.raises(LLMError, match="token limit"):
        run(c.generate("p"))


def test_no_keys():
    with pytest.raises(LLMUnavailable, match="GEMINI_API_KEYS"):
        run(GeminiClient([], "m").generate("p"))


def test_duplicate_keys_collapsed_and_masked():
    c = GeminiClient(["secret-1234", "secret-1234", ""], "m")
    keys = c.status()["keys"]
    assert len(keys) == 1 and "secret" not in keys[0]["label"] and keys[0]["label"].endswith("1234")


def test_parse_json_text():
    assert parse_json_text('```json\n{"a": 1}\n```') == {"a": 1}
    assert parse_json_text('Here you go: {"a": 2} hope it helps') == {"a": 2}
    with pytest.raises(LLMError):
        parse_json_text("nope")
