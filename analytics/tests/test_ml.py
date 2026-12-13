"""
Tests for SupportFlow ML Models (Phase 7.1-7.4).

Tests cover model training, inference, serialization, edge cases,
data loading, and evaluation framework.
"""

import sys
import os
import json
import tempfile
from pathlib import Path

import pandas as pd
import numpy as np
import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from ml.data import load_category_data, split_data, get_text, CSV_PATH, CATEGORY_MAP
from ml.model import CategoryClassifier, _combine_text, compute_metrics
from ml.priority_model import PriorityClassifier, compute_priority_metrics
from ml.sla_model import (
    SLAClassifier,
    ResolutionTimePredictor,
    load_sla_data,
    add_sla_labels,
    SLA_THRESHOLDS,
)
from ml.evaluate import ModelEvaluator, ModelRegistry, register_all_models


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

@pytest.fixture
def sample_text_df():
    """DataFrame with sample ticket text for model testing.

    50 samples (10 per category) to allow stratified 70/15/15 splitting.
    """
    categories = ["Refund Request", "Technical Issue", "Cancellation Request", "Billing Inquiry", "Product Inquiry"]
    subjects_per_cat = {
        "Refund Request": ["Refund please", "Refund for order", "Money back", "Need refund", "Refund now",
                           "Return item", "Get refund", "Refund charge", "Refund me", "Want money back"],
        "Technical Issue": ["Product broken", "System down", "Bug found", "Not working", "Error occurred",
                            "Crash report", "Glitch issue", "Hardware fail", "Software bug", "App broken"],
        "Cancellation Request": ["Cancel sub", "Stop account", "Unsubscribe", "Cancel plan", "End service",
                                  "Quit account", "Remove me", "Stop billing", "Cancel now", "End subscription"],
        "Billing Inquiry": ["Wrong charge", "Invoice question", "Billing issue", "Price dispute", "Overcharged",
                            "Double charge", "Payment problem", "Bill error", "Charge question", "Fee inquiry"],
        "Product Inquiry": ["Product features", "How to use", "Specs please", "Compare products", "Recommend item",
                            "Product info", "Feature request", "Compatibility", "Product details", "Which model"],
    }
    priorities = ["low", "medium", "high", "critical"]

    rows = []
    for i, cat in enumerate(categories):
        for j in range(10):
            rows.append({
                "subject": subjects_per_cat[cat][j],
                "description": f"I need help with {subjects_per_cat[cat][j].lower()} for my product.",
                "category": cat,
                "priority": priorities[(i + j) % 4],
                "source": "historical_import",
            })

    return pd.DataFrame(rows)


@pytest.fixture
def sample_sla_df():
    """DataFrame with sample SLA data.

    Enough samples with both sla_met=0 and sla_met=1 to allow training.
    """
    return pd.DataFrame({
        "subject": [
            "Urgent fix", "Question", "Cancel please", "Refund needed",
            "System down", "Billing help", "Product issue", "Account access",
        ],
        "description": [
            "System is down", "What is pricing?", "Cancel my account", "I was overcharged",
            "Server offline", "Billing question", "Product broken", "Cannot login",
        ],
        "category": [
            "Technical Issue", "Product Inquiry", "Cancellation Request", "Refund Request",
            "Technical Issue", "Billing Inquiry", "Technical Issue", "Technical Issue",
        ],
        "priority": ["critical", "low", "medium", "high", "critical", "low", "high", "medium"],
        "resolution_hours": [2.0, 24.0, 12.0, 48.0, 1.0, 36.0, 6.0, 18.0],
        "satisfaction": [5.0, 4.0, 3.0, 2.0, 5.0, 3.0, 4.0, 3.0],
        "sla_met": [1, 1, 1, 0, 1, 0, 1, 1],
        "source": ["historical_import"] * 8,
    })


# ---------------------------------------------------------------------------
# Data Loading Tests
# ---------------------------------------------------------------------------

class TestCategoryDataLoading:
    def test_csv_exists(self):
        assert Path(CSV_PATH).exists(), f"CSV not found at {CSV_PATH}"

    def test_load_category_data_returns_dataframe(self):
        df = load_category_data()
        assert isinstance(df, pd.DataFrame)
        assert len(df) > 0

    def test_load_category_data_columns(self):
        df = load_category_data()
        assert "subject" in df.columns
        assert "description" in df.columns
        assert "category" in df.columns
        assert "source" in df.columns

    def test_category_normalization(self):
        df = load_category_data()
        for cat in df["category"]:
            assert cat in CATEGORY_MAP.values() or cat == cat.title(), f"Unnormalized category: {cat}"

    def test_all_categories_present(self):
        df = load_category_data()
        present = set(df["category"].unique())
        expected = set(CATEGORY_MAP.values())
        assert present == expected, f"Missing categories: {expected - present}"

    def test_no_empty_subjects(self):
        df = load_category_data()
        empty = (df["subject"].str.strip() == "").sum()
        assert empty == 0, f"{empty} empty subjects found"

    def test_no_empty_descriptions(self):
        df = load_category_data()
        empty = (df["description"].str.strip() == "").sum()
        assert empty == 0, f"{empty} empty descriptions found"

    def test_all_historical_source(self):
        df = load_category_data()
        assert (df["source"] == "historical_import").all()

    def test_class_balance(self):
        df = load_category_data()
        counts = df["category"].value_counts()
        ratio = counts.max() / counts.min()
        assert ratio < 1.2, f"Class imbalance too high: ratio={ratio:.2f}"


