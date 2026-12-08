"""Three replacements for the title, the meta description or the sapo. The user picks one; nothing is saved here."""

from pydantic import Field

from writer import views
from writer.context import tagged
from writer.draft_service import current_draft
from writer.edit_service import EditService
from writer.models import Camel
from writer.outline_service import current_outline
from writer.parts import clean_text
from writer.prompts import load_prompt


class Ideas(Camel):
    options: list[str] = Field(min_length=3, max_length=3)


class IdeasService(EditService):
    def ideas(self, article_id: int, field: str) -> dict:
        article = views.require_article(self.store, article_id)
        doc = current_outline(self.store, article)["content"]
        outline = doc["outline"]
        cached = self._cached(article, doc)
        # The sapo is part of the article text, so the writer prompt writes it.
        sapo = field == "sapo"
        version = current_draft(self.store, article) if sapo else views.version_of(self.store, article["draft_version_id"])
        draft = version["content"]["draft"] if version else None
        title = draft["title"] if draft else outline["titles"][doc["chosenTitle"]]
        lines = [f"Tiêu đề đang chọn: {title}", "Các mục: " + " | ".join(s["heading"] for s in outline["sections"])]
        if field == "title":
            lines.append("Tiêu đề đang có: " + " | ".join(outline["titles"]))
        elif field == "meta":
            lines.append(f"Meta đang có: {draft['meta'] if draft else outline['meta']}")
        else:
            lines.append("Sapo đang có:\n" + draft["intro"])
        question = tagged("du_lieu", "\n".join(lines))
        task = f"{field}-ideas"
        prompt = load_prompt("writer" if sapo else "planner", task=task)
        answer = self.llm.json_call(task, prompt, cached, question, Ideas, 1200 if sapo else 800)
        return {"options": [{"text": clean_text(raw), "claims": []} for raw in answer.options]}
