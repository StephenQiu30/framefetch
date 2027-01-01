"""Loopback-only extension requests, outside the public download contract."""

import json
import re
from collections.abc import Awaitable, Callable
from functools import partial
from typing import Any
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.routing import APIRoute
from sqlalchemy.orm import Session

from app.downloads import service as downloads
from app.pairing import schemas
from app.pairing import service as pairing
from app.pairing.models import BrowserPair
from app.shared.db import sessions

# Only pending prompts are tied to this API lifetime. Completed receipts survive.
# Single-process API assumption: multi-worker uvicorn would not share _BOOT.
_BOOT = uuid4()
_ORIGIN = f"chrome-extension://{pairing.EXTENSION_ID}"
_BEARER = re.compile(r"Bearer ([A-Za-z0-9_-]{43})")
_MAX_BODY = 1024


def _unique(items: list[tuple[Any, Any]]) -> dict[Any, Any]:
    if len(dict(items)) != len(items):
        raise ValueError
    return dict(items)


class ExtensionRoute(APIRoute):
    """Reject wrong destinations and oversized messages before body parsing."""

    def get_route_handler(self) -> Callable[[Request], Awaitable[Response]]:
        handle = super().get_route_handler()

        async def guarded(request: Request) -> Response:
            settings = pairing.settings()
            if not settings.pairing_enabled:
                raise HTTPException(404, "not_found")
            headers = request.headers
            host = "127.0.0.1"
            if settings.api_port != 80:
                host += f":{settings.api_port}"
            if (
                headers.getlist("host") != [host]
                or headers.getlist("origin") != [_ORIGIN]
                or headers.getlist("content-type") != ["application/json"]
                or request.url.query
                or "cookie" in headers
                or "transfer-encoding" in headers
                or "content-encoding" in headers
                or request.scope["raw_path"] != self.path.encode()
            ):
                raise HTTPException(403, "pairing_denied")
            lengths = headers.getlist("content-length")
            if (
                len(lengths) != 1
                or not re.fullmatch("[0-9]{1,4}", lengths[0])
                or int(lengths[0]) > _MAX_BODY
            ):
                raise HTTPException(413, "invalid_request")
            try:
                body = await request.body()
                if len(body) != int(lengths[0]):
                    raise ValueError
                json.loads(body, object_pairs_hook=_unique)
            except (ValueError, RecursionError):
                raise HTTPException(422, "invalid_request") from None
            response = await handle(request)
            response.headers["Cache-Control"] = "no-store"
            return response

        return guarded


router = APIRouter(
    prefix="/api/pairing", route_class=ExtensionRoute, include_in_schema=False
)


def _secret(request: Request) -> str:
    values = request.headers.getlist("authorization")
    match = _BEARER.fullmatch(values[0]) if len(values) == 1 else None
    if not match:
        raise HTTPException(401, "identity_unavailable")
    return match[1]


def _connection(
    db: Session, request: Request, ref: schemas.PairReference
) -> BrowserPair:
    pair = pairing.authenticate(db, ref.pair_id, _secret(request))
    if not pair:
        raise HTTPException(401, "identity_unavailable")
    return pair


@router.post("/proof")
def proof(ref: schemas.PairProbe) -> dict[str, str]:
    """Answer a fresh challenge without exposing an invitation or token."""
    with sessions().begin() as db:
        value = pairing.proof(db, ref.pair_id, ref.nonce)
    if not value:
        raise HTTPException(401, "identity_unavailable")
    return {"proof": value}


@router.post("/exchange")
def exchange(
    request: Request, ref: schemas.PairReference
) -> schemas.NewConnection:
    """Never echo the invitation, including on validation failures."""
    with sessions().begin() as db:
        result = pairing.exchange(db, ref.pair_id, _secret(request))
    if not result:
        raise HTTPException(401, "identity_unavailable")
    token, expires = result
    return schemas.NewConnection(token=token, expires_at=expires)


@router.post("/resume")
def resume(request: Request, ref: schemas.PairReference) -> schemas.Connection:
    """Recheck this connection after wake-up, without extending its lifetime."""
    with sessions().begin() as db:
        pair = _connection(db, request, ref)
        pairing.discard(db, pair)
        last = pairing.latest(db, pair)
        return schemas.Connection(
            expires_at=pair.expires_at,
            latest=schemas.PairReceipt(id=last.job_id, work=last.work)
            if last and last.job_id is not None
            else None,
        )


@router.post("/prepare")
def prepare(
    request: Request, work: schemas.WorkRequest
) -> schemas.PendingAction:
    """Reserve only a short-lived prompt, without contacting the site."""
    with sessions().begin() as db:
        pair = _connection(db, request, work)
        try:
            action = pairing.prepare(db, pair, work.work, _BOOT)
        except ValueError:
            raise HTTPException(401, "identity_unavailable") from None
        return schemas.PendingAction(
            request_id=action.id, work=action.work, expires_at=action.expires_at
        )


@router.post("/confirm")
def confirm(
    request: Request, action: schemas.WorkConfirmation
) -> schemas.PairReceipt:
    """Commit consent, a single download and its first outbox event together."""
    with sessions().begin() as db:
        pair = _connection(db, request, action)
        job_id = pairing.confirm(
            db,
            pair,
            action.request_id,
            action.work,
            _BOOT,
            partial(downloads.create, db),
        )
        if not job_id:
            raise HTTPException(409, "confirmation_unavailable")
        return schemas.PairReceipt(id=job_id, work=action.work)


@router.post("/cancel", status_code=204)
def cancel(request: Request, action: schemas.CancelRequest) -> None:
    """Discard the specified pending operation only."""
    with sessions().begin() as db:
        pairing.discard(db, _connection(db, request, action), action.request_id)


@router.post("/disconnect", status_code=204)
def disconnect(request: Request, ref: schemas.PairReference) -> None:
    """Revoke this connection, leaving committed files intact."""
    with sessions().begin() as db:
        pairing.disconnect(db, _connection(db, request, ref))
