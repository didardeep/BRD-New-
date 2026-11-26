"""Gemini REST client that spreads calls across several API keys.

Free-tier keys hit per-minute quotas quickly, so each key carries its own
cooldown. A 429 parks that key for the delay Google asks for and the call moves
to the next key; an invalid key is dropped for the life of the process. When
every key is parked on a model, the next fallback model is tried before waiting.
"""
from __future__ import annotations

import asyncio
import json
import re
import time
from dataclasses import dataclass, field
from typing import Any

import httpx


class LLMError(RuntimeError):
    """The model could not produce a usable answer."""


class LLMUnavailable(LLMError):
    """No key/model combination is usable right now (not configured, all invalid, or rate-limited)."""


@dataclass
class LLMResult:
    text: str
    model: str
    key_label: str
    usage: dict[str, Any] = field(default_factory=dict)

    def json(self) -> Any:
        return parse_json_text(self.text)


@dataclass
class _Key:
    value: str
    label: str
    cooldown_until: dict[str, float] = field(default_factory=dict)  # per model
    disabled_reason: str | None = None
    calls: int = 0
    failures: int = 0


_FENCE = re.compile(r"^\s*```(?:json)?\s*(.*?)\s*```\s*$", re.S)


def parse_json_text(text: str) -> Any:
    """Parse model JSON, tolerating a ```json fence or prose around a single object."""
    m = _FENCE.match(text)
    if m:
        text = m.group(1)
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        start, end = text.find("{"), text.rfind("}")
        if start != -1 and end > start:
            try:
                return json.loads(text[start:end + 1])
            except json.JSONDecodeError:
                pass
    raise LLMError("The model returned a reply that is not valid JSON")


def _retry_delay(body: dict) -> float | None:
    for d in body.get("error", {}).get("details", []) or []:
        if str(d.get("@type", "")).endswith("RetryInfo"):
            m = re.match(r"([\d.]+)s", str(d.get("retryDelay", "")))
            if m:
                return float(m.group(1))
    return None


def _is_daily_quota(body: dict) -> bool:
    for d in body.get("error", {}).get("details", []) or []:
        for v in d.get("violations", []) or []:
            if "PerDay" in str(v.get("quotaId", "")):
                return True
    return False


