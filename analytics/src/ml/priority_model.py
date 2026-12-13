"""
Priority Prediction Model.

TF-IDF + Logistic Regression pipeline for predicting ticket priority
from subject and description text.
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

PRIORITY_MAP = {
    "low": "low",
    "medium": "medium",
    "high": "high",
    "critical": "critical",
}


class PriorityClassifier:
    """Ticket priority classification using TF-IDF + Logistic Regression."""

    def __init__(self, model_dir: Path = MODEL_DIR):
        self.model_dir = Path(model_dir)
        self.model_dir.mkdir(parents=True, exist_ok=True)
        self.pipeline: Optional[Pipeline] = None
        self.priorities: List[str] = []
        self.metadata: Dict[str, Any] = {}

    def _build_pipeline(self) -> Pipeline:
        return Pipeline([
            ("tfidf", TfidfVectorizer(
                max_features=10000,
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
        priorities: List[str],
    ) -> Dict[str, Any]:
        """Train the model and return metrics."""
        self.priorities = sorted(priorities)

        X_train = self._prepare_text(train_df)
        y_train = train_df["priority"].values
        X_val = self._prepare_text(val_df)
        y_val = val_df["priority"].values

        self.pipeline = self._build_pipeline()
        self.pipeline.fit(X_train, y_train)

        y_pred = self.pipeline.predict(X_val)
        y_proba = self.pipeline.predict_proba(X_val)

        metrics = compute_priority_metrics(y_val, y_pred, y_proba, self.priorities)
        self.metadata = {
            "model_name": "tfidf_logreg_priority",
            "target": "priority",
            "priorities": self.priorities,
            "n_priorities": len(self.priorities),
            "train_samples": len(train_df),
            "val_samples": len(val_df),
            "feature_set": "tfidf(subject+description)",
            "metrics": metrics,
        }

        return metrics

    def evaluate(self, test_df: pd.DataFrame) -> Dict[str, Any]:
        """Evaluate on test set and return comprehensive metrics."""
        if self.pipeline is None:
            raise RuntimeError("Model not trained. Call train() first.")

        X_test = self._prepare_text(test_df)
        y_test = test_df["priority"].values

        y_pred = self.pipeline.predict(X_test)
        y_proba = self.pipeline.predict_proba(X_test)

        metrics = compute_priority_metrics(y_test, y_pred, y_proba, self.priorities)
        return metrics

    def predict_priority(
        self,
        subject: str,
        description: str,
        top_k: int = 4,
    ) -> Dict[str, Any]:
        """Predict priority for a single ticket.

        Returns:
            - predicted_priority: str
            - confidence: float
            - top_k: list of {priority, probability}
        """
        if self.pipeline is None:
            raise RuntimeError("Model not loaded. Call load() or train() first.")

        text = _combine_text(subject, description)
        X = [text]

        proba = self.pipeline.predict_proba(X)[0]
        classes = self.pipeline.classes_

        top_indices = np.argsort(proba)[::-1][:top_k]

        top_k_results = [
            {"priority": classes[i], "probability": float(proba[i])}
            for i in top_indices
        ]

        best_idx = top_indices[0]
        return {
            "predicted_priority": classes[best_idx],
            "confidence": float(proba[best_idx]),
            "top_k": top_k_results,
        }

    def save(self, name: str = "priority_classifier") -> Path:
        """Serialize the pipeline and metadata."""
        model_path = self.model_dir / f"{name}.pkl"
        meta_path = self.model_dir / f"{name}_metadata.json"

        with open(model_path, "wb") as f:
            pickle.dump(self.pipeline, f)

        with open(meta_path, "w") as f:
            json.dump(self.metadata, f, indent=2, default=str)

        return model_path

    def load(self, name: str = "priority_classifier") -> None:
        """Load a serialized pipeline and metadata."""
        model_path = self.model_dir / f"{name}.pkl"
        meta_path = self.model_dir / f"{name}_metadata.json"

        with open(model_path, "rb") as f:
            self.pipeline = pickle.load(f)

        with open(meta_path, "r") as f:
            self.metadata = json.load(f)

        self.priorities = self.metadata.get("priorities", [])

    @staticmethod
    def _prepare_text(df: pd.DataFrame) -> List[str]:
        return [
            _combine_text(row["subject"], row["description"])
            for _, row in df.iterrows()
        ]


def _combine_text(subject: str, description: str) -> str:
    subject = str(subject).strip() if subject else ""
    description = str(description).strip() if description else ""
    if subject and description:
        return f"{subject}. {description}"
    return subject or description


def compute_priority_metrics(
    y_true: np.ndarray,
    y_pred: np.ndarray,
    y_proba: np.ndarray,
    priorities: List[str],
) -> Dict[str, Any]:
    """Compute all required classification metrics for priority."""
    accuracy = float(accuracy_score(y_true, y_pred))
    macro_precision = float(precision_score(y_true, y_pred, average="macro", zero_division=0))
    macro_recall = float(recall_score(y_true, y_pred, average="macro", zero_division=0))
    macro_f1 = float(f1_score(y_true, y_pred, average="macro", zero_division=0))
    weighted_f1 = float(f1_score(y_true, y_pred, average="weighted", zero_division=0))

    report = classification_report(y_true, y_pred, output_dict=True, zero_division=0)
    per_class = {}
    for pri in priorities:
        if pri in report:
            per_class[pri] = {
                "precision": float(report[pri]["precision"]),
                "recall": float(report[pri]["recall"]),
                "f1-score": float(report[pri]["f1-score"]),
                "support": int(report[pri]["support"]),
            }

    cm = confusion_matrix(y_true, y_pred, labels=priorities)

    class_dist = {}
    for pri in priorities:
        class_dist[pri] = int((np.array(y_true) == pri).sum())

    return {
        "accuracy": accuracy,
        "macro_precision": macro_precision,
        "macro_recall": macro_recall,
        "macro_f1": macro_f1,
        "weighted_f1": weighted_f1,
        "per_class": per_class,
        "confusion_matrix": cm.tolist(),
        "confusion_matrix_labels": priorities,
        "class_distribution": class_dist,
        "classification_report": classification_report(y_true, y_pred, zero_division=0),
    }
