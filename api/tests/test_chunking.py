"""Checks for rag/chunking.py."""

from rag.chunking import SECTIONS, Chunk, clean_text, label_to_chunks, separate_copied_sections, split_text

SENTENCE = "Take this medicine with a full glass of water. "  # 47 chars


# --- provided code -----------------------------------------------------------

def test_clean_text_removes_heading_and_cross_refs():
    raw = ["2 DOSAGE & ADMINISTRATION Take with meals ( 2.1 ). Max 2550 mg (5.3, 7)."]
    assert clean_text(raw) == "Take with meals . Max 2550 mg ."


# --- section choice ----------------------------------------------------------

def test_sections_cover_patient_questions():
    assert "dosage_and_administration" in SECTIONS
    assert len(SECTIONS) >= 6, "a single section won't answer interaction or warning questions"
    for noise in ("package_label_principal_display_panel", "spl_product_data_elements"):
        assert noise not in SECTIONS


# --- split_text --------------------------------------------------------------

def test_short_text_is_one_piece():
    assert split_text("Take with food.", max_chars=100) == ["Take with food."]


def test_pieces_respect_max_and_are_not_empty():
    text = SENTENCE * 100
    pieces = split_text(text, max_chars=300, overlap=50)
    assert len(pieces) > 1
    assert all(0 < len(p) <= 300 for p in pieces)


def test_pieces_end_on_sentence_boundary():
    pieces = split_text(SENTENCE * 100, max_chars=300, overlap=50)
    assert all(p.rstrip().endswith(".") for p in pieces[:-1])


def test_pieces_overlap():
    text = " ".join(f"Sentence number {i} is here." for i in range(200))
    pieces = split_text(text, max_chars=300, overlap=80)
    for a, b in zip(pieces, pieces[1:]):
        # the start of the next piece already appeared at the end of the previous one
        assert b[:20] in a, "consecutive pieces should share some text"


def test_one_huge_sentence_still_terminates():
    pieces = split_text("x" * 5000, max_chars=1000, overlap=100)
    assert all(0 < len(p) <= 1000 for p in pieces)
    assert "".join(pieces).count("x") >= 5000


# --- label_to_chunks ---------------------------------------------------------

LABEL = {
    "openfda": {"brand_name": ["Glucophage"], "generic_name": ["METFORMIN HYDROCHLORIDE"]},
    "dosage_and_administration": ["2 DOSAGE & ADMINISTRATION " + SENTENCE * 60],
    "package_label_principal_display_panel": ["NDC 1234 500 mg 100 tablets"],
    "description": [""],
}


def test_label_to_chunks_builds_chunks_with_metadata():
    chunks = label_to_chunks("metformin", LABEL)
    assert chunks and all(isinstance(c, Chunk) for c in chunks)
    first = chunks[0]
    assert first.id == "metformin/dosage_and_administration/0"
    assert first.drug == "metformin"
    assert first.brand_names == ["Glucophage"]
    assert first.section_title == SECTIONS["dosage_and_administration"]
    assert not first.text.startswith("2 DOSAGE"), "use clean_text()"
    assert len({c.id for c in chunks}) == len(chunks), "ids must be unique"


def test_label_to_chunks_skips_unlisted_and_empty_sections():
    sections = {c.section for c in label_to_chunks("metformin", LABEL)}
    assert sections == {"dosage_and_administration"}


DO_NOT_USE = "Do not use with any other drug containing acetaminophen."
LIVER = "Liver warning: severe liver damage may occur if adult has 3 or more alcoholic drinks every day."


def test_copied_section_stays_only_under_its_own_title():
    texts = {"warnings": f"{LIVER} {DO_NOT_USE} Keep out of reach of children.", "do_not_use": DO_NOT_USE}
    assert separate_copied_sections(texts) == {
        "warnings": f"{LIVER} Keep out of reach of children.",
        "do_not_use": DO_NOT_USE,
    }


def test_near_copy_is_dropped_and_unrelated_sections_kept():
    shared = " ".join([DO_NOT_USE] * 5)  # the near-copy check compares the first 200 characters
    near_copy = shared + " (and a sentence the big section doesn't have)"
    texts = {"warnings": f"{shared} {LIVER}", "do_not_use": near_copy, "storage_and_handling": "Store at 20 to 25 C (68 to 77 F)."}
    out = separate_copied_sections(texts)
    assert "do_not_use" not in out and out["warnings"] == texts["warnings"]
    assert out["storage_and_handling"] == "Store at 20 to 25 C (68 to 77 F)."


def test_big_section_left_empty_by_cutting_is_dropped():
    assert separate_copied_sections({"warnings": DO_NOT_USE + " ", "do_not_use": DO_NOT_USE}) == {"do_not_use": DO_NOT_USE}