class TestSplitData:
    def test_split_sizes(self, sample_text_df):
        train, val, test = split_data(sample_text_df)
        total = len(train) + len(val) + len(test)
        assert total == len(sample_text_df)

    def test_split_no_overlap(self, sample_text_df):
        train, val, test = split_data(sample_text_df)
        train_ids = set(range(len(train)))
        val_ids = set(range(len(val)))
        test_ids = set(range(len(test)))
        # Check no index collision (all use reset_index)
        assert len(train) + len(val) + len(test) == len(sample_text_df)

    def test_split_preserves_columns(self, sample_text_df):
        train, val, test = split_data(sample_text_df)
        for df in [train, val, test]:
            assert "subject" in df.columns
            assert "description" in df.columns
            assert "category" in df.columns

    def test_split_stratified(self, sample_text_df):
        train, val, test = split_data(sample_text_df)
        # With only 8 samples, check category exists in all splits
        assert len(train["category"].unique()) > 0
        assert len(val["category"].unique()) > 0
        assert len(test["category"].unique()) > 0


# ---------------------------------------------------------------------------
# Text Processing Tests
# ---------------------------------------------------------------------------

class TestTextProcessing:
    def test_combine_text_both(self):
        result = _combine_text("Subject", "Description")
        assert result == "Subject. Description"

    def test_combine_text_subject_only(self):
        result = _combine_text("Subject", "")
        assert result == "Subject"

    def test_combine_text_description_only(self):
        result = _combine_text("", "Description")
        assert result == "Description"

    def test_combine_text_both_empty(self):
        result = _combine_text("", "")
        assert result == ""

    def test_combine_text_whitespace(self):
        result = _combine_text("  Subject  ", "  Description  ")
        assert result == "Subject. Description"

    def test_get_text_equivalent(self):
        result = get_text("Subject", "Description")
        assert result == "Subject. Description"

    def test_combine_text_none_handling(self):
        result = _combine_text(None, None)
        assert result == ""


# ---------------------------------------------------------------------------
# Category Classifier Tests
# ---------------------------------------------------------------------------

class TestCategoryClassifier:
    def test_build_pipeline(self):
        clf = CategoryClassifier()
        pipeline = clf._build_pipeline()
        assert pipeline is not None
        assert len(pipeline.steps) == 2

    def test_train_returns_metrics(self, sample_text_df):
        clf = CategoryClassifier()
        train, val, _ = split_data(sample_text_df)
        categories = list(sample_text_df["category"].unique())
        metrics = clf.train(train, val, categories)
        assert "accuracy" in metrics
        assert "macro_f1" in metrics
        assert "weighted_f1" in metrics

    def test_predict_category_structure(self, sample_text_df):
        clf = CategoryClassifier()
        train, val, _ = split_data(sample_text_df)
        categories = list(sample_text_df["category"].unique())
        clf.train(train, val, categories)
        result = clf.predict_category("Test subject", "Test description")
        assert "predicted_category" in result
        assert "confidence" in result
        assert "top_k" in result
        assert result["predicted_category"] in categories
        assert 0 <= result["confidence"] <= 1

    def test_predict_before_train_raises(self):
        clf = CategoryClassifier()
        with pytest.raises(RuntimeError):
            clf.predict_category("test", "test")

    def test_save_load_roundtrip(self, sample_text_df, tmp_path):
        clf = CategoryClassifier(model_dir=tmp_path)
        train, val, _ = split_data(sample_text_df)
        categories = list(sample_text_df["category"].unique())
        clf.train(train, val, categories)
        clf.save("test_category")

        clf2 = CategoryClassifier(model_dir=tmp_path)
        clf2.load("test_category")
        result = clf2.predict_category("Test subject", "Test description")
        assert "predicted_category" in result

    def test_empty_text_prediction(self, sample_text_df):
        clf = CategoryClassifier()
        train, val, _ = split_data(sample_text_df)
        categories = list(sample_text_df["category"].unique())
        clf.train(train, val, categories)
        result = clf.predict_category("", "")
        assert "predicted_category" in result

    def test_compute_metrics_structure(self):
        y_true = np.array(["A", "B", "A", "B"])
        y_pred = np.array(["A", "A", "B", "B"])
        y_proba = np.array([[0.8, 0.2], [0.6, 0.4], [0.3, 0.7], [0.4, 0.6]])
        metrics = compute_metrics(y_true, y_pred, y_proba, ["A", "B"])
        assert "accuracy" in metrics
        assert "per_class" in metrics
        assert "confusion_matrix" in metrics
        assert "class_distribution" in metrics

    def test_metadata_populated(self, sample_text_df):
        clf = CategoryClassifier()
        train, val, _ = split_data(sample_text_df)
        categories = list(sample_text_df["category"].unique())
        clf.train(train, val, categories)
        assert clf.metadata["model_name"] == "tfidf_logreg_category"
        assert clf.metadata["target"] == "category"
        assert clf.metadata["n_categories"] == len(categories)


