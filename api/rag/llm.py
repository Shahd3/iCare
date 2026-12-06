"""The one place that talks to the language model (Groq, OpenAI-compatible API).

Every LLM call in the pipeline (rewriting the question, writing the answer)
goes through call_llm(), which asks for JSON matching a schema and returns it
parsed. Keeping HTTP, retries and errors here means the RAG modules only deal
with prompts and results.
"""

from __future__ import annotations

import json
import logging
import time

import requests

from settings import settings

log = logging.getLogger(__name__)

MAX_ATTEMPTS = 3
MAX_RETRY_WAIT_S = 10.0


class LLMError(Exception):
    """The language model could not be reached or gave an unusable reply."""


def _retry_wait(response: requests.Response, attempt: int) -> float:
    try:
        wait = float(response.headers.get("retry-after", ""))
    except ValueError:
        wait = 2.0 * attempt
    return max(0.0, min(wait, MAX_RETRY_WAIT_S))


def _post(
    model: str, messages: list[dict], schema_name: str, schema: dict, max_tokens: int, reasoning_effort: str = "low"
) -> requests.Response:
    if reasoning_effort == "none" and model.startswith("openai/gpt-oss"):
        reasoning_effort = "low"  # gpt-oss can't switch thinking off; "low" is its least
    body = {
        "model": model,
        "messages": messages,
        "temperature": 0.2,  # low: we want the same factual answer each time
        # Reasoning tokens count toward this limit, so leave room beyond the answer.
        "max_completion_tokens": max_tokens,
        # gpt-oss thinks briefly first; "low" keeps it fast. "none" turns thinking
        # off (Qwen), for simple tasks or tight output-token limits.
        "reasoning_effort": reasoning_effort,
        "response_format": {
            "type": "json_schema",
            "json_schema": {"name": schema_name, "strict": True, "schema": schema},
        },
    }
    if reasoning_effort != "none":
        body["include_reasoning"] = False  # we only need the final answer back
    return requests.post(
        settings.groq_url,
        json=body,
        headers={
            "Authorization": f"Bearer {settings.groq_api_key}",
            # Groq's firewall blocks some default library user agents (403).
            "User-Agent": settings.user_agent,
        },
        timeout=settings.llm_timeout_s,
    )


def call_llm(
    messages: list[dict],
    schema_name: str,
    schema: dict,
    models: list[str] | None = None,
    max_tokens: int = 2048,
    reasoning_effort: str = "low",
) -> tuple[dict, str]:
    """Sends the messages; returns (reply parsed as JSON, model that answered).

    `schema` is a JSON Schema the reply must match ("strict": Groq enforces it).
    On 429 (rate limited) it waits as Groq asks and retries, then moves to the
    next model in `models`, which has its own separate limits.
    """
    if not settings.groq_api_key:
        raise LLMError("GROQ_API_KEY is not set (put it in api/.env)")

    if models is None:
        models = [settings.groq_model, settings.groq_fallback_model]
    models = [m for i, m in enumerate(models) if m and m not in models[:i]]  # drop blanks and repeats

    for model in models:
        for attempt in range(1, MAX_ATTEMPTS + 1):
            try:
                response = _post(model, messages, schema_name, schema, max_tokens, reasoning_effort)
            except requests.RequestException as e:
                raise LLMError(f"Could not reach Groq: {e}") from None

            if response.status_code == 429:
                if attempt < MAX_ATTEMPTS:
                    time.sleep(_retry_wait(response, attempt))
                    continue
                log.warning("%s is rate-limited; trying the next model", model)
                break  # next model
            if not response.ok:
                try:
                    error = response.json()["error"]
                    detail, code = error["message"], error.get("code")
                except (ValueError, KeyError, TypeError):
                    detail, code = response.text[:200], None
                # Groq enforces the schema exactly only on some models (gpt-oss);
                # on others the reply is checked afterwards and can fail. A new
                # sample usually passes, so that one error is worth retrying.
                if code == "json_validate_failed":
                    if attempt < MAX_ATTEMPTS:
                        log.warning("%s returned JSON that didn't match the schema; retrying", model)
                        continue
                    if model != models[-1]:
                        log.warning("%s keeps breaking the schema; trying the next model", model)
                        break  # next model
                raise LLMError(f"Groq returned {response.status_code}: {detail}")

            try:
                content = response.json()["choices"][0]["message"]["content"]
                return json.loads(content), model
            except (ValueError, KeyError, IndexError, TypeError):
                raise LLMError("Groq returned a reply that isn't the expected JSON") from None

    raise LLMError("All models are rate-limited right now; try again in a minute")
