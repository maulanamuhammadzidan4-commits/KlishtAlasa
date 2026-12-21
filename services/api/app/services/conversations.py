"""Conversation persistence and the send-message flow."""

import re
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.ai.base import ChatMessage, ChatProvider
from app.ai.factory import ProviderFactory
from app.ai.prompts import SYSTEM_PROMPT
from app.core.errors import ConflictError, NotFoundError
from app.db.types import utcnow
from app.models.conversation import Conversation, ConversationMessage
from app.schemas.conversation import MessageCreate
from app.services import chat_context
from app.services.retrieval import Hit

HISTORY_MAX_MESSAGES = 12
HISTORY_MAX_CHARS = 24_000
TITLE_FROM_MESSAGE_CHARS = 60

_BRACKET = re.compile(r"\[([^\[\]]+)\]")
_LABEL = re.compile(r"\bS\d+\b")


def create_conversation(db: Session, title: str | None) -> Conversation:
    conv = Conversation(title=title)
    db.add(conv)
    db.commit()
    return conv


def get_conversation(db: Session, conversation_id: UUID | str) -> Conversation:
    conv = db.get(Conversation, str(conversation_id))
    if conv is None:
        raise NotFoundError("Conversation not found.")
    return conv


def list_conversations(db: Session, limit: int, offset: int) -> tuple[list[Conversation], int]:
    total = db.scalar(select(func.count()).select_from(Conversation)) or 0
    items = db.scalars(
        select(Conversation).order_by(Conversation.updated_at.desc(), Conversation.id).limit(limit).offset(offset)
    ).all()
    return list(items), total


def list_messages(
    db: Session, conversation_id: UUID, limit: int, offset: int
) -> tuple[list[ConversationMessage], int]:
    conv = get_conversation(db, conversation_id)
    where = ConversationMessage.conversation_id == conv.id
    total = db.scalar(select(func.count()).select_from(ConversationMessage).where(where)) or 0
    items = db.scalars(
        select(ConversationMessage).where(where).order_by(ConversationMessage.seq).limit(limit).offset(offset)
    ).all()
    return list(items), total


def recent_history(db: Session, conversation_id: str) -> list[ChatMessage]:
    """Newest messages first until the message/char budget is used, then oldest-first."""
    rows = db.scalars(
        select(ConversationMessage)
        .where(ConversationMessage.conversation_id == conversation_id)
        .order_by(ConversationMessage.seq.desc())
        .limit(HISTORY_MAX_MESSAGES)
    ).all()
    kept: list[ConversationMessage] = []
    used = 0
    for row in rows:
        if kept and used + len(row.content) > HISTORY_MAX_CHARS:
            break
        kept.append(row)
        used += len(row.content)
    return [ChatMessage(r.role, r.content) for r in reversed(kept)]


def extract_citations(reply: str, labels: dict[str, Hit]) -> list[dict]:
    """Only labels that were really supplied become citations; others are dropped."""
    seen: list[str] = []
    for group in _BRACKET.finditer(reply):
        for label in _LABEL.findall(group.group(1)):
            if label in labels and label not in seen:
                seen.append(label)
    return [
        {
            "label": label,
            "source_id": labels[label].source_id,
            "source_title": labels[label].source_title,
            "chunk_id": labels[label].chunk_id,
            "locator": labels[label].locator,
        }
        for label in seen
    ]


def send_message(
    db: Session, providers: ProviderFactory, conversation_id: UUID, body: MessageCreate
) -> tuple[ConversationMessage, ConversationMessage]:
    conv = get_conversation(db, conversation_id)
    provider: ChatProvider = providers.chat()  # AI_DISABLED / NOT_CONFIGURED before any work
    source_ids = chat_context.validate_sources(db, body.source_ids)

    ctx = chat_context.build_context(
        db,
        query=body.content,
        source_ids=source_ids,
        include_goals=body.include_goals,
        activity_days=body.activity_days,
        activity_domain_limit=body.activity_domain_limit,
    )
    messages = [
        ChatMessage("system", SYSTEM_PROMPT),
        ChatMessage("system", "Context supplied by the app for this turn:\n\n" + ctx.text),
        *recent_history(db, conv.id),
        ChatMessage("user", body.content),
    ]

    # May raise a normalized AiError. Nothing has been written yet, so a failed
    # request can never leave a half-saved exchange in the history.
    result = provider.complete(messages)

    citations = extract_citations(result.text, ctx.labels)
    usage = (
        {
            "prompt_tokens": result.usage.prompt_tokens,
            "completion_tokens": result.usage.completion_tokens,
            "total_tokens": result.usage.total_tokens,
            "reported_by": "provider",
        }
        if result.usage.is_reported()
        else None
    )
    try:
        next_seq = (
            db.scalar(
                select(func.coalesce(func.max(ConversationMessage.seq), 0)).where(
                    ConversationMessage.conversation_id == conv.id
                )
            )
            + 1
        )
        user_msg = ConversationMessage(conversation_id=conv.id, seq=next_seq, role="user", content=body.content)
        assistant_msg = ConversationMessage(
            conversation_id=conv.id,
            seq=next_seq + 1,
            role="assistant",
            content=result.text,
            grounding="documents" if citations else "general",
            citations=citations,
            context_used={
                "goals": ctx.goal_count,
                "activity_days": ctx.activity_days,
                "source_chunks": len(ctx.hits),
            },
            model=result.model,
            usage=usage,
        )
        db.add_all([user_msg, assistant_msg])
        if conv.title is None:
            conv.title = " ".join(body.content.split())[:TITLE_FROM_MESSAGE_CHARS]
        conv.updated_at = utcnow()
        db.commit()
    except IntegrityError:
        db.rollback()
        raise ConflictError("Another message was added to this conversation at the same time. Please retry.") from None
    except Exception:
        db.rollback()
        raise
    return user_msg, assistant_msg
