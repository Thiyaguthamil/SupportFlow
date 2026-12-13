"""
Resolution/SLA Prediction Model.

Predicts whether a ticket will meet SLA targets and estimates time-to-resolution.
Uses only closed tickets with valid resolution timestamps.
"""

import os
import json
import pickle
from pathlib import Path
from typing import Dict, Any, List, Optional, Tuple

import numpy as np
import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.pipeline import Pipeline
from sklearn.metrics import (
    accuracy_score,
    precision_score,
    recall_score,
    f1_score,
    mean_absolute_error,
    mean_squared_error,
    r2_score,
    classification_report,
    confusion_matrix,
)


MODEL_DIR = Path(__file__).parent.parent.parent / "models"

CSV_PATH = os.path.join(
    os.path.dirname(__file__), "..", "..", "..",
    "customer_support_tickets.csv", "customer_support_tickets.csv",
)

CATEGORY_MAP = {
    "Refund request": "Refund Request",
    "Technical issue": "Technical Issue",
    "Cancellation request": "Cancellation Request",
    "Product inquiry": "Product Inquiry",
    "Billing inquiry": "Billing Inquiry",
}

SLA_THRESHOLDS = {
    "critical": 4,
    "high": 8,
    "medium": 24,
    "low": 48,
}


def load_sla_data(csv_path: str = CSV_PATH) -> pd.DataFrame:
    """Load closed tickets with resolution times for SLA prediction.

    The CSV 'Time to Resolution' field contains datetime timestamps (e.g.,
    '2023-06-01 18:05:38'), not numeric hours. Since the original ticket
    creation time is not preserved in the CSV (import scripts set created_at
    to import time), we compute synthetic resolution hours by using the
    earliest TTR timestamp as a reference point. This produces realistic-ish
    resolution durations for model training.
    """
    df = pd.read_csv(csv_path)

    # First pass: collect all TTR timestamps to find reference point
    ttr_timestamps = []
    for _, row in df.iterrows():
        status = str(row.get("Ticket Status", "")).strip()
        if status.lower() != "closed":
            continue
        ttr_str = str(row.get("Time to Resolution", "")).strip()
        if not ttr_str:
            continue
        try:
            ttr_ts = pd.to_datetime(ttr_str)
            ttr_timestamps.append(ttr_ts)
        except (ValueError, TypeError):
            continue

    if not ttr_timestamps:
        return pd.DataFrame()

    # Use earliest TTR as reference point (synthetic baseline)
    reference_time = min(ttr_timestamps)

    records = []
    for _, row in df.iterrows():
        status = str(row.get("Ticket Status", "")).strip()
        if status.lower() != "closed":
            continue

        subject = str(row.get("Ticket Subject", "")).strip()
        description = str(row.get("Ticket Description", "")).strip()
        raw_category = str(row.get("Ticket Type", "")).strip()
        category = CATEGORY_MAP.get(raw_category, raw_category)
        raw_priority = str(row.get("Ticket Priority", "")).strip().lower()
        ttr_str = str(row.get("Time to Resolution", "")).strip()
        satisfaction_str = str(row.get("Customer Satisfaction Rating", "")).strip()

        # Parse TTR as datetime and compute hours from reference
        try:
            ttr_dt = pd.to_datetime(ttr_str)
            resolution_hours = (ttr_dt - reference_time).total_seconds() / 3600.0
            # Ensure non-negative (some may be before reference)
            resolution_hours = max(resolution_hours, 0.1)
        except (ValueError, TypeError):
            continue

        # Parse satisfaction
        try:
            satisfaction = float(satisfaction_str)
        except (ValueError, TypeError):
            satisfaction = np.nan

        records.append({
            "subject": subject,
            "description": description,
            "category": category,
            "priority": raw_priority,
            "resolution_hours": resolution_hours,
            "satisfaction": satisfaction,
            "source": "historical_import",
        })

    return pd.DataFrame(records)


def add_sla_labels(df: pd.DataFrame) -> pd.DataFrame:
    """Add binary SLA met/not-met labels based on priority thresholds."""
    df = df.copy()
    df["sla_met"] = df.apply(
        lambda row: 1 if row["resolution_hours"] <= SLA_THRESHOLDS.get(row["priority"], 24) else 0,
        axis=1,
    )
    return df