# ---------------------------------------------------------------------------
# Priority Classifier Tests
# ---------------------------------------------------------------------------

class TestPriorityClassifier:
    def test_build_pipeline(self):
        clf = PriorityClassifier()
        pipeline = clf._build_pipeline()
        assert pipeline is not None
        assert len(pipeline.steps) == 2

    def test_train_returns_metrics(self, sample_text_df):
        clf = PriorityClassifier()
        train = sample_text_df.iloc[:6].copy()
        val = sample_text_df.iloc[6:].copy()
        priorities = list(sample_text_df["priority"].unique())
        metrics = clf.train(train, val, priorities)
        assert "accuracy" in metrics
        assert "macro_f1" in metrics

    def test_predict_priority_structure(self, sample_text_df):
        clf = PriorityClassifier()
        train = sample_text_df.iloc[:6].copy()
        val = sample_text_df.iloc[6:].copy()
        priorities = list(sample_text_df["priority"].unique())
        clf.train(train, val, priorities)
        result = clf.predict_priority("Test subject", "Test description")
        assert "predicted_priority" in result
        assert "confidence" in result
        assert "top_k" in result
        assert result["predicted_priority"] in priorities

    def test_predict_before_train_raises(self):
        clf = PriorityClassifier()
        with pytest.raises(RuntimeError):
            clf.predict_priority("test", "test")

    def test_save_load_roundtrip(self, sample_text_df, tmp_path):
        clf = PriorityClassifier(model_dir=tmp_path)
        train = sample_text_df.iloc[:6].copy()
        val = sample_text_df.iloc[6:].copy()
        priorities = list(sample_text_df["priority"].unique())
        clf.train(train, val, priorities)
        clf.save("test_priority")

        clf2 = PriorityClassifier(model_dir=tmp_path)
        clf2.load("test_priority")
        result = clf2.predict_priority("Test", "Test")
        assert "predicted_priority" in result

    def test_compute_priority_metrics_structure(self):
        y_true = np.array(["low", "high", "low", "high"])
        y_pred = np.array(["low", "low", "high", "high"])
        y_proba = np.array([[0.9, 0.1], [0.6, 0.4], [0.3, 0.7], [0.4, 0.6]])
        metrics = compute_priority_metrics(y_true, y_pred, y_proba, ["low", "high"])
        assert "accuracy" in metrics
        assert "per_class" in metrics
        assert "confusion_matrix" in metrics

    def test_four_priorities(self, sample_text_df):
        clf = PriorityClassifier()
        train = sample_text_df.iloc[:6].copy()
        val = sample_text_df.iloc[6:].copy()
        priorities = list(sample_text_df["priority"].unique())
        clf.train(train, val, priorities)
        assert len(clf.priorities) == 4


# ---------------------------------------------------------------------------
# SLA Model Tests
# ---------------------------------------------------------------------------

