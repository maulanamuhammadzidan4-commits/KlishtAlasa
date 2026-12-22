"""Scripted provider fakes for tests. They never touch the network."""

from app.ai.base import ChatMessage, ChatResult, ExtractedSection, ExtractionResult, Usage


class FakeChat:
    def __init__(self) -> None:
        self.calls: list[list[ChatMessage]] = []
        self.json_modes: list[bool] = []
        self.reply: str | Exception | list = "Plain answer."
        self.usage = Usage(prompt_tokens=10, completion_tokens=5, total_tokens=15)

    def complete(self, messages, *, json_mode: bool = False) -> ChatResult:
        self.calls.append(list(messages))
        self.json_modes.append(json_mode)
        reply = self.reply
        if isinstance(reply, list):
            reply = reply.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return ChatResult(text=reply, model="fake-chat", usage=self.usage)

    @property
    def last_text(self) -> str:
        return "\n".join(m.content for m in self.calls[-1])


class FakeDocument:
    def __init__(self) -> None:
        self.calls: list[tuple[int, str]] = []
        self.result: ExtractionResult | Exception = ExtractionResult(
            sections=[ExtractedSection("Quadratic equations are solved with the discriminant.", page=1)],
            summary="A short algebra note.",
            page_count=1,
        )

    def extract(self, data: bytes, media_type: str) -> ExtractionResult:
        self.calls.append((len(data), media_type))
        if isinstance(self.result, Exception):
            raise self.result
        return self.result


class FakeProviders:
    """Stand-in for ProviderFactory with the same chat()/document() surface."""

    def __init__(self, settings) -> None:
        self.settings = settings
        self.chat_provider = FakeChat()
        self.document_provider = FakeDocument()
        self.chat_error: Exception | None = None
        self.document_error: Exception | None = None

    def chat(self):
        if self.chat_error:
            raise self.chat_error
        return self.chat_provider

    def document(self):
        if self.document_error:
            raise self.document_error
        return self.document_provider
