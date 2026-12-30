"""Git-based version control service for OpenDraft projects.

Uses dulwich (pure Python) instead of GitPython to avoid requiring the
system `git` binary — critical for macOS App Sandbox compliance.
"""

import logging
import shutil
import time
from collections.abc import Callable, Mapping
from pathlib import Path

from dulwich.object_store import MemoryObjectStore, OverlayObjectStore
from dulwich.repo import Repo
from dulwich.objects import Blob, Commit, Tree
from dulwich import porcelain
from dulwich.patch import write_tree_diff

logger = logging.getLogger(__name__)

DEFAULT_AUTHOR = b"OpenDraft <opendraft@local>"


def init_repo(project_path: Path) -> None:
    """Initialize a git repo in the project directory if one doesn't exist.

    Creates an initial commit with all existing files.
    """
    if (project_path / ".git").exists():
        return

    porcelain.init(str(project_path))

    # Stage all files that exist (skip .git internals)
    files = [
        str(f.relative_to(project_path))
        for f in project_path.rglob("*")
        if f.is_file() and ".git" not in f.parts
    ]
    if files:
        porcelain.add(str(project_path), files)
        porcelain.commit(
            str(project_path),
            message=b"Initial project setup",
            author=DEFAULT_AUTHOR,
            committer=DEFAULT_AUTHOR,
        )
        logger.info("Initialized git repo at %s with initial commit", project_path)
    else:
        logger.info("Initialized empty git repo at %s", project_path)


def commit(project_path: Path, message: str) -> dict:
    """Stage all changes and create a commit.

    Returns commit info or a message if nothing to commit.
    """
    repo_path = str(project_path)
    repo = Repo(repo_path)

    # Stage all files (add new/modified)
    files = [
        str(f.relative_to(project_path))
        for f in project_path.rglob("*")
        if f.is_file() and ".git" not in f.parts
    ]
    if files:
        porcelain.add(repo_path, files)

    # Handle deletions: remove index entries for files that no longer exist
    index = repo.open_index()
    to_remove = []
    for entry_path in list(index):
        full_path = project_path / entry_path.decode()
        if not full_path.exists():
            to_remove.append(entry_path)
    for path in to_remove:
        del index[path]
    if to_remove:
        index.write()

    # Check if there are actual changes compared to HEAD
    try:
        head = repo.head()
        head_commit = repo[head]
        index = repo.open_index()
        index_tree_id = index.commit(repo.object_store)
        if index_tree_id == head_commit.tree:
            return {"message": "No changes to commit"}
    except KeyError:
        # No HEAD yet — first commit, proceed
        logger.warning("Git repo at %s has no HEAD yet; creating initial commit", project_path)

    commit_id = porcelain.commit(
        repo_path,
        message=message.encode("utf-8"),
        author=DEFAULT_AUTHOR,
        committer=DEFAULT_AUTHOR,
    )
    commit_hex = commit_id.decode("ascii") if isinstance(commit_id, bytes) else str(commit_id)
    return {
        "hash": commit_hex,
        "short_hash": commit_hex[:7],
        "message": message,
        "date": _timestamp_to_iso(int(time.time())),
    }


def _tree_contains_path(repo, tree, path_parts: list[str]) -> bool:
    """Return True iff ``path_parts`` resolves to a blob in ``tree``."""
    current = tree
    for part in path_parts[:-1]:
        found = None
        for item in current.items():
            if item.path.decode() == part:
                found = repo[item.sha]
                break
        if found is None or not isinstance(found, Tree):
            return False
        current = found
    leaf = path_parts[-1]
    for item in current.items():
        if item.path.decode() == leaf:
            return isinstance(repo[item.sha], Blob)
    return False


def get_log(project_path: Path, limit: int = 50, script_id: str | None = None) -> list[dict]:
    """Return the commit log (most recent first).

    If ``script_id`` is given, only commits whose tree contains
    ``scripts/<script_id>.json`` are returned. ``limit`` bounds the number of
    commits walked, not the number returned — if a script is newer than the
    limit, older commits that lack it will still be correctly skipped.
    """
    repo = Repo(str(project_path))

    try:
        head = repo.head()
    except KeyError:
        logger.warning("Git repo at %s has no HEAD; returning empty log", project_path)
        return []

    filter_parts: list[str] | None = None
    if script_id:
        filter_parts = ["scripts", f"{script_id}.json"]

    result = []
    walker = repo.get_walker(include=[head], max_entries=limit)
    for entry in walker:
        c = entry.commit
        if filter_parts is not None:
            tree = repo[c.tree]
            if not _tree_contains_path(repo, tree, filter_parts):
                continue
        commit_hex = c.id.decode("ascii") if isinstance(c.id, bytes) else str(c.id)
        result.append({
            "hash": commit_hex,
            "short_hash": commit_hex[:7],
            "message": c.message.decode("utf-8", errors="replace").strip(),
            "date": _timestamp_to_iso(c.commit_time),
            "author": c.author.decode("utf-8", errors="replace"),
        })
    return result