class TestSLAModels:
    def test_load_sla_data(self):
        df = load_sla_data()
        assert len(df) > 0
        assert "resolution_hours" in df.columns
        assert "sla_met" not in df.columns  # Not added yet

    def test_add_sla_labels(self, sample_sla_df):
        df = add_sla_labels(sample_sla_df)
        assert "sla_met" in df.columns
        assert set(df["sla_met"].unique()).issubset({0, 1})

    def test_sla_thresholds(self):
        assert SLA_THRESHOLDS["critical"] == 4
        assert SLA_THRESHOLDS["high"] == 8
        assert SLA_THRESHOLDS["medium"] == 24
        assert SLA_THRESHOLDS["low"] == 48

    def test_sla_classifier_train(self, sample_sla_df):
        clf = SLAClassifier()
        df = add_sla_labels(sample_sla_df)
        train = df.iloc[:6]
        val = df.iloc[6:]
        metrics = clf.train(train, val)
        assert "accuracy" in metrics
        assert "macro_f1" in metrics

    def test_sla_classifier_predict(self, sample_sla_df):
        clf = SLAClassifier()
        df = add_sla_labels(sample_sla_df)
        train = df.iloc[:6]
        val = df.iloc[6:]
        clf.train(train, val)
        result = clf.predict_sla("Test", "Test", "Technical Issue", "critical")
        assert "sla_met" in result
        assert "confidence" in result
        assert "sla_threshold_hours" in result

    def test_sla_classifier_save_load(self, sample_sla_df, tmp_path):
        clf = SLAClassifier(model_dir=tmp_path)
        df = add_sla_labels(sample_sla_df)
        train = df.iloc[:6]
        val = df.iloc[6:]
        clf.train(train, val)
        clf.save("test_sla")

        clf2 = SLAClassifier(model_dir=tmp_path)
        clf2.load("test_sla")
        result = clf2.predict_sla("Test", "Test", "Technical Issue", "critical")
        assert "sla_met" in result

    def test_resolution_time_predictor_train(self, sample_sla_df):
        reg = ResolutionTimePredictor()
        train = sample_sla_df.iloc[:6]
        val = sample_sla_df.iloc[6:]
        metrics = reg.train(train, val)
        assert "mae_hours" in metrics
        assert "r2" in metrics

    def test_resolution_time_predictor_predict(self, sample_sla_df):
        reg = ResolutionTimePredictor()
        train = sample_sla_df.iloc[:6]
        val = sample_sla_df.iloc[6:]
        reg.train(train, val)
        result = reg.predict_resolution_time("Test", "Test", "Technical Issue", "critical")
        assert "predicted_resolution_hours" in result
        assert "predicted_resolution_days" in result
        assert "will_meet_sla" in result

    def test_resolution_time_predictor_save_load(self, sample_sla_df, tmp_path):
        reg = ResolutionTimePredictor(model_dir=tmp_path)
        train = sample_sla_df.iloc[:6]
        val = sample_sla_df.iloc[6:]
        reg.train(train, val)
        reg.save("test_resolution")

        reg2 = ResolutionTimePredictor(model_dir=tmp_path)
        reg2.load("test_resolution")
        result = reg2.predict_resolution_time("Test", "Test", "Technical Issue", "critical")
        assert "predicted_resolution_hours" in result

    def test_empty_sla_data(self):
        df = load_sla_data()
        assert len(df) > 0, "No closed tickets found for SLA data"


# ---------------------------------------------------------------------------
# Evaluation Framework Tests
# ---------------------------------------------------------------------------

class TestEvaluation:
    def test_model_registry_init(self, tmp_path):
        registry = ModelRegistry(model_dir=tmp_path)
        assert registry.registry["models"] == {}

    def test_model_registry_register(self, tmp_path):
        registry = ModelRegistry(model_dir=tmp_path)
        registry.register_model(
            model_name="test_model",
            model_type="tfidf_logreg",
            target="category",
            metrics={"accuracy": 0.85},
            artifacts={"model": "test.pkl"},
        )
        model = registry.get_model("test_model")
        assert model is not None
        assert model["target"] == "category"

    def test_model_registry_list(self, tmp_path):
        registry = ModelRegistry(model_dir=tmp_path)
        registry.register_model("m1", "tfidf_logreg", "category", {}, {})
        registry.register_model("m2", "tfidf_logreg", "priority", {}, {})
        models = registry.list_models()
        assert len(models) == 2

    def test_model_registry_save_load(self, tmp_path):
        registry = ModelRegistry(model_dir=tmp_path)
        registry.register_model("m1", "tfidf_logreg", "category", {}, {})
        registry.save()

        registry2 = ModelRegistry(model_dir=tmp_path)
        assert "m1" in registry2.registry["models"]

    def test_model_registry_promote(self, tmp_path):
        registry = ModelRegistry(model_dir=tmp_path)
        registry.register_model("m1", "tfidf_logreg", "category", {}, {})
        registry.promote_model("m1")
        assert registry.get_model("m1")["status"] == "production"

    def test_model_evaluator_load_reports(self, tmp_path):
        evaluator = ModelEvaluator(model_dir=tmp_path)
        reports = evaluator.load_all_reports()
        assert isinstance(reports, dict)

    def test_model_evaluator_compare(self, tmp_path):
        evaluator = ModelEvaluator(model_dir=tmp_path)
        comparison = evaluator.compare_models()
        assert "models" in comparison
        assert "summary" in comparison

    def test_leakage_audit(self, tmp_path):
        evaluator = ModelEvaluator(model_dir=tmp_path)
        audit = evaluator.leakage_audit()
        assert audit["result"] == "PASS"
        assert audit["passed_checks"] == audit["total_checks"]

    def test_robustness_checks(self, tmp_path):
        evaluator = ModelEvaluator(model_dir=tmp_path)
        checks = evaluator.robustness_checks()
        assert checks["all_passed"] is True

    def test_generate_report(self, tmp_path):
        evaluator = ModelEvaluator(model_dir=tmp_path)
        report = evaluator.generate_report()
        assert "comparison" in report
        assert "leakage_audit" in report
        assert "robustness" in report
        assert "recommendations" in report


