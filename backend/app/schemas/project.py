from typing import Any

from pydantic import BaseModel


class SubmissionUpdate(BaseModel):
    """A change of a submission's status, a follow-up or a deal, and the day it happened."""
    date: str = ""
    status: str = ""
    kind: str = ""               # "followUp": chased up; "option", "purchase": the deal made. Status unchanged


class SubmissionDeadline(BaseModel):
    """One of a contest's closing dates, and what it costs to enter by then."""
    id: str = ""
    name: str = ""               # e.g. Early, Regular, Late
    date: str = ""
    fee: str = ""                # as typed, with its currency


class SubmissionEntry(BaseModel):
    """A single submission log entry for tracking script submissions."""
    id: str = ""
    date: str = ""
    submitted_to: str = ""
    type: str = ""               # e.g. General Meeting, Submission, Query
    status: str = ""             # e.g. Pending, Read request, Passed, Considering
    notes: str = ""
    agency: str = ""             # who represents the writer on it
    management: str = ""
    buyer: str = ""              # e.g. the studio, network or producer
    deal: str = ""               # "option", "purchase", or "" for none
    history: list[SubmissionUpdate] = []
    deadlines: list[SubmissionDeadline] = []
    remind_days: int | None = 7  # days before each closing date; None for no reminder


class IdeaEntry(BaseModel):
    """An idea in the project's inbox, and the script and scene it is filed under."""
    id: str = ""
    text: str = ""
    created: str = ""
    script_id: str = ""          # "" while unsorted
    scene_uid: str = ""
    scene_heading: str = ""      # "" when filed under the whole script
    scene_index: int = 0


class ProjectProperties(BaseModel):
    """All editable project metadata fields."""
    genre: str = ""
    logline: str = ""
    synopsis: str = ""
    comparables: str = ""        # comparable titles for a pitch
    bio: str = ""                # a few lines about the writer
    # The series pages of a pitch. An update that leaves one out keeps the stored text.
    series_world: str = ""
    series_tone: str = ""
    series_season_one: str = ""
    series_later_seasons: str = ""
    # The pages a writers' guide adds to those, kept the same way.
    series_format: str = ""
    series_formula: str = ""
    series_dos: str = ""         # one to a line
    series_donts: str = ""
    author: str = ""
    contact: str = ""
    copyright: str = ""
    draft: str = ""
    language: str = ""
    format: str = ""             # e.g. Feature Film, TV Pilot, Short Film
    production_company: str = ""
    director: str = ""
    producer: str = ""
    status: str = ""             # e.g. In Development, Pre-Production, Production
    target_length: str = ""      # e.g. "90-120 min"
    notes: str = ""
    # Registration & Legal
    wga_registration: str = ""
    wga_registration_date: str = ""
    copyright_registration: str = ""
    copyright_year: str = ""
    agent_name: str = ""
    agent_contact: str = ""
    manager_name: str = ""
    manager_contact: str = ""
    submissions: list[SubmissionEntry] = []
    # Shared dictionary words for spell-check, applied to every script in this project.
    dictionary_words: list[str] = []
    # The Idea Inbox. An update that leaves it out keeps the stored list.
    ideas: list[IdeaEntry] = []
    # Story Bible entries shared by every script in this project. Kept as the
    # client sent them, so an entry with newer fields is not trimmed here.
    story_bible: list[dict[str, Any]] = []
    # Writers' room notes, a session each. Kept as sent, like the Story Bible.
    room_notes: list[dict[str, Any]] = []
    # The Season Board: its storylines, its episodes and what happens where they
    # meet, one record each. Kept as sent, and by updates that leave it out.
    season_board: list[dict[str, Any]] = []


class ProjectCreate(BaseModel):
    name: str
    properties: ProjectProperties | None = None


class ProjectUpdate(BaseModel):
    name: str | None = None
    properties: ProjectProperties | None = None
    color: str | None = None
    pinned: bool | None = None
    sort_order: int | None = None


class ReorderItem(BaseModel):
    id: str
    sort_order: int


class ReorderRequest(BaseModel):
    items: list[ReorderItem]


class SharedProjectInfo(BaseModel):
    """Present when another account shared the project with the caller."""
    owner_name: str
    role: str                    # viewer | commenter | editor
    can_create_scripts: bool = False


class ProjectResponse(BaseModel):
    id: str
    name: str
    created_at: str
    updated_at: str
    properties: ProjectProperties = ProjectProperties()
    color: str = ""
    pinned: bool = False
    sort_order: int = 0
    shared: SharedProjectInfo | None = None


class ProjectList(BaseModel):
    projects: list[ProjectResponse]
