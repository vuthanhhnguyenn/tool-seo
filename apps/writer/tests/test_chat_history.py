from writer.models import CHAT_TURN_LIMIT, DraftChatRequest, OutlineChatRequest


def test_a_long_answer_does_not_block_the_next_message():
    long = "Đề xuất mở bài. " + "x" * 20000 + " Bạn có muốn mình làm luôn không?"
    for request in (DraftChatRequest, OutlineChatRequest):
        body = request(message="oke làm luôn cho tôi đi", history=[{"role": "assistant", "content": long}])
        kept = body.history[0].content
        assert len(kept) <= CHAT_TURN_LIMIT + 10
        assert kept.startswith("Đề xuất mở bài.") and kept.endswith("làm luôn không?")


def test_a_normal_answer_is_kept_whole():
    text = "a" * 5000
    assert DraftChatRequest(message="tiếp", history=[{"role": "assistant", "content": text}]).history[0].content == text