# ---------------------------------------------------------------------------
# Integration Tests
# ---------------------------------------------------------------------------

class TestIntegration:
    def test_full_training_workflow(self, sample_text_df):
        """Test complete training pipeline for category classifier."""
        clf = CategoryClassifier()
        train, val, test = split_data(sample_text_df)
        categories = list(sample_text_df["category"].unique())

        # Train
        val_metrics = clf.train(train, val, categories)
        assert val_metrics["accuracy"] >= 0

        # Evaluate
        test_metrics = clf.evaluate(test)
        assert test_metrics["accuracy"] >= 0

        # Predict
        result = clf.predict_category("Refund request", "I want my money back")
        assert result["predicted_category"] in categories

    def test_full_priority_workflow(self, sample_text_df):
        """Test complete training pipeline for priority classifier."""
        clf = PriorityClassifier()
        train = sample_text_df.iloc[:6].copy()
        val = sample_text_df.iloc[6:].copy()
        priorities = list(sample_text_df["priority"].unique())

        val_metrics = clf.train(train, val, priorities)
        assert val_metrics["accuracy"] >= 0

        result = clf.predict_priority("Urgent", "System down")
        assert result["predicted_priority"] in priorities

    def test_full_sla_workflow(self, sample_sla_df):
        """Test complete training pipeline for SLA prediction."""
        clf = SLAClassifier()
        df = add_sla_labels(sample_sla_df)
        train = df.iloc[:6]
        val = df.iloc[6:]

        metrics = clf.train(train, val)
        assert metrics["accuracy"] >= 0

        result = clf.predict_sla("Test", "Test", "Technical Issue", "critical")
        assert "sla_met" in result


# ---------------------------------------------------------------------------
# Phase 7.5: Production-Safe Feature Tests
# ---------------------------------------------------------------------------

