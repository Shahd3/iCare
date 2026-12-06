from rag.drugs import ALIASES, detect_drugs
from rag.fetch_labels import SEED_DRUGS


def test_generic_and_brand_names():
    assert detect_drugs("Can I take metformin with food?") == ["metformin"]
    assert detect_drugs("Can I take GLUCOPHAGE after a meal?") == ["metformin"]
    assert detect_drugs("paracetamol") == ["acetaminophen"]


def test_several_drugs_in_order_without_repeats():
    assert detect_drugs("Panadol with Brufen, or Tylenol?") == ["acetaminophen", "ibuprofen"]


def test_whole_words_only():
    assert detect_drugs("fevadol") == ["acetaminophen"]  # not also "adol" inside it
    assert detect_drugs("I feel sad, old and tired") == []


def test_no_drug():
    assert detect_drugs("Can I take it at night?") == []


def test_every_alias_points_to_a_drug_we_have():
    assert set(ALIASES.values()) <= set(SEED_DRUGS)


def test_arabic_names_with_attached_article_and_hamza_variants():
    from rag.drugs import ARABIC_ALIASES
    assert detect_drugs("هل يمكنني تناول الميتفورمين مع الطعام؟") == ["metformin"]
    assert detect_drugs("أدول أو إدول أو ادول") == ["acetaminophen"]
    assert detect_drugs("بنادول والبروفين") == ["acetaminophen", "ibuprofen"]
    assert detect_drugs("هل يمكنني تناول Panadol مع الكحول؟") == ["acetaminophen"]
    assert set(ARABIC_ALIASES.values()) <= set(SEED_DRUGS)
