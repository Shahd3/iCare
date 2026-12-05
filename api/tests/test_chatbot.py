from routers.chatbot_routes import pretty_label


def test_health(client):
    assert client.get("/health").json() == {"status": "ok"}


def test_symptoms_are_listed_with_readable_labels(client):
    body = client.get("/symptoms").json()
    tokens = {s["token"] for s in body["symptoms"]}
    labels = [s["label"] for s in body["symptoms"]]
    assert "itching" in tokens
    assert labels == sorted(labels)
    assert all("_" not in label for label in labels)


def test_predict_returns_top_three_with_probabilities(client):
    body = client.post("/predict", json={"symptoms": ["itching", "skin_rash", "nodal_skin_eruptions"]}).json()
    assert 1 <= len(body["top"]) <= 3
    probs = [t["prob"] for t in body["top"]]
    assert probs == sorted(probs, reverse=True)
    assert all(0.0 <= p <= 1.0 for p in probs)
    assert "not a diagnosis" in body["message"] or "not confident" in body["message"]


def test_predict_is_case_and_space_insensitive(client):
    a = client.post("/predict", json={"symptoms": ["itching"]}).json()
    b = client.post("/predict", json={"symptoms": ["  ITCHING "]}).json()
    assert a == b


def test_unknown_symptoms_are_reported_not_guessed(client):
    body = client.post("/predict", json={"symptoms": ["made_up_symptom"]}).json()
    assert body["top"] == []
    assert body["low_confidence"] is True


def test_too_many_symptoms_is_rejected(client):
    assert client.post("/predict", json={"symptoms": ["x"] * 41}).status_code == 422


def test_pretty_label():
    assert pretty_label("skin_rash") == "Skin Rash"
    assert pretty_label("  high_fever ") == "High Fever"