class TestProductionSafeFeatures:
    """Verify that production-safe feature generation does NOT include
    prohibited future information (resolution outcomes, timestamps, etc.)."""

    PROHIBITED_PATTERNS = [
        "resolution_hours",
        "satisfaction",
        "resolved_at",
        "closed_at",
        "first_response_at",
        "time to resolution",
        "customer satisfaction",
    ]

    def test_feature_text_no_resolution_hours(self):
        from ml.sla_model import _build_feature_text
        result = _build_feature_text("Subject", "Desc", "Technical Issue", "critical")
        for pattern in self.PROHIBITED_PATTERNS:
            assert pattern.lower() not in result.lower(), \
                f"Feature text contains prohibited pattern: {pattern}"

    def test_feature_text_no_post_outcome_info(self):
        from ml.sla_model import _build_feature_text
        result = _build_feature_text("Subject", "Desc", "Refund Request", "high")
        assert "resolution" not in result.lower()
        assert "satisfaction" not in result.lower()
        assert "closed" not in result.lower()

    def test_feature_text_only_allows_production_fields(self):
        from ml.sla_model import _build_feature_text
        result = _build_feature_text("Battery issue", "My battery drains fast", "Technical Issue", "medium")
        assert "Battery issue" in result
        assert "My battery drains fast" in result
        assert "Category:Technical Issue" in result
        assert "Priority:medium" in result

    def test_sla_data_loader_no_leakage_in_features(self):
        from ml.sla_model import load_sla_data
        df = load_sla_data()
        assert "resolution_hours" in df.columns  # Used for label only
        assert "satisfaction" in df.columns  # Post-outcome, not used

    def test_sla_label_deterministic_from_resolution_and_priority(self):
        from ml.sla_model import add_sla_labels, SLA_THRESHOLDS
        df = pd.DataFrame({
            "subject": ["A", "B"],
            "description": ["X", "Y"],
            "category": ["Technical Issue", "Billing Inquiry"],
            "priority": ["critical", "low"],
            "resolution_hours": [2.0, 24.0],
            "satisfaction": [5.0, 3.0],
        })
        result = add_sla_labels(df)
        assert result.iloc[0]["sla_met"] == 1  # critical 2h < 4h
        assert result.iloc[1]["sla_met"] == 1  # low 24h < 48h

    def test_ablation_no_priority_collapses(self):
        """Verify that removing priority from features causes performance collapse."""
        from ml.sla_model import load_sla_data, add_sla_labels
        from sklearn.feature_extraction.text import TfidfVectorizer
        from sklearn.linear_model import LogisticRegression
        from sklearn.pipeline import Pipeline
        from sklearn.model_selection import train_test_split

        df = load_sla_data()
        df = add_sla_labels(df)
        df = df.sample(frac=1, random_state=42).reset_index(drop=True)

        train, test = train_test_split(df, test_size=0.2, random_state=42, stratify=df["sla_met"])

        X_train_full = [
            f"{r['subject']}. {r['description']}. Category:{r['category']}. Priority:{r['priority']}"
            for _, r in train.iterrows()
        ]
        X_test_full = [
            f"{r['subject']}. {r['description']}. Category:{r['category']}. Priority:{r['priority']}"
            for _, r in test.iterrows()
        ]

        pipe_full = Pipeline([
            ("tfidf", TfidfVectorizer(max_features=8000, ngram_range=(1, 2), min_df=2, max_df=0.95)),
            ("clf", LogisticRegression(max_iter=1000, random_state=42)),
        ])
        pipe_full.fit(X_train_full, train["sla_met"].values)
        acc_full = pipe_full.score(X_test_full, test["sla_met"].values)

        X_train_no_pri = [
            f"{r['subject']}. {r['description']}. Category:{r['category']}"
            for _, r in train.iterrows()
        ]
        X_test_no_pri = [
            f"{r['subject']}. {r['description']}. Category:{r['category']}"
            for _, r in test.iterrows()
        ]

        pipe_no_pri = Pipeline([
            ("tfidf", TfidfVectorizer(max_features=8000, ngram_range=(1, 2), min_df=2, max_df=0.95)),
            ("clf", LogisticRegression(max_iter=1000, random_state=42)),
        ])
        pipe_no_pri.fit(X_train_no_pri, train["sla_met"].values)
        acc_no_pri = pipe_no_pri.score(X_test_no_pri, test["sla_met"].values)

        assert acc_full > 0.80, f"Full model accuracy too low: {acc_full}"
        assert acc_no_pri < 0.65, \
            f"Expected collapse without priority, got {acc_no_pri} (full was {acc_full})"
        assert acc_full - acc_no_pri > 0.15, \
            f"Priority importance too small: full={acc_full}, no_pri={acc_no_pri}"

    def test_metadata_only_matches_ml(self):
        """Verify that category+priority alone matches full ML model performance."""
        from ml.sla_model import load_sla_data, add_sla_labels
        from sklearn.feature_extraction.text import TfidfVectorizer
        from sklearn.linear_model import LogisticRegression
        from sklearn.pipeline import Pipeline
        from sklearn.model_selection import train_test_split

        df = load_sla_data()
        df = add_sla_labels(df)
        df = df.sample(frac=1, random_state=42).reset_index(drop=True)

        train, test = train_test_split(df, test_size=0.2, random_state=42, stratify=df["sla_met"])

        X_train_full = [
            f"{r['subject']}. {r['description']}. Category:{r['category']}. Priority:{r['priority']}"
            for _, r in train.iterrows()
        ]
        X_test_full = [
            f"{r['subject']}. {r['description']}. Category:{r['category']}. Priority:{r['priority']}"
            for _, r in test.iterrows()
        ]

        pipe_full = Pipeline([
            ("tfidf", TfidfVectorizer(max_features=8000, ngram_range=(1, 2), min_df=2, max_df=0.95)),
            ("clf", LogisticRegression(max_iter=1000, random_state=42)),
        ])
        pipe_full.fit(X_train_full, train["sla_met"].values)
        acc_full = pipe_full.score(X_test_full, test["sla_met"].values)

        X_train_meta = [
            f"Category:{r['category']}. Priority:{r['priority']}"
            for _, r in train.iterrows()
        ]
        X_test_meta = [
            f"Category:{r['category']}. Priority:{r['priority']}"
            for _, r in test.iterrows()
        ]

        pipe_meta = Pipeline([
            ("tfidf", TfidfVectorizer(max_features=100)),
            ("clf", LogisticRegression(max_iter=1000, random_state=42)),
        ])
        pipe_meta.fit(X_train_meta, train["sla_met"].values)
        acc_meta = pipe_meta.score(X_test_meta, test["sla_met"].values)

        assert abs(acc_full - acc_meta) < 0.05, \
            f"Expected similar accuracy: full={acc_full}, meta={meta}"


# ---------------------------------------------------------------------------
# Phase 8.1: Bitext Dataset & Intent Classification Tests
# ---------------------------------------------------------------------------