def get_diff(
    project_path: Path,
    from_hash: str,
    to_hash: str,
    redact: Mapping[str, Callable[[bytes], bytes | None]] | None = None,
) -> str:
    """Return the unified diff between two commits.

    ``redact`` maps a file at the top of the project, or a folder there written
    as ``name/`` for every file in it, to a function giving the text to compare
    in a file's place, or None to leave the file out. Both versions
    go through it before they are compared, so what it removes shows neither
    as a change nor as the lines around one. Nothing is written to the repo.
    """
    import io

    repo = Repo(str(project_path))
    trees = [repo[repo[h.encode()].tree] for h in (from_hash, to_hash)]
    store = repo.object_store
    if redact:
        changed = MemoryObjectStore()
        store = OverlayObjectStore([changed, repo.object_store])
        trees = [_redacted_tree(repo, tree, redact, changed) for tree in trees]

    buf = io.BytesIO()
    write_tree_diff(buf, store, trees[0].id, trees[1].id)
    return buf.getvalue().decode("utf-8", errors="replace")


def _redacted_tree(repo: Repo, tree: Tree, redact: Mapping[str, Callable[[bytes], bytes | None]],
                   store: MemoryObjectStore) -> Tree:
    """A copy of ``tree`` in ``store`` with the named files rewritten or left out."""
    result = tree.copy()
    for name, rewrite in redact.items():
        path = name.rstrip("/").encode("utf-8")
        if path not in result:
            continue
        if name.endswith("/"):
            mode, sha = result[path]
            folder = repo[sha]
            if not isinstance(folder, Tree):
                del result[path]
                continue
            files = {item.path.decode("utf-8", "surrogateescape"): rewrite for item in folder.items()}
            result[path] = (mode, _redacted_tree(repo, folder, files, store).id)
            continue
        mode, sha = result[path]
        text = rewrite(repo[sha].data)
        if text is None:
            del result[path]
            continue
        blob = Blob.from_string(text)
        store.add_object(blob)
        result[path] = (mode, blob.id)
    store.add_object(result)
    return result


def get_file_at_version(project_path: Path, commit_hash: str, file_path: str) -> str:
    """Return the content of a file at a specific commit."""
    repo = Repo(str(project_path))
    c = repo[commit_hash.encode()]
    tree = repo[c.tree]

    # Walk the tree to find the file
    parts = file_path.split("/")
    current = tree
    for part in parts[:-1]:
        for item in current.items():
            if item.path.decode() == part:
                current = repo[item.sha]
                break
        else:
            raise FileNotFoundError(f"Path component '{part}' not found")

    for item in current.items():
        if item.path.decode() == parts[-1]:
            blob = repo[item.sha]
            return blob.data.decode("utf-8")

    raise FileNotFoundError(f"File '{file_path}' not found at commit {commit_hash[:7]}")


def restore_version(project_path: Path, commit_hash: str) -> dict:
    """Restore files from a past commit, preserving any files added since.

    Mirrors ``git checkout <hash> -- .`` semantics (not ``git reset --hard``):
    every file present in the target tree is overwritten on disk, but files
    that exist in the working tree and are NOT in the target tree are kept.
    This preserves scripts the user created after the target commit.
    """
    repo = Repo(str(project_path))
    short = commit_hash[:7]
    target_commit = repo[commit_hash.encode()]
    target_tree = repo[target_commit.tree]

    # Overlay: write every file from the target tree on top of the working
    # tree. Files on disk that are NOT in the target tree are left alone.
    _restore_tree(repo, target_tree, project_path)

    # Stage everything on disk (both the overlaid target files and any
    # preserved files).
    files = [
        str(f.relative_to(project_path))
        for f in project_path.rglob("*")
        if f.is_file() and ".git" not in f.parts
    ]
    if files:
        porcelain.add(str(project_path), files)

    message = f"Restored to version {short}"
    commit_id = porcelain.commit(
        str(project_path),
        message=message.encode("utf-8"),
        author=DEFAULT_AUTHOR,
        committer=DEFAULT_AUTHOR,
    )
    commit_hex = commit_id.decode("ascii") if isinstance(commit_id, bytes) else str(commit_id)
    return {
        "hash": commit_hex,
        "short_hash": commit_hex[:7],
        "message": message,
        "date": _timestamp_to_iso(int(time.time())),
    }


