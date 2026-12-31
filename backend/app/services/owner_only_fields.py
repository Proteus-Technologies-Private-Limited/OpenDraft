"""Fields of a script that only its owner sees.

They are saved in the script's content beside its text. Someone the project is
shared with gets the script, its earlier versions and their diffs without them
(``without_owner_fields``), and content that did not come from the owner, such
as a live session's, never changes them (``with_owner_fields``).

A field added here is covered in all of those places.
"""

import json
import logging

logger = logging.getLogger(__name__)

OWNER_ONLY_SCRIPT_FIELDS = frozenset({
    "_distribution",  # who was sent which draft, with their email addresses
    "_rights",  # what the script is based on and which rights are sold, which can hold contract terms
    "_lineNotes",  # what each actor got wrong in rehearsal, which only they are given
    "_selfCheck",  # the writer's own answers and notes on each draft
})


def without_owner_fields(content: dict) -> dict:
    """A script's content as someone other than its owner may see it."""
    return {k: v for k, v in content.items() if k not in OWNER_ONLY_SCRIPT_FIELDS}


def with_owner_fields(content: dict, stored: dict) -> dict:
    """Content someone other than the owner saves, with the owner's fields as they are stored."""
    return without_owner_fields(content) | {k: v for k, v in stored.items() if k in OWNER_ONLY_SCRIPT_FIELDS}


def script_file_without_owner_fields(raw: bytes) -> bytes | None:
    """A file of the ``scripts`` folder as someone other than the owner may see
    it, or None when it cannot be read and so cannot be known to be safe."""
    try:
        data = json.loads(raw)
        if OWNER_ONLY_SCRIPT_FIELDS.isdisjoint(data):
            return raw
        return json.dumps(without_owner_fields(data), indent=2).encode("utf-8")
    except (ValueError, TypeError, AttributeError):
        logger.warning("Unreadable script file left out of a shared project's version")
        return None