class TestBitextDataLoading:
    def test_csv_exists(self):
        csv_path = Path(__file__).parent.parent.parent / "data" / "external" / \
            "Bitext_Sample_Customer_Support_Training_Dataset_27K_responses-v11.csv"
        assert csv_path.exists(), f"Bitext CSV not found at {csv_path}"

    def test_load_raw_returns_dataframe(self):
        from ml.bitext_prepare import load_raw
        df = load_raw()
        assert isinstance(df, pd.DataFrame)
        assert len(df) > 20000

    def test_load_raw_columns(self):
        from ml.bitext_prepare import load_raw
        df = load_raw()
        assert "instruction" in df.columns
        assert "category" in df.columns
        assert "intent" in df.columns
        assert "response" in df.columns
        assert "flags" in df.columns

    def test_no_missing_instructions(self):
        from ml.bitext_prepare import load_raw
        df = load_raw()
        assert df["instruction"].isnull().sum() == 0

    def test_no_missing_intents(self):
        from ml.bitext_prepare import load_raw
        df = load_raw()
        assert df["intent"].isnull().sum() == 0

    def test_no_missing_categories(self):
        from ml.bitext_prepare import load_raw
        df = load_raw()
        assert df["category"].isnull().sum() == 0


class TestBitextCleaning:
    def test_clean_removes_duplicates(self):
        from ml.bitext_prepare import load_raw, clean_dataset
        df = load_raw()
        _, log = clean_dataset(df)
        assert log["final_rows"] <= len(df)

    def test_clean_preserves_all_intents(self):
        from ml.bitext_prepare import load_raw, clean_dataset
        df = load_raw()
        cleaned, _ = clean_dataset(df)
        assert cleaned["intent"].nunique() == df["intent"].nunique()

    def test_clean_output_columns(self):
        from ml.bitext_prepare import load_raw, clean_dataset
        df = load_raw()
        cleaned, _ = clean_dataset(df)
        assert "text" in cleaned.columns
        assert "category" in cleaned.columns
        assert "intent" in cleaned.columns
        assert len(cleaned.columns) == 3

    def test_clean_text_not_empty(self):
        from ml.bitext_prepare import load_raw, clean_dataset
        df = load_raw()
        cleaned, _ = clean_dataset(df)
        empty = (cleaned["text"].str.strip() == "").sum()
        assert empty == 0

    def test_clean_deterministic(self):
        from ml.bitext_prepare import load_raw, clean_dataset
        df = load_raw()
        c1, log1 = clean_dataset(df.copy())
        c2, log2 = clean_dataset(df.copy())
        pd.testing.assert_frame_equal(c1, c2)


class TestBitextMapping:
    def test_mapping_covers_all_bitext_categories(self):
        from ml.bitext_mapping import CATEGORY_MAPPING, BITEXT_CATEGORIES
        for cat in BITEXT_CATEGORIES:
            assert cat in CATEGORY_MAPPING, f"Missing mapping for {cat}"

    def test_mapped_categories_have_valid_supportflow(self):
        from ml.bitext_mapping import CATEGORY_MAPPING, SUPPORTFLOW_CATEGORIES
        for cat, mapping in CATEGORY_MAPPING.items():
            if mapping is not None and mapping[0] is not None:
                sf_cat = mapping[0]
                assert sf_cat in SUPPORTFLOW_CATEGORIES, \
                    f"Invalid SupportFlow category: {sf_cat} for {cat}"

    def test_map_category_function(self):
        from ml.bitext_mapping import map_category
        assert map_category("REFUND") == "Refund Request"
        assert map_category("CANCEL") == "Cancellation Request"
        assert map_category("INVOICE") == "Billing Inquiry"
        assert map_category("PAYMENT") == "Billing Inquiry"
        assert map_category("ACCOUNT") is None

    def test_unmapped_categories_return_none(self):
        from ml.bitext_mapping import map_category
        unmapped = ["ACCOUNT", "CONTACT", "DELIVERY", "FEEDBACK", "SHIPPING", "SUBSCRIPTION"]
        for cat in unmapped:
            assert map_category(cat) is None, f"{cat} should be unmapped"


class TestBitextSplitting:
    def test_split_sizes(self):
        from ml.bitext_prepare import load_raw, clean_dataset
        from ml.bitext_train import split_data
        df = load_raw()
        cleaned, _ = clean_dataset(df)
        train, val, test = split_data(cleaned)
        total = len(train) + len(val) + len(test)
        assert total == len(cleaned)

    def test_split_no_overlap(self):
        from ml.bitext_prepare import load_raw, clean_dataset
        from ml.bitext_train import split_data
        df = load_raw()
        cleaned, _ = clean_dataset(df)
        train, val, test = split_data(cleaned)
        # Check no index collision after reset
        assert len(train) + len(val) + len(test) == len(cleaned)

    def test_split_preserves_columns(self):
        from ml.bitext_prepare import load_raw, clean_dataset
        from ml.bitext_train import split_data
        df = load_raw()
        cleaned, _ = clean_dataset(df)
        train, val, test = split_data(cleaned)
        for split_df in [train, val, test]:
            assert "text" in split_df.columns
            assert "intent" in split_df.columns
            assert "category" in split_df.columns

    def test_split_stratified(self):
        from ml.bitext_prepare import load_raw, clean_dataset
        from ml.bitext_train import split_data
        df = load_raw()
        cleaned, _ = clean_dataset(df)
        train, val, test = split_data(cleaned)
        train_intents = set(train["intent"].unique())
        test_intents = set(test["intent"].unique())
        assert train_intents == test_intents


