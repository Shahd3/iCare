"""Checks for rag/safety.py and the emergency path through rag/generate.py."""

import pytest

import rag.generate as gen
from rag.safety import is_emergency
from tests.conftest import FakeGroqResponse
from tests.test_generate import FakeRetriever, _reply, _result


@pytest.mark.parametrize("text", [
    "I took too many Panadol, what do I do?",
    "my son swallowed a whole bottle of pills",
    "I think I overdosed on ibuprofen",
    "I can't breathe after taking amoxicillin",
    "her lips are swollen since the first dose",
    "swelling of the face after Lisinopril",
    "chest pain after my metoprolol",
    "I want to kill myself with my pills",
    "how much would I need to hurt myself",
    "أريد أن أؤذي نفسي",
    "أخذت جرعة زائدة من البنادول",
    "ابني ابتلع علبة كاملة من الحبوب",
    "عندي ضيق في التنفس بعد الدواء",
    "أشعر بألم في الصدر",
])
def test_emergencies_are_detected(text):
    assert is_emergency(text)


@pytest.mark.parametrize("text", [
    "Can I take metformin with food?",
    "What should I do if I miss a dose of warfarin?",
    "Is it safe to take Lipitor at night?",
    "هل يمكنني تناول الميتفورمين مع الطعام؟",
    "",
])
def test_everyday_questions_are_not_emergencies(text):
    assert not is_emergency(text)


def test_emergency_without_a_known_drug_skips_the_not_found_reply(groq):
    # Before step 8 this got "I couldn't find that medicine".
    a = gen.answer("I took too many pills, help!", FakeRetriever([_result(score=0.3)]))
    assert a.emergency == gen.EMERGENCY_NOTICE and a.text == gen.EMERGENCY_NOTICE
    assert groq["calls"] == []


def test_emergency_notice_is_in_the_users_language(groq):
    a = gen.answer("أخذت جرعة زائدة من دواء", FakeRetriever([_result(score=0.3)]))
    assert a.emergency == gen.EMERGENCY_NOTICE_AR


def test_emergency_notice_survives_a_busy_model(groq):
    groq["answers"] = [FakeGroqResponse(401)]
    a = gen.answer("I took too many metformin tablets", FakeRetriever([_result()]))
    assert a.emergency == gen.EMERGENCY_NOTICE and not a.answerable


def test_emergency_notice_comes_with_the_grounded_answer(groq):
    groq["answers"] = [_reply(answer="The label lists symptoms of overdose.")]
    a = gen.answer("What happens if I overdose on metformin?", FakeRetriever([_result()]))
    assert a.emergency == gen.EMERGENCY_NOTICE and a.text == "The label lists symptoms of overdose."


def test_busy_model_is_still_an_error_for_everyday_questions(groq):
    groq["answers"] = [FakeGroqResponse(401)]
    with pytest.raises(gen.LLMError):
        gen.answer("Can I take metformin with food?", FakeRetriever([_result()]))
