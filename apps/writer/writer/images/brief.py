"""Turns a scene, or the change a person asked for, into the English request a picture model follows best."""

import logging

from pydantic import Field

from writer.context import tagged
from writer.llm import Llm, LlmError
from writer.models import Camel
from writer.prompts import load_prompt

log = logging.getLogger(__name__)

_LOOK = (
    "It must pass for an unretouched photograph from a real camera: true paper and board texture, slightly soft folds, "
    "natural contact shadows, believable proportions and perspective, balanced neutral colors. "
    "Every box or bag must be physically possible to fold and assemble. "
    "Do not invent Hupuna branding, certifications, machinery, or factory details. "
    "Show a logo, label or printed words only where the scene describes them. "
    "Do not add watermarks, decorative graphics, or unrelated products."
)


class PictureBrief(Camel):
    prompt: str = Field(min_length=40, max_length=2000)


class ChangeBrief(Camel):
    change: str = Field(min_length=10, max_length=1200)
    keep: str = Field(min_length=5, max_length=800)


def new_picture(llm: Llm, shot: str, about: str = "") -> str:
    shot = shot.strip()
    try:
        scene = llm.json_call("image-brief", load_prompt("image-photographer", task="image-brief"), [],
                              "\n\n".join(filter(None, (about, tagged("canh_chup", shot)))), PictureBrief, 1200).prompt
    except LlmError:
        # The scene alone still makes a picture; that is better than none.
        log.warning("Không viết được yêu cầu chụp, dùng thẳng cảnh đã ghi", exc_info=True)
        scene = shot
    return ("Create a photorealistic commercial photograph for a Vietnamese packaging company's website. "
            f"{_LOOK} Leave the upper right corner as plain background.\n\nScene: {scene}")


def edited_picture(llm: Llm, shot: str, change: str, branded: bool) -> str:
    """`branded`: the picture that goes along already carries the tool's logo."""
    change = change.strip()
    try:
        wanted = llm.json_call("image-edit", load_prompt("image-photographer", task="image-edit"), [],
                               f"{tagged('canh_chup', shot.strip())}\n\n{tagged('yeu_cau_sua', change)}", ChangeBrief, 1200)
        change, keep = wanted.change, f" In particular keep: {wanted.keep}"
    except LlmError:
        log.warning("Không viết lại được yêu cầu sửa, dùng thẳng lời người dùng", exc_info=True)
        keep = ""
    logo = (" The blue Hupuna mark in the upper right corner is an overlay, not part of the scene: "
            "remove it and continue the plain background there.") if branded else ""
    return (f"Edit the attached photograph. Make only this change: {change}\n\n"
            "Everything else stays as it is in the attached photograph: the same objects in the same number and position, "
            f"camera angle, framing, background, light, colors and materials.{keep}{logo}\n\n"
            "The result is one full photograph, not a collage or a before and after. "
            "Do not add text, watermarks, logos or other objects unless the change asks for them. "
            "It must still pass for an unretouched photograph from a real camera.")