class GeminiClient:
    def __init__(self, api_keys: list[str], model: str, fallback_models: list[str] | None = None, *,
                 base_url: str = "https://generativelanguage.googleapis.com/v1beta",
                 timeout_s: float = 180.0, max_wait_s: float = 65.0,
                 transport: httpx.AsyncBaseTransport | None = None):
        seen: set[str] = set()
        self._keys = []
        for k in api_keys:
            if k and k not in seen:
                seen.add(k)
                self._keys.append(_Key(k, f"key{len(self._keys) + 1}…{k[-4:]}"))
        self.models = [model] + [m for m in (fallback_models or []) if m != model]
        self._missing_models: set[str] = set()
        self._base_url = base_url.rstrip("/")
        self._timeout = timeout_s
        self._max_wait = max_wait_s
        self._transport = transport
        self._next = 0
        self._lock = asyncio.Lock()

    @property
    def configured(self) -> bool:
        return bool(self._keys)

    def status(self) -> dict:
        now = time.monotonic()
        return {
            "configured": self.configured,
            "models": self.models,
            "unavailable_models": sorted(self._missing_models),
            "keys": [{
                "label": k.label,
                "active": k.disabled_reason is None,
                "disabled_reason": k.disabled_reason,
                "cooling_down": {m: round(t - now, 1) for m, t in k.cooldown_until.items() if t > now},
                "calls": k.calls,
                "failures": k.failures,
            } for k in self._keys],
        }

    async def _pick(self, model: str) -> _Key | float | None:
        """Next usable key for `model` (round-robin), else seconds until one frees up, else None."""
        async with self._lock:
            now = time.monotonic()
            live = [k for k in self._keys if k.disabled_reason is None]
            if not live:
                return None
            for i in range(len(self._keys)):
                k = self._keys[(self._next + i) % len(self._keys)]
                if k.disabled_reason is None and k.cooldown_until.get(model, 0) <= now:
                    self._next = (self._next + i + 1) % len(self._keys)
                    return k
            return min(k.cooldown_until.get(model, 0) for k in live) - now

    async def generate(self, prompt: str, *, system: str | None = None, json_mode: bool = False,
                       temperature: float = 0.4, max_output_tokens: int | None = None,
                       history: list[dict] | None = None) -> LLMResult:
        if not self._keys:
            raise LLMUnavailable("No Gemini API key is configured (set GEMINI_API_KEYS)")

        contents = []
        for turn in history or []:
            role = "model" if turn.get("role") in ("assistant", "model") else "user"
            contents.append({"role": role, "parts": [{"text": str(turn.get("content", ""))}]})
        contents.append({"role": "user", "parts": [{"text": prompt}]})
        payload: dict[str, Any] = {"contents": contents,
                                   "generationConfig": {"temperature": temperature}}
        if system:
            payload["systemInstruction"] = {"parts": [{"text": system}]}
        if json_mode:
            payload["generationConfig"]["responseMimeType"] = "application/json"
        if max_output_tokens:
            payload["generationConfig"]["maxOutputTokens"] = max_output_tokens

        last_error = "no attempt made"
        async with httpx.AsyncClient(timeout=self._timeout, transport=self._transport) as http:
            waited = 0.0
            while True:
                soonest: float | None = None
                for model in self.models:
                    if model in self._missing_models:
                        continue
                    while True:
                        picked = await self._pick(model)
                        if picked is None:
                            raise LLMUnavailable(f"Every Gemini key is invalid or disabled ({last_error})")
                        if isinstance(picked, float):
                            soonest = picked if soonest is None else min(soonest, picked)
                            break  # all keys cooling on this model -> try the next model
                        outcome = await self._call(http, picked, model, payload)
                        if isinstance(outcome, LLMResult):
                            return outcome
                        last_error = outcome
                        if outcome == "model-missing":
                            break
                if all(m in self._missing_models for m in self.models):
                    raise LLMUnavailable(f"None of the configured Gemini models exist: {', '.join(self.models)}")
                if soonest is None or waited + soonest > self._max_wait:
                    raise LLMUnavailable(f"All Gemini keys are rate-limited; try again shortly ({last_error})")
                await asyncio.sleep(max(soonest, 0.05))
                waited += soonest

    async def _call(self, http: httpx.AsyncClient, key: _Key, model: str, payload: dict) -> LLMResult | str:
        """One request. Returns a result, or a short reason string after updating the key's state."""
        url = f"{self._base_url}/models/{model}:generateContent"
        key.calls += 1
        try:
            r = await http.post(url, json=payload, headers={"x-goog-api-key": key.value})
        except httpx.HTTPError as e:
            key.failures += 1
            key.cooldown_until[model] = time.monotonic() + 2
            return f"network error: {type(e).__name__}"

        try:
            body = r.json()
        except ValueError:
            body = {}

        if r.status_code == 200:
            return self._result(body, model, key)

        key.failures += 1
        msg = str(body.get("error", {}).get("message", r.text[:200]))
        if r.status_code == 429:
            delay = _retry_delay(body)
            if _is_daily_quota(body):
                delay = max(delay or 0, 3600.0)
            key.cooldown_until[model] = time.monotonic() + (delay if delay is not None else 30.0)
            return f"{key.label} rate-limited on {model}"
        if r.status_code == 404:
            self._missing_models.add(model)
            return "model-missing"
        if r.status_code in (401, 403) or (r.status_code == 400 and "API key" in msg):
            key.disabled_reason = f"HTTP {r.status_code}: {msg[:120]}"
            return f"{key.label} rejected"
        if r.status_code >= 500:
            key.cooldown_until[model] = time.monotonic() + 3
            return f"Gemini HTTP {r.status_code}"
        # Other 4xx is a problem with the request itself; retrying elsewhere won't help.
        raise LLMError(f"Gemini rejected the request (HTTP {r.status_code}): {msg[:300]}")

    @staticmethod
    def _result(body: dict, model: str, key: _Key) -> LLMResult:
        cands = body.get("candidates") or []
        if not cands:
            reason = body.get("promptFeedback", {}).get("blockReason", "no candidates")
            raise LLMError(f"Gemini returned no answer ({reason})")
        parts = cands[0].get("content", {}).get("parts", []) or []
        text = "".join(p.get("text", "") for p in parts if not p.get("thought"))
        if not text.strip():
            raise LLMError(f"Gemini returned an empty answer (finishReason={cands[0].get('finishReason')})")
        if cands[0].get("finishReason") == "MAX_TOKENS":
            raise LLMError("Gemini stopped at its output token limit before finishing")
        return LLMResult(text=text, model=model, key_label=key.label, usage=body.get("usageMetadata", {}))
