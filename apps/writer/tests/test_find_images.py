from types import SimpleNamespace

from fakes import FakeLlm

from writer.be_client import BeError
from writer.images.find import find_images
from writer.models import ImageIdea

DRAFT = {"focusKeyword": "hộp gỗ đựng rượu", "title": "Hộp gỗ", "sections": [{"heading": "Chất liệu"}]}
IMAGES = [ImageIdea(shot="Hộp mở nắp", alt="a", section_index=-1), ImageIdea(shot="Cạnh gỗ", alt="b", section_index=0)]


def _free(n):
    return {"id": f"pexels:{n}", "source": "Pexels", "title": f"Wine box {n}", "tags": [], "creator": "Minh",
            "license": "Pexels", "sourceUrl": f"https://p/{n}", "previewUrl": f"https://p/{n}.jpg"}


def _site(q):
    raise BeError("Website Hupuna đang chặn", 502)


def _queries():
    return {"items": [{"index": 0, "site": "hộp gỗ", "free": ["wine box", "wine gift"]},
                      {"index": 1, "site": "hộp gỗ", "free": ["wine box"]},
                      {"index": 9, "site": "x", "free": ["x"]}]}


def test_proposes_pictures_per_place_and_names_the_sources_that_failed():
    llm, searched = FakeLlm(), []

    def free(q):
        searched.append(q)
        items = [_free(1), _free(2)] if q == "wine box" else [_free(1), _free(3)]
        return {"items": items, "unavailable": [{"source": "Openverse", "reason": "đã hết lượt"}]}

    llm.answers = [_queries(), {"items": [{"index": 0, "picks": [0, 2, 0, 99]}, {"index": 1, "picks": [0, 1]}]}]
    found = find_images(llm, SimpleNamespace(site_images=_site, free_images=free), DRAFT, IMAGES, [0, 1])

    assert sorted(searched) == ["wine box", "wine gift"]
    assert [[c.free_image_id for c in slot.candidates] for slot in found.slots] == [
        ["pexels:1", "pexels:3"], ["pexels:2", "pexels:1"]]  # Two places never start with the same picture.
    assert {p.source for p in found.unavailable} == {"Website Hupuna", "Openverse"}
    assert 'Mục "Chất liệu"' in llm.asked[0][1] and "Wine box 1" in llm.asked[1][1]


def test_does_not_ask_the_ai_to_choose_from_nothing():
    llm = FakeLlm()
    llm.answers = [_queries()]
    be = SimpleNamespace(site_images=lambda q: [], free_images=lambda q: {"items": [], "unavailable": []})
    found = find_images(llm, be, DRAFT, IMAGES, [0, 1])
    assert [slot.candidates for slot in found.slots] == [[], []] and len(llm.asked) == 1
