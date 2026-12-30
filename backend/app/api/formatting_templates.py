"""API router for formatting template CRUD."""

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.services import formatting_template_service

router = APIRouter()


class TemplateDetails(BaseModel):
    """The parts of a format outside its rules: starting outline, page settings
    and so on. See frontend utils/templateDetails.ts."""

    pageLayout: dict | None = None
    starterDocument: list[dict] | None = None
    pageTimeSeconds: float | None = None
    lineHeightMultiplier: dict | None = None
    sceneNumbers: bool | None = None
    titlePageFields: list[str] | None = None
    titlePageLayout: str | None = None
    scriptTypeGroup: str | None = None
    scriptTypeTagline: str | None = None


class TemplateCreate(TemplateDetails):
    id: str | None = None
    name: str = "Untitled Template"
    description: str = ""
    mode: str = "enforce"
    rules: dict = {}
    # Element ids that must start on a new page (e.g. ["newAct"]).
    forceBreakBefore: list[str] | None = None
    # Script-wide line spacing (1 = standard). See frontend utils/lineSpacing.ts.
    lineSpacing: float | None = None
    # First-line indent in inches per element id. See frontend utils/firstLineIndent.ts.
    firstLineIndent: dict | None = None
    # Scenes lettered A, B, C instead of numbered. See frontend utils/sceneNumbers.ts.
    sceneLetters: bool | None = None
    # Scripts in this format are episodes of a series.
    forSeries: bool | None = None
    # Length check {minPages, maxPages, enabled}. See frontend utils/lengthTarget.ts.
    lengthTarget: dict | None = None
    createdAt: str | None = None
    updatedAt: str | None = None


class TemplateUpdate(TemplateDetails):
    name: str | None = None
    description: str | None = None
    mode: str | None = None
    rules: dict | None = None
    forceBreakBefore: list[str] | None = None
    lineSpacing: float | None = None
    firstLineIndent: dict | None = None
    sceneLetters: bool | None = None
    forSeries: bool | None = None
    lengthTarget: dict | None = None


@router.get("/")
async def list_templates():
    return formatting_template_service.list_templates()


@router.post("/")
async def create_template(body: TemplateCreate):
    return formatting_template_service.create_template(body.model_dump())


@router.get("/{template_id}")
async def get_template(template_id: str):
    try:
        return formatting_template_service.get_template(template_id)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.put("/{template_id}")
async def update_template(template_id: str, body: TemplateUpdate):
    try:
        data = {k: v for k, v in body.model_dump().items() if v is not None}
        return formatting_template_service.update_template(template_id, data)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.delete("/{template_id}")
async def delete_template(template_id: str):
    formatting_template_service.delete_template(template_id)
    return {"message": "Template deleted"}