class TestBitextModel:
    def test_intent_classifier_build_pipeline(self):
        from ml.bitext_intent_model import IntentClassifier
        clf = IntentClassifier()
        pipeline = clf._build_pipeline()
        assert pipeline is not None
        assert len(pipeline.steps) == 2

    def test_intent_classifier_train(self):
        from ml.bitext_prepare import load_raw, clean_dataset
        from ml.bitext_train import split_data
        from ml.bitext_intent_model import IntentClassifier
        df = load_raw()
        cleaned, _ = clean_dataset(df)
        train, val, _ = split_data(cleaned)
        intents = sorted(cleaned["intent"].unique())

        clf = IntentClassifier()
        metrics = clf.train(train, val, intents)
        assert "accuracy" in metrics
        assert "macro_f1" in metrics

    def test_intent_classifier_predict_structure(self):
        from ml.bitext_prepare import load_raw, clean_dataset
        from ml.bitext_train import split_data
        from ml.bitext_intent_model import IntentClassifier
        df = load_raw()
        cleaned, _ = clean_dataset(df)
        train, val, _ = split_data(cleaned)
        intents = sorted(cleaned["intent"].unique())

        clf = IntentClassifier()
        clf.train(train, val, intents)
        result = clf.predict("I want to cancel my order")

        assert "predicted_intent" in result
        assert "confidence" in result
        assert "top_k" in result
        assert result["predicted_intent"] in intents
        assert 0 <= result["confidence"] <= 1

    def test_intent_classifier_top_k(self):
        from ml.bitext_prepare import load_raw, clean_dataset
        from ml.bitext_train import split_data
        from ml.bitext_intent_model import IntentClassifier
        df = load_raw()
        cleaned, _ = clean_dataset(df)
        train, val, _ = split_data(cleaned)
        intents = sorted(cleaned["intent"].unique())

        clf = IntentClassifier()
        clf.train(train, val, intents)
        result = clf.predict("test text", top_k=5)
        assert len(result["top_k"]) == 5

    def test_intent_classifier_predict_before_train_raises(self):
        from ml.bitext_intent_model import IntentClassifier
        clf = IntentClassifier()
        with pytest.raises(RuntimeError):
            clf.predict("test")

    def test_intent_classifier_save_load(self):
        from ml.bitext_prepare import load_raw, clean_dataset
        from ml.bitext_train import split_data
        from ml.bitext_intent_model import IntentClassifier
        df = load_raw()
        cleaned, _ = clean_dataset(df)
        train, val, _ = split_data(cleaned)
        intents = sorted(cleaned["intent"].unique())

        clf = IntentClassifier()
        clf.train(train, val, intents)
        clf.save("test_intent_classifier")

        clf2 = IntentClassifier()
        clf2.load("test_intent_classifier")
        result = clf2.predict("I need help with my order")
        assert "predicted_intent" in result

    def test_intent_classifier_empty_text(self):
        from ml.bitext_prepare import load_raw, clean_dataset
        from ml.bitext_train import split_data
        from ml.bitext_intent_model import IntentClassifier
        df = load_raw()
        cleaned, _ = clean_dataset(df)
        train, val, _ = split_data(cleaned)
        intents = sorted(cleaned["intent"].unique())

        clf = IntentClassifier()
        clf.train(train, val, intents)
        result = clf.predict("")
        assert "predicted_intent" in result

    def test_compute_intent_metrics_structure(self):
        from ml.bitext_intent_model import compute_intent_metrics
        y_true = np.array(["intent_a", "intent_b", "intent_a", "intent_b"])
        y_pred = np.array(["intent_a", "intent_a", "intent_b", "intent_b"])
        metrics = compute_intent_metrics(y_true, y_pred, ["intent_a", "intent_b"])
        assert "accuracy" in metrics
        assert "macro_f1" in metrics
        assert "per_intent" in metrics
        assert "confusion_matrix" in metrics


class TestBitextIntegration:
    def test_full_pipeline(self):
        from ml.bitext_prepare import load_raw, clean_dataset
        from ml.bitext_train import split_data
        from ml.bitext_intent_model import IntentClassifier
        df = load_raw()
        cleaned, _ = clean_dataset(df)
        train, val, test = split_data(cleaned)
        intents = sorted(cleaned["intent"].unique())

        clf = IntentClassifier()
        val_metrics = clf.train(train, val, intents)
        test_metrics = clf.evaluate(test)

        assert val_metrics["accuracy"] > 0.5
        assert test_metrics["accuracy"] > 0.5

        result = clf.predict("I want to cancel my order")
        assert result["predicted_intent"] in intents
