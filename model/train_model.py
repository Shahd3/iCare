"""Trains the symptom -> disease classifier used by /predict.

    cd model && python train_model.py

About the accuracy number: dataset.csv has 4,920 rows but only ~300 unique
symptom combinations; the rest are copies. A plain random split puts copies
of the same row in both train and test, so it reports ~100% no matter what.
This script removes duplicates before splitting, so the number it prints
reflects rows the model has never seen. Expect it to be lower, and treat it
as a classroom dataset, not clinical evidence.
"""

from pathlib import Path

import joblib
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.model_selection import train_test_split

HERE = Path(__file__).resolve().parent


def normalize_token(s) -> str:
    """" dischromic _patches" -> "dischromic_patches"."""
    if not isinstance(s, str):
        return ""
    s = s.strip().lower().replace(" ", "_")
    while "__" in s:
        s = s.replace("__", "_")
    return s


def load_features(csv_path: Path):
    df = pd.read_csv(csv_path)
    sym_cols = [c for c in df.columns if c.lower().startswith("symptom_")]
    for c in sym_cols:
        df[c] = df[c].apply(normalize_token)

    all_symptoms = sorted({v for c in sym_cols for v in df[c] if v})
    features = pd.DataFrame(0, index=df.index, columns=all_symptoms)
    for c in sym_cols:
        for idx, val in df[c].items():
            if val:
                features.at[idx, val] = 1

    data = features.assign(Disease=df["Disease"].str.strip())
    before = len(data)
    data = data.drop_duplicates().reset_index(drop=True)
    print(f"Rows: {before}, unique: {len(data)}, diseases: {data['Disease'].nunique()}")
    return data[all_symptoms], data["Disease"], all_symptoms


def main():
    X, y, symptoms = load_features(HERE / "dataset.csv")

    X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)
    clf = RandomForestClassifier(n_estimators=100, random_state=42)
    clf.fit(X_train, y_train)
    print(f"Accuracy on unseen symptom combinations: {clf.score(X_test, y_test):.3f}")

    # Ship a model trained on everything we have.
    clf.fit(X, y)
    joblib.dump(clf, HERE / "disease_model.pkl")
    joblib.dump(symptoms, HERE / "symptom_features.pkl")
    print("Saved disease_model.pkl and symptom_features.pkl")


if __name__ == "__main__":
    main()
