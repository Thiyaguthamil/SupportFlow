"""
Bitext Intent Classification Model.

TF-IDF + Logistic Regression baseline for customer support intent classification.
"""

import os
import json
import pickle
from pathlib import Path
from typing import Dict, Any, List, Optional, Tuple

import numpy as np
import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import Pipeline
from sklearn.metrics import (
    accuracy_score,
    precision_score,
    recall_score,
    f1_score,
    classification_report,
    confusion_matrix,
)


MODEL_DIR = Path(__file__).parent.parent.parent / "models"


class IntentClassifier:
    """Intent classification using TF-IDF + Logistic Regression."""

    def __init__(self, model_dir: Path = MODEL_DIR):
        self.model_dir = Path(model_dir)
        self.model_dir.mkdir(parents=True, exist_ok=True)
        self.pipeline: Optional[Pipeline] = None
        self.intents: List[str] = []
        self.metadata: Dict[str, Any] = {}

    def _build_pipeline(self) -> Pipeline:
        return Pipeline([
            ("tfidf", TfidfVectorizer(
                max_features=15000,
                ngram_range=(1, 2),
                min_df=2,
                max_df=0.95,
                sublinear_tf=True,
            )),
            ("clf", LogisticRegression(
                max_iter=1000,
                C=1.0,
                solver="lbfgs",
                random_state=42,
            )),
        ])

    def train(
        self,
        train_df: pd.DataFrame,
        val_df: pd.DataFrame,
        intents: List[str],
    ) -> Dict[str, Any]:
        """Train the model and return metrics."""
        self.intents = sorted(intents)

        X_train = train_df["text"].tolist()
        y_train = train_df["intent"].values
        X_val = val_df["text"].tolist()
        y_val = val_df["intent"].values

        self.pipeline = self._build_pipeline()
        self.pipeline.fit(X_train, y_train)

        y_pred = self.pipeline.predict(X_val)

        metrics = compute_intent_metrics(y_val, y_pred, self.intents)
        self.metadata = {
            "model_name": "tfidf_logreg_intent",
            "target": "intent",
            "n_intents": len(self.intents),
            "intents": self.intents,
            "train_samples": len(train_df),
            "val_samples": len(val_df),
            "feature_set": "tfidf(instruction)",
            "metrics": metrics,
        }

        return metrics

    def evaluate(self, test_df: pd.DataFrame) -> Dict[str, Any]:
        """Evaluate on test set."""
        if self.pipeline is None:
            raise RuntimeError("Model not trained. Call train() first.")

        X_test = test_df["text"].tolist()
        y_test = test_df["intent"].values

        y_pred = self.pipeline.predict(X_test)

        metrics = compute_intent_metrics(y_test, y_pred, self.intents)
        return metrics

    def predict(
        self,
        text: str,
        top_k: int = 3,
    ) -> Dict[str, Any]:
        """Predict intent for a single text.

        Returns:
            - predicted_intent: str
            - confidence: float
            - top_k: list of {intent, probability}
        """
        if self.pipeline is None:
            raise RuntimeError("Model not loaded. Call load() or train() first.")

        X = [text]
        proba = self.pipeline.predict_proba(X)[0]
        classes = self.pipeline.classes_

        top_indices = np.argsort(proba)[::-1][:top_k]
        top_k_results = [
            {"intent": classes[i], "probability": float(proba[i])}
            for i in top_indices
        ]

        best_idx = top_indices[0]
        return {
            "predicted_intent": classes[best_idx],
            "confidence": float(proba[best_idx]),
            "top_k": top_k_results,
        }

    def predict_batch(self, texts: List[str], top_k: int = 3) -> List[Dict[str, Any]]:
        """Predict intents for multiple texts."""
        return [self.predict(text, top_k) for text in texts]

    def save(self, name: str = "bitext_intent_classifier") -> Path:
        """Serialize the pipeline and metadata."""
        model_path = self.model_dir / f"{name}.pkl"
        meta_path = self.model_dir / f"{name}_metadata.json"

        with open(model_path, "wb") as f:
            pickle.dump(self.pipeline, f)

        with open(meta_path, "w") as f:
            json.dump(self.metadata, f, indent=2, default=str)

        return model_path

    def load(self, name: str = "bitext_intent_classifier") -> None:
        """Load a serialized pipeline and metadata."""
        model_path = self.model_dir / f"{name}.pkl"
        meta_path = self.model_dir / f"{name}_metadata.json"

        with open(model_path, "rb") as f:
            self.pipeline = pickle.load(f)

        with open(meta_path, "r") as f:
            self.metadata = json.load(f)

        self.intents = self.metadata.get("intents", [])


def compute_intent_metrics(
    y_true: np.ndarray,
    y_pred: np.ndarray,
    intents: List[str],
) -> Dict[str, Any]:
    """Compute all required classification metrics."""
    accuracy = float(accuracy_score(y_true, y_pred))
    macro_precision = float(precision_score(y_true, y_pred, average="macro", zero_division=0))
    macro_recall = float(recall_score(y_true, y_pred, average="macro", zero_division=0))
    macro_f1 = float(f1_score(y_true, y_pred, average="macro", zero_division=0))
    weighted_f1 = float(f1_score(y_true, y_pred, average="weighted", zero_division=0))

    report = classification_report(y_true, y_pred, output_dict=True, zero_division=0)
    per_intent = {}
    for intent in intents:
        if intent in report:
            per_intent[intent] = {
                "precision": float(report[intent]["precision"]),
                "recall": float(report[intent]["recall"]),
                "f1-score": float(report[intent]["f1-score"]),
                "support": int(report[intent]["support"]),
            }

    cm = confusion_matrix(y_true, y_pred, labels=intents)

    class_dist = {}
    for intent in intents:
        class_dist[intent] = int((np.array(y_true) == intent).sum())

    return {
        "accuracy": accuracy,
        "macro_precision": macro_precision,
        "macro_recall": macro_recall,
        "macro_f1": macro_f1,
        "weighted_f1": weighted_f1,
        "per_intent": per_intent,
        "confusion_matrix": cm.tolist(),
        "confusion_matrix_labels": intents,
        "class_distribution": class_dist,
        "classification_report": classification_report(y_true, y_pred, zero_division=0),
    }