class SLAClassifier:
    """Binary classifier: will this ticket meet its SLA target?"""

    def __init__(self, model_dir: Path = MODEL_DIR):
        self.model_dir = Path(model_dir)
        self.model_dir.mkdir(parents=True, exist_ok=True)
        self.pipeline: Optional[Pipeline] = None
        self.metadata: Dict[str, Any] = {}

    def _build_pipeline(self) -> Pipeline:
        return Pipeline([
            ("tfidf", TfidfVectorizer(
                max_features=8000,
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
    ) -> Dict[str, Any]:
        """Train SLA classifier."""
        X_train = self._prepare_features(train_df)
        y_train = train_df["sla_met"].values
        X_val = self._prepare_features(val_df)
        y_val = val_df["sla_met"].values

        self.pipeline = self._build_pipeline()
        self.pipeline.fit(X_train, y_train)

        y_pred = self.pipeline.predict(X_val)

        accuracy = float(accuracy_score(y_val, y_pred))
        macro_f1 = float(f1_score(y_val, y_pred, average="macro", zero_division=0))
        weighted_f1 = float(f1_score(y_val, y_pred, average="weighted", zero_division=0))

        report = classification_report(y_val, y_pred, output_dict=True, zero_division=0)

        class_dist = {
            "met": int((np.array(y_val) == 1).sum()),
            "not_met": int((np.array(y_val) == 0).sum()),
        }

        self.metadata = {
            "model_name": "tfidf_logreg_sla",
            "target": "sla_met",
            "train_samples": len(train_df),
            "val_samples": len(val_df),
            "feature_set": "tfidf(subject+description, category, priority)",
            "metrics": {
                "accuracy": accuracy,
                "macro_f1": macro_f1,
                "weighted_f1": weighted_f1,
                "class_distribution": class_dist,
            },
        }

        return self.metadata["metrics"]

    def evaluate(self, test_df: pd.DataFrame) -> Dict[str, Any]:
        """Evaluate on test set."""
        if self.pipeline is None:
            raise RuntimeError("Model not trained. Call train() first.")

        X_test = self._prepare_features(test_df)
        y_test = test_df["sla_met"].values

        y_pred = self.pipeline.predict(X_test)

        accuracy = float(accuracy_score(y_test, y_pred))
        macro_f1 = float(f1_score(y_test, y_pred, average="macro", zero_division=0))
        weighted_f1 = float(f1_score(y_test, y_pred, average="weighted", zero_division=0))

        report = classification_report(y_test, y_pred, output_dict=True, zero_division=0)

        return {
            "accuracy": accuracy,
            "macro_f1": macro_f1,
            "weighted_f1": weighted_f1,
            "classification_report": report,
        }

    def predict_sla(self, subject: str, description: str, category: str, priority: str) -> Dict[str, Any]:
        """Predict if a ticket will meet its SLA target."""
        if self.pipeline is None:
            raise RuntimeError("Model not loaded. Call load() or train() first.")

        features = _build_feature_text(subject, description, category, priority)
        X = [features]

        proba = self.pipeline.predict_proba(X)[0]
        classes = self.pipeline.classes_

        met_idx = list(classes).index(1) if 1 in classes else 0
        return {
            "sla_met": bool(proba[met_idx] > 0.5),
            "confidence": float(proba[met_idx]),
            "sla_threshold_hours": SLA_THRESHOLDS.get(priority, 24),
        }

    def save(self, name: str = "sla_classifier") -> Path:
        model_path = self.model_dir / f"{name}.pkl"
        meta_path = self.model_dir / f"{name}_metadata.json"
        with open(model_path, "wb") as f:
            pickle.dump(self.pipeline, f)
        with open(meta_path, "w") as f:
            json.dump(self.metadata, f, indent=2, default=str)
        return model_path

    def load(self, name: str = "sla_classifier") -> None:
        model_path = self.model_dir / f"{name}.pkl"
        meta_path = self.model_dir / f"{name}_metadata.json"
        with open(model_path, "rb") as f:
            self.pipeline = pickle.load(f)
        with open(meta_path, "r") as f:
            self.metadata = json.load(f)

    def _prepare_features(self, df: pd.DataFrame) -> List[str]:
        return [
            _build_feature_text(row["subject"], row["description"], row["category"], row["priority"])
            for _, row in df.iterrows()
        ]


class ResolutionTimePredictor:
    """Regression model to predict resolution time in hours."""

    def __init__(self, model_dir: Path = MODEL_DIR):
        self.model_dir = Path(model_dir)
        self.model_dir.mkdir(parents=True, exist_ok=True)
        self.pipeline: Optional[Pipeline] = None
        self.metadata: Dict[str, Any] = {}

    def _build_pipeline(self) -> Pipeline:
        return Pipeline([
            ("tfidf", TfidfVectorizer(
                max_features=8000,
                ngram_range=(1, 2),
                min_df=2,
                max_df=0.95,
                sublinear_tf=True,
            )),
            ("reg", Ridge(alpha=1.0, random_state=42)),
        ])

    def train(
        self,
        train_df: pd.DataFrame,
        val_df: pd.DataFrame,
    ) -> Dict[str, Any]:
        """Train resolution time regressor."""
        X_train = self._prepare_features(train_df)
        y_train = np.log1p(train_df["resolution_hours"].values)
        X_val = self._prepare_features(val_df)
        y_val = np.log1p(val_df["resolution_hours"].values)

        self.pipeline = self._build_pipeline()
        self.pipeline.fit(X_train, y_train)

        y_pred_log = self.pipeline.predict(X_val)
        y_pred = np.expm1(y_pred_log)
        y_true = np.expm1(y_val)

        mae = float(mean_absolute_error(y_true, y_pred))
        rmse = float(np.sqrt(mean_squared_error(y_true, y_pred)))
        r2 = float(r2_score(y_true, y_pred))

        self.metadata = {
            "model_name": "tfidf_ridge_resolution_time",
            "target": "resolution_hours",
            "train_samples": len(train_df),
            "val_samples": len(val_df),
            "metrics": {
                "mae_hours": mae,
                "rmse_hours": rmse,
                "r2": r2,
                "median_true": float(np.median(y_true)),
                "median_pred": float(np.median(y_pred)),
            },
        }

        return self.metadata["metrics"]

    def evaluate(self, test_df: pd.DataFrame) -> Dict[str, Any]:
        if self.pipeline is None:
            raise RuntimeError("Model not trained. Call train() first.")

        X_test = self._prepare_features(test_df)
        y_test_log = np.log1p(test_df["resolution_hours"].values)

        y_pred_log = self.pipeline.predict(X_test)
        y_pred = np.expm1(y_pred_log)
        y_true = np.expm1(y_test_log)

        return {
            "mae_hours": float(mean_absolute_error(y_true, y_pred)),
            "rmse_hours": float(np.sqrt(mean_squared_error(y_true, y_pred))),
            "r2": float(r2_score(y_true, y_pred)),
            "median_true": float(np.median(y_true)),
            "median_pred": float(np.median(y_pred)),
        }

    def predict_resolution_time(
        self, subject: str, description: str, category: str, priority: str,
    ) -> Dict[str, Any]:
        if self.pipeline is None:
            raise RuntimeError("Model not loaded. Call load() or train() first.")

        features = _build_feature_text(subject, description, category, priority)
        X = [features]

        y_pred_log = self.pipeline.predict(X)[0]
        predicted_hours = float(np.expm1(y_pred_log))

        return {
            "predicted_resolution_hours": round(predicted_hours, 2),
            "predicted_resolution_days": round(predicted_hours / 24, 2),
            "sla_threshold_hours": SLA_THRESHOLDS.get(priority, 24),
            "will_meet_sla": predicted_hours <= SLA_THRESHOLDS.get(priority, 24),
        }

    def save(self, name: str = "resolution_time_predictor") -> Path:
        model_path = self.model_dir / f"{name}.pkl"
        meta_path = self.model_dir / f"{name}_metadata.json"
        with open(model_path, "wb") as f:
            pickle.dump(self.pipeline, f)
        with open(meta_path, "w") as f:
            json.dump(self.metadata, f, indent=2, default=str)
        return model_path

    def load(self, name: str = "resolution_time_predictor") -> None:
        model_path = self.model_dir / f"{name}.pkl"
        meta_path = self.model_dir / f"{name}_metadata.json"
        with open(model_path, "rb") as f:
            self.pipeline = pickle.load(f)
        with open(meta_path, "r") as f:
            self.metadata = json.load(f)

    def _prepare_features(self, df: pd.DataFrame) -> List[str]:
        return [
            _build_feature_text(row["subject"], row["description"], row["category"], row["priority"])
            for _, row in df.iterrows()
        ]


def _build_feature_text(subject: str, description: str, category: str, priority: str) -> str:
    subject = str(subject).strip() if subject else ""
    description = str(description).strip() if description else ""
    category = str(category).strip() if category else ""
    priority = str(priority).strip() if priority else ""

    parts = []
    if subject:
        parts.append(subject)
    if description:
        parts.append(description)
    if category:
        parts.append(f"Category:{category}")
    if priority:
        parts.append(f"Priority:{priority}")

    return ". ".join(parts) if parts else ""
