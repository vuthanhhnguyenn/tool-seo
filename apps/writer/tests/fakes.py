from writer.be_client import BeError
from writer.llm import LlmError

KEY = "k" * 32
HEADERS = {"x-internal-key": KEY, "x-user-email": "u@x"}


def report(*levels, quote=None):
    findings = [
        {"ruleId": f"R-{i}", "level": level, "message": f"lỗi {i}"} | ({"quote": quote} if quote else {})
        for i, level in enumerate(levels)
    ]
    return {"ruleSetVersion": "v1", "passed": not any(x in ("H", "B") for x in levels), "findings": findings}


def _fetch(table, run_id):
    """Một đầu đọc được set trong test; lượt không có thì như bị xóa (None)."""
    value = table.get(run_id)
    if isinstance(value, Exception):
        raise value
    return value


class FakeBe:
    def writing_config(self, phase):
        return {}

    def __init__(self):
        self.outline_reports, self.article_reports = [], []
        self.outline_calls, self.article_calls = [], []
        self.posts = []
        self.outlines = []
        self.targets, self.link_calls = [], []
        self.handoffs, self.reports, self.semantics = {}, {}, {}
        self.readings = {}
        self.competitor_calls = []
        self.suggestions = []
        self.suggest_calls = []
        self.products_data = []
        self.products_error = None

    def company(self):
        return {"brand": "Hupuna", "contact": ""}

    def competitor_handoff(self, run_id):
        self.competitor_calls.append(("handoff", run_id))
        return _fetch(self.handoffs, run_id)

    def competitor_report(self, run_id):
        self.competitor_calls.append(("report", run_id))
        return _fetch(self.reports, run_id)

    def competitor_semantic(self, run_id):
        self.competitor_calls.append(("semantic", run_id))
        return _fetch(self.semantics, run_id)

    def competitor_reading(self, run_id):
        return _fetch(self.readings, run_id)

    def suggest(self, queries):
        self.suggest_calls.append(list(queries))
        if isinstance(self.suggestions, Exception):
            raise self.suggestions
        return self.suggestions

    def site_posts(self, q):
        if isinstance(self.posts, Exception):
            raise self.posts
        return self.posts

    def site_outlines(self, q):
        if isinstance(self.outlines, Exception):
            raise self.outlines
        return self.outlines

    def products(self):
        if self.products_error:
            raise self.products_error
        return self.products_data

    def term_pages(self, names):
        return []

    def link_targets(self, terms):
        self.link_calls.append(list(terms))
        if isinstance(self.targets, Exception):
            raise self.targets
        return self.targets

    def check_outline(self, body):
        self.outline_calls.append(body)
        return self.outline_reports.pop(0) if self.outline_reports else report()

    def check_article(self, body):
        self.article_calls.append(body)
        return self.article_reports.pop(0) if self.article_reports else report()


class FakeLlm:
    def __init__(self):
        self.answers, self.streams, self.asked = [], [], []
        self.factchecks, self.factchecked = [], []

    def json_call(self, task, prompt, cached, user, schema, max_tokens):
        if task == "factcheck":  # Runs after every full article; most tests are not about it.
            self.factchecked.append(user)
            return schema.model_validate({"edits": self.factchecks.pop(0) if self.factchecks else []})
        self.asked.append((task, user, cached))
        item = self.answers.pop(0)
        if isinstance(item, Exception):
            raise item
        return schema.model_validate(item)

    def stream_text(self, task, prompt, cached, user, max_tokens):
        self.asked.append((task, user, cached))
        item = self.streams.pop(0)
        for chunk in item:
            if isinstance(chunk, Exception):
                raise chunk
            yield chunk


class NoLlm:
    """The AI is down: whatever has a fallback must use it."""
    def json_call(self, *args):
        raise LlmError("AI đang lỗi")


def sent(call):
    """Everything one call told the model, the blocks shared between calls included."""
    _, user, cached = call
    return "\n\n".join([*cached, user])


def section(heading, **extra):
    return {"heading": heading, "level": 2, "goal": "nói rõ", "secondary": [], "sourceIds": ["SP-1"], "targetWords": 600} | extra


def outline(*headings):
    return {
        "titles": ["T1", "T2", "T3"], "meta": "meta", "slug": "thung-carton", "focusKeyword": "sai",
        "sections": [section(h) for h in (headings or ("Mục một", "Mục hai"))], "faq": [],
    }


def events(response):
    import json

    out = []
    for block in response.text.split("\n\n"):
        if block.strip() and not block.startswith(":"):
            name, data = block.split("\n", 1)
            out.append((name.removeprefix("event: "), json.loads(data.removeprefix("data: "))))
    return out
