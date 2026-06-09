from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any


@dataclass(slots=True)
class ChatMessage:
    role: str
    content: str | list[dict[str, Any]]


@dataclass(slots=True)
class AIProviderResponse:
    content: str
    raw: dict | list | str | None = None


class AIProviderError(RuntimeError):
    """Raised when a provider cannot return a usable answer."""


class BaseAIProvider:
    def __init__(self, model: str, api_key: str = "", base_url: str = "", max_new_tokens: int | None = None) -> None:
        self.model = model
        self.api_key = api_key
        self.base_url = base_url.rstrip("/")
        self.max_new_tokens = max_new_tokens

    def chat(self, messages: list[ChatMessage]) -> AIProviderResponse:
        raise NotImplementedError


def text_from_messages(messages: list[ChatMessage]) -> str:
    def render_content(content: str | list[dict[str, Any]]) -> str:
        if isinstance(content, str):
            return content
        rendered: list[str] = []
        for part in content:
            if not isinstance(part, dict):
                rendered.append(str(part))
                continue
            if part.get("type") == "text":
                rendered.append(str(part.get("text") or ""))
            elif part.get("type") == "image_url":
                rendered.append("[image jointe]")
            elif part.get("type") in {"file", "input_file"}:
                file_info = part.get("file") or {}
                rendered.append(f"[fichier joint: {file_info.get('filename') or 'document'}]")
            else:
                rendered.append(json.dumps(part, ensure_ascii=False, default=str))
        return "\n".join(item for item in rendered if item)

    return "\n\n".join(f"{item.role.upper()}:\n{render_content(item.content)}" for item in messages)