def restore_additions(project_path: Path, commit_hash: str) -> tuple[int, int]:
    """What restore_version would add to the project: (scripts brought back,
    bytes added). Scripts deleted since the version count as new; files it
    overwrites count by how much they grow."""
    repo = Repo(str(project_path))
    target = repo[repo[commit_hash.encode()].tree]
    scripts = added = 0
    stack = [(target, project_path)]
    while stack:
        tree, base = stack.pop()
        for item in tree.items():
            dest = base / item.path.decode()
            obj = repo[item.sha]
            if isinstance(obj, Tree):
                stack.append((obj, dest))
                continue
            size = len(obj.data)
            try:
                current = dest.stat().st_size if dest.is_file() else None
            except OSError:
                current = None
            if current is None:
                added += size
                if dest.parent.name == "scripts" and dest.name.endswith(".meta.json"):
                    scripts += 1
            elif size > current:
                added += size - current
    return scripts, added


def delete_version(project_path: Path, commit_hash: str) -> dict:
    """Remove one checkpoint from the history, leaving the files on disk alone.

    Every commit stores the whole project tree, so a version is a snapshot, not
    a patch: the commits after the deleted one are re-created on top of its
    parent with exactly the same trees, authors, dates and messages. Their
    hashes change (a commit's hash covers its parent); their content does not.

    Only a linear history is supported — OpenDraft never makes merges — and a
    commit that is not on the current branch is refused.
    """
    repo = Repo(str(project_path))
    try:
        ref_chain, head_sha = repo.refs.follow(b"HEAD")
    except KeyError as exc:
        raise ValueError("This project has no versions yet") from exc
    if head_sha is None:
        raise ValueError("This project has no versions yet")
    branch_ref = ref_chain[-1]

    target = commit_hash.encode("ascii")
    # Newest first, following the first parent back from HEAD.
    chain: list[Commit] = []
    sha = head_sha
    found = False
    while sha is not None:
        c = repo[sha]
        if len(c.parents) > 1:
            raise ValueError("Version history contains a merge; versions cannot be deleted")
        chain.append(c)
        if c.id == target:
            found = True
            break
        sha = c.parents[0] if c.parents else None
    if not found:
        raise FileNotFoundError(f"Version {commit_hash[:7]} not found")

    deleted = chain[-1]
    newer = list(reversed(chain[:-1]))  # oldest first
    new_parent = deleted.parents[0] if deleted.parents else None

    for old in newer:
        rewritten = Commit()
        rewritten.tree = old.tree
        rewritten.parents = [new_parent] if new_parent is not None else []
        rewritten.author = old.author
        rewritten.committer = old.committer
        rewritten.author_time = old.author_time
        rewritten.author_timezone = old.author_timezone
        rewritten.commit_time = old.commit_time
        rewritten.commit_timezone = old.commit_timezone
        rewritten.encoding = old.encoding
        rewritten.message = old.message
        repo.object_store.add_object(rewritten)
        new_parent = rewritten.id

    if new_parent is None:
        # The only version was deleted: the branch is left with no commits.
        # The next check-in starts the history afresh.
        if not repo.refs.remove_if_equals(branch_ref, head_sha):
            raise RuntimeError("Version history changed while deleting; try again")
    elif not repo.refs.set_if_equals(branch_ref, head_sha, new_parent):
        raise RuntimeError("Version history changed while deleting; try again")

    short = commit_hash[:7]
    logger.info("Deleted version %s from %s (%d later versions re-parented)", short, project_path, len(newer))

    # Rewriting the branch only unlinks the old commits: Git keeps them, and
    # the script text they point at, as unreachable objects until a gc runs —
    # which OpenDraft never does. Erase them now, so a deleted version cannot
    # be dug back out of .git (discussion #183). The history change above has
    # already happened, so a failure here is logged rather than reported as a
    # failed delete; the next delete sweeps whatever was left.
    try:
        _purge_unreachable(Repo(str(project_path)))
    except Exception:
        logger.exception("Version %s was deleted from %s but its data could not be erased", short, project_path)

    return {"message": f"Deleted version {short}"}


