"""Câu nói lại y ý trong một đoạn thì bỏ."""

from writer.parts import drop_said_twice


def test_the_fuller_of_two_sentences_that_say_the_same_stays():
    short = "0201 không cần khuôn bế, còn 0427 cần khuôn riêng cho từng kích thước."
    full = "0201 không cần khuôn bế nên đổi kích thước không phát sinh phí khuôn, còn 0427 cần khuôn riêng cho từng kích thước."
    assert drop_said_twice(f"Mở đầu. {short} {full}\n\nĐoạn sau.") == f"Mở đầu. {full}\n\nĐoạn sau."


def test_sentences_that_differ_by_one_word_both_stay():
    text = "Thùng 0201 có hai cánh ngoài gặp nhau ở giữa miệng. Thùng 0204 có hai cánh trong gặp nhau ở giữa miệng."
    assert drop_said_twice(text) == text
    table = "| 0201 | hai cánh ngoài gặp nhau ở giữa miệng thùng. hai cánh ngoài gặp nhau ở giữa miệng thùng. |"
    assert drop_said_twice(table) == table

