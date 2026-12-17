"""Extension-specific authentication for privileged ingestion endpoints.

Single-user, local-first MVP: a pre-shared bearer token configured through
``KLISHTALASA_EXTENSION_TOKEN``. Layers, all required:

1. Token configured (otherwise ingestion is disabled: 503, never open).
2. ``Host`` header in the loopback allowlist (DNS-rebinding protection).
3. ``Origin`` header, if present, in the extension-origin allowlist.
4. ``Authorization: Bearer <token>`` compared in constant time.

CORS is NOT part of this; it only governs what browsers may read.
The token is never logged or returned.
"""

import hashlib
import hmac
from typing import Annotated

from fastapi import Depends, HTTPException, Request

from app.core.config import Settings, get_settings
from app.core.errors import ServiceUnavailableError


def _hostname(host_header: str) -> str:
    host = host_header.strip().lower()
    if host.startswith("["):  # IPv6 literal, optional :port
        return host[: host.find("]") + 1] if "]" in host else host
    return host.split(":", 1)[0]


def _digest(value: str) -> bytes:
    # Hash first so compare_digest sees equal-length inputs (no length leak).
    return hashlib.sha256(value.encode("utf-8")).digest()


def require_extension_auth(
    request: Request, settings: Annotated[Settings, Depends(get_settings)]
) -> None:
    if settings.extension_token is None:
        raise ServiceUnavailableError("Extension ingestion is not configured.")

    if _hostname(request.headers.get("host", "")) not in settings.extension_allowed_hosts:
        raise HTTPException(status_code=403)

    origin = request.headers.get("origin")
    # Exact match: browsers never send a trailing slash or path in Origin, so an
    # empty, "null" or otherwise malformed value simply fails the allowlist.
    if origin is not None and origin not in settings.extension_allowed_origins:
        raise HTTPException(status_code=403)

    authorization = request.headers.get("authorization", "")
    scheme, _, supplied = authorization.partition(" ")
    supplied = supplied.strip()
    valid = scheme.lower() == "bearer" and bool(supplied)
    expected = settings.extension_token.get_secret_value()
    # Always run the comparison so timing does not depend on header shape.
    matches = hmac.compare_digest(_digest(supplied), _digest(expected))
    if not (valid and matches):
        raise HTTPException(status_code=401, headers={"WWW-Authenticate": "Bearer"})


ExtensionAuth = Depends(require_extension_auth)
