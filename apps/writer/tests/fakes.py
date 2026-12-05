from writer.be_client import BeError

KEY = "k" * 32
HEADERS = {"x-internal-key": KEY, "x-user-email": "u@x"}


def report(*levels, quote=None):
    findings = [
        {"ruleId": f"R-{i}", "level": level, "message": f"lỗi {i}"} | ({"quote": quote} if quote else {})
        for i, level in enumerate(levels)
    ]
    return {"ruleSetVersion": "v1", "passed": not any(x in ("H", "B") for x in levels), "findings": findings}


class FakeBe:
    def __init__(self):
        self.outline_reports, self.article_reports = [], []
        self.outline_calls, self.article_calls = [], []
        self.posts = []

    def company(self):
        return {"brand": "Hupuna", "contact": ""}

    def products(self, group_id):
        return [{"id": 1, "name": "Hộp carton", "attributes": [], "description": "Dày 3 lớp"}]

    def site_posts(self, q):
        if isinstance(self.posts, Exception):
            raise self.posts
        return self.posts

    def check_outline(self, body):
        self.outline_calls.append(body)
        return self.outline_reports.pop(0) if self.outline_reports else report()

    def check_article(self, body):
        self.article_calls.append(body)
        return self.article_reports.pop(0) if self.article_reports else report()


class FakeLlm:
    def __init__(self):
        self.answers, self.streams, self.asked = [], [], []

    def json_call(self, task, prompt, cached, user, schema, max_tokens):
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


def section(heading, **extra):
    return {"heading": heading, "level": 2, "goal": "nói rõ", "secondary": [], "sourceIds": ["SP-1"], "targetWords": 100} | extra


def outline(*headings):
    return {
        "titles": ["T1", "T2", "T3"], "meta": "meta", "slug": "thung-carton", "focusKeyword": "sai",
        "sections": [section(h) for h in (headings or ("Mục một", "Mục hai"))], "faq": [],
    }


def events(response):
    import json

    out = []
    for block in response.text.split("\n\n"):
        if block.strip():
            name, data = block.split("\n", 1)
            out.append((name.removeprefix("event: "), json.loads(data.removeprefix("data: "))))
    return out
