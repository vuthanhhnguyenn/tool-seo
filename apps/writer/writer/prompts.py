import hashlib
from dataclasses import dataclass
from pathlib import Path

PROMPT_DIR = Path(__file__).resolve().parents[1] / "prompts"


@dataclass(frozen=True)
class Prompt:
    name: str
    text: str
    version: str
    # Short instruction of one task, sent after the data; the system text stays shared and cached.
    task: str = ""


def load_prompt(name: str, directory: Path = PROMPT_DIR, task: str | None = None) -> Prompt:
    text = (directory / f"{name}.md").read_text(encoding="utf-8")
    instruction = (directory / f"task-{task}.md").read_text(encoding="utf-8").strip() if task else ""
    rendered = f"{text}\n\n{instruction}" if instruction else text
    version = prompt_version(rendered)
    return Prompt(task or name, text, version, instruction)


def prompt_version(rendered: str) -> str:
    """Return the full SHA-256 of the effective prompt instructions."""
    return hashlib.sha256(rendered.encode("utf-8")).hexdigest()
