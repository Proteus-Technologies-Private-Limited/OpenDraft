"""Cloud limits for a signed-in account.

The defaults come from server settings (see app.config). A plugin can supply
limits per account with set_entitlements_provider()."""

from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass
import inspect
import logging

from app import config
from app.services.auth_service import AuthUser

CLOUD_FILES = "cloud_files"
STORAGE_BYTES = "storage_bytes"
MAX_UPLOAD_BYTES = "max_upload_bytes"
#: Reader copies shared at once from one script, and from all the account's scripts.
READER_COPIES_PER_SCRIPT = "reader_copies_per_script"
READER_COPIES = "reader_copies"
_LIMIT_KEYS = (CLOUD_FILES, STORAGE_BYTES, MAX_UPLOAD_BYTES, READER_COPIES_PER_SCRIPT, READER_COPIES)
logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class Entitlements:
    plan_id: str
    plan_label: str
    limits: Mapping[str, int | None]
    features: frozenset[str] = frozenset()


Provider = Callable[[AuthUser], Entitlements | None | Awaitable[Entitlements | None]]
_provider: Provider | None = None


def set_entitlements_provider(provider: Provider | None) -> None:
    """Use provider(user) for each account's limits; None restores the defaults."""
    global _provider
    _provider = provider
    logger.info("Account entitlement provider: %s", getattr(provider, "__qualname__", "default"))


def default_entitlements() -> Entitlements:
    return Entitlements("free", "Free", {
        CLOUD_FILES: config.FREE_PLAN_FILE_LIMIT or None,
        STORAGE_BYTES: config.FREE_PLAN_STORAGE_MB * 1024 * 1024 or None,
        MAX_UPLOAD_BYTES: config.MAX_UPLOAD_MB * 1024 * 1024 or None,
        READER_COPIES_PER_SCRIPT: config.READER_COPIES_PER_SCRIPT or None,
        READER_COPIES: config.READER_COPIES_PER_USER or None,
    })


async def get_entitlements(user: AuthUser) -> Entitlements:
    defaults = default_entitlements()
    if _provider is None:
        return defaults
    try:
        supplied = _provider(user)
        if inspect.isawaitable(supplied):
            supplied = await supplied
        if supplied is None:
            return defaults
        if not isinstance(supplied, Entitlements) or not all(
            isinstance(v, str) and v.strip() for v in (supplied.plan_id, supplied.plan_label)
        ):
            raise ValueError("A plan needs an id and a label")
        # Provider zero is a real cap. Only server config uses zero for unlimited.
        limits = {**defaults.limits, **supplied.limits}
        for key in _LIMIT_KEYS:
            value = limits[key]
            if value is not None and (type(value) is not int or value < 0):
                raise ValueError(f"Invalid plan limit for {key}")
        return Entitlements(supplied.plan_id, supplied.plan_label, limits, supplied.features)
    except Exception:
        logger.exception("Could not resolve account entitlements for %s", user.id)
        return defaults
