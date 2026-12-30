"""Location Database API — per-project persistent location metadata."""
from __future__ import annotations

import logging

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.services import location_service, script_service

router = APIRouter()
logger = logging.getLogger(__name__)


class LocationLook(BaseModel):
    """A named way the place looks (Day, Night, Dressed for the party), with an image."""
    id: str
    name: str
    imageAssetId: str | None = None


class LocationPin(BaseModel):
    """Where a location is on a map, as fractions of the picture from its top left corner."""
    locationId: str
    x: float
    y: float


class MapEvent(BaseModel):
    """Something that happens at one spot of a map, in a scene of a script."""
    id: str
    text: str = ""
    sceneId: str = ""
    x: float
    y: float


class MapSequence(BaseModel):
    """A fight, a chase or an escape across a map, its events in the order they happen."""
    id: str
    name: str = ""
    events: list[MapEvent] = []


class LocationMap(BaseModel):
    """A picture of an area with other locations pinned on it. No picture means no map."""
    imageAssetId: str = ""
    pins: list[LocationPin] = []
    # Left out by an app that predates them: the stored ones are kept.
    sequences: list[MapSequence] | None = None


class LocationCreate(BaseModel):
    name: str
    fullName: str = ""
    description: str = ""
    type: str = "interior"
    address: str = ""
    notes: str = ""
    contact: str = ""
    availability: str = ""
    tags: list[str] = []
    imageAssetIds: list[str] = []
    # Alt text of those pictures, by asset id: {"alt": str, "decorative": bool}.
    imageAlts: dict[str, dict] = {}
    # How to say the name, for Table Read; empty reads it as written.
    pronunciation: str = ""
    aliases: list[str] = []
    looks: list[LocationLook] = []
    map: LocationMap | None = None


class LocationUpdate(BaseModel):
    name: str | None = None
    fullName: str | None = None
    description: str | None = None
    type: str | None = None
    address: str | None = None
    notes: str | None = None
    contact: str | None = None
    availability: str | None = None
    tags: list[str] | None = None
    imageAssetIds: list[str] | None = None
    imageAlts: dict[str, dict] | None = None
    pronunciation: str | None = None
    aliases: list[str] | None = None
    looks: list[LocationLook] | None = None
    map: LocationMap | None = None


class LocationListReplace(BaseModel):
    locations: list[dict]
    expected_revision: str | None = None


@router.get("/{project_id}/location-list")
async def read_location_list(project_id: str):
    """The whole list and its revision, for device project sync."""
    try:
        return location_service.read_location_list(project_id)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.put("/{project_id}/location-list")
async def replace_location_list(project_id: str, body: LocationListReplace):
    """Replace the whole list if it is still at the expected revision (412 if not)."""
    try:
        return location_service.replace_location_list(project_id, body.locations, body.expected_revision)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except location_service.LocationRevisionConflict:
        raise HTTPException(status_code=412, detail="The location list changed")


@router.get("/{project_id}/locations/")
async def list_locations(project_id: str):
    try:
        return {"locations": location_service.list_locations(project_id)}
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/{project_id}/locations/")
async def create_location(project_id: str, body: LocationCreate):
    try:
        return location_service.create_location(project_id, body.model_dump())
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/{project_id}/locations/{loc_id}")
async def get_location(project_id: str, loc_id: str):
    try:
        return location_service.get_location(project_id, loc_id)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.put("/{project_id}/locations/{loc_id}")
async def update_location(project_id: str, loc_id: str, body: LocationUpdate):
    try:
        payload = {k: v for k, v in body.model_dump().items() if v is not None}
        return location_service.update_location(project_id, loc_id, payload)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.delete("/{project_id}/locations/{loc_id}")
async def delete_location(project_id: str, loc_id: str):
    try:
        location_service.delete_location(project_id, loc_id)
        return {"message": "ok"}
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/{project_id}/locations/discover")
async def discover_locations(project_id: str):
    """Scan every script in the project and auto-create missing locations."""
    try:
        scripts = script_service.list_scripts(project_id)
        contents = []
        for meta in scripts:
            try:
                sc = script_service.get_script(project_id, meta["id"])
                contents.append(sc)
            except FileNotFoundError:
                continue
        return location_service.discover_locations(project_id, contents)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