_ZERO_SHA = b"0" * 40


def _purge_unreachable(repo: Repo) -> None:
    """Erase every object no ref or index entry leads to, and their reflog lines.

    dulwich's own gc walks refs only, so the index is added as a root here:
    after the only version is deleted the branch is empty, and the blobs the
    index still lists are what the next check-in will commit. Deleting them
    would leave that commit pointing at missing content.

    There is no grace period, unlike ``git gc``. The backend runs as a single
    process and these calls are synchronous inside the request handlers, so no
    check-in can be half-written while this runs.
    """
    from dulwich.gc import find_reachable_objects

    store = repo.object_store
    reachable = find_reachable_objects(store, repo.refs, include_reflogs=False)
    index = repo.open_index()
    for path in index:
        reachable.add(index[path].sha)

    unreachable = {sha for sha in store if sha not in reachable}
    loose = {sha for sha in unreachable if store.contains_loose(sha)}
    packed = unreachable - loose

    for sha in loose:
        store.delete_loose_object(sha)
    if packed:
        # Objects in a pack (only if something outside OpenDraft ran git gc)
        # can't be removed one by one; rewrite the packs without them.
        store.repack(exclude=packed)

    if unreachable:
        _drop_object_caches(Path(store.path))

    scrubbed = _scrub_reflogs(Path(repo.controldir()), reachable)
    logger.info(
        "Erased %d unreachable objects (%d packed) and %d reflog entries from %s",
        len(unreachable), len(packed), scrubbed, repo.path,
    )


def _drop_object_caches(objects_dir: Path) -> None:
    """Remove Git's optional lookup caches, which may name erased objects.

    ``git gc`` (run outside OpenDraft) writes a commit-graph listing every
    commit with its tree, parents and date, and may write a multi-pack index.
    After erasing objects both are stale, and git refuses to read a repository
    whose commit-graph names missing commits. Git rebuilds them when needed;
    dulwich does not use them.
    """
    for cache in (
        objects_dir / "info" / "commit-graph",
        objects_dir / "info" / "commit-graphs",
        objects_dir / "pack" / "multi-pack-index",
    ):
        if cache.is_dir():
            shutil.rmtree(cache)
        elif cache.exists():
            cache.unlink()


def _scrub_reflogs(controldir: Path, reachable: set[bytes]) -> int:
    """Drop reflog lines that name a commit that no longer exists.

    A reflog line carries the commit's message, which is the version label the
    writer typed, so leaving it would keep part of a deleted version on disk.
    Lines are ``<old sha> <new sha> <who> <when>\\t<message>``. Returns how
    many lines were dropped.
    """
    logs_dir = controldir / "logs"
    if not logs_dir.is_dir():
        return 0
    dropped = 0
    for log_file in logs_dir.rglob("*"):
        if not log_file.is_file():
            continue
        lines = log_file.read_bytes().splitlines(keepends=True)
        kept = []
        for line in lines:
            parts = line.split(b" ", 2)
            shas = parts[:2] if len(parts) == 3 else []
            if shas and all(s == _ZERO_SHA or s in reachable for s in shas):
                kept.append(line)
        if len(kept) == len(lines):
            continue
        dropped += len(lines) - len(kept)
        tmp = log_file.with_name(log_file.name + ".tmp")
        tmp.write_bytes(b"".join(kept))
        tmp.replace(log_file)
    return dropped


def _restore_tree(repo, tree, base_path: Path) -> None:
    """Recursively restore files from a dulwich tree object."""
    for item in tree.items():
        name = item.path.decode()
        obj = repo[item.sha]
        target = base_path / name
        if isinstance(obj, Blob):
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(obj.data)
        elif isinstance(obj, Tree):
            target.mkdir(parents=True, exist_ok=True)
            _restore_tree(repo, obj, target)


def _timestamp_to_iso(timestamp: int) -> str:
    """Convert a Unix timestamp to ISO 8601 string."""
    from datetime import datetime, timezone
    return datetime.fromtimestamp(timestamp, tz=timezone.utc).isoformat()
