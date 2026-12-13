"""
Tests for SupportFlow Data Engineering Pipeline preprocessing behavior.

These tests verify core preprocessing logic without requiring a database connection.
They use synthetic DataFrames to test each transformation independently.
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

from cleaning import DataCleaner
from normalization import DataNormalizer
from features import FeatureEngineer
from leakage import LeakageAnalyzer
from ml_dataset import MLReadyDataset


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

@pytest.fixture
def sample_tickets():
    return pd.DataFrame({
        "id": [1, 2, 3, 4, 5],
        "ticket_number": ["T-001", "T-002", "T-003", "T-004", "T-005"],
        "customer_id": [10, 20, 10, 30, 20],
        "category_id": [1, 2, 1, 3, 2],
        "subject": ["  Refund please  ", "Technical issue", "Cancel sub", None, "Billing question??"],
        "description": [
            "I want a refund for order 123.",
            "My product is broken. HELP!!!",
            "Please cancel immediately.",
            "",
            "Why was I charged twice?",
        ],
        "product": ["Widget A", "Gadget B", "Widget A", "Service C", None],
        "priority": ["Critical", "high", "LOW", "medium", "MEDIUM"],
        "status": ["open", "Closed", "OPEN", "pending customer response", "resolved"],
        "channel": ["Email", "chat", "PHONE", "social", "email"],
        "source": [
            "historical_import", "historical_import", "historical_import",
            "live", "live",
        ],
        "assigned_agent_id": [None, 100, None, 200, 100],
        "created_at": [
            "2023-06-01 10:00:00", "2023-06-01 11:00:00",
            "2023-06-01 12:00:00", "2024-01-15 09:00:00",
            "2024-01-16 14:00:00",
        ],
        "first_response_at": [
            None, "2023-06-01 11:30:00", None,
            "2024-01-15 09:30:00", "2024-01-16 14:30:00",
        ],
        "resolved_at": [
            None, "2023-06-01 12:00:00", None,
            "2024-01-15 11:00:00", "2024-01-16 16:00:00",
        ],
        "closed_at": [
            None, "2023-06-01 12:00:00", None, None, None,
        ],
    })


@pytest.fixture
def sample_messages():
    return pd.DataFrame({
        "id": [1, 2, 3, 4, 5],
        "ticket_id": [1, 1, 2, 3, 4],
        "sender_id": [10, 100, 20, 30, 200],
        "message": [
            "I need a refund",
            "We'll help you",
            "Product is broken",
            "Cancel please",
            "How can I help?",
        ],
        "is_internal": [False, False, False, False, True],
        "created_at": [
            "2023-06-01 10:05:00", "2023-06-01 10:10:00",
            "2023-06-01 11:05:00", "2023-06-01 12:05:00",
            "2024-01-15 09:05:00",
        ],
        "first_name": ["Marisa", "Agent", "John", "Jane", "Agent"],
        "last_name": ["Obrien", "Smith", "Doe", "Doe", "Jones"],
        "role": ["customer", "agent", "customer", "customer", "agent"],
    })


@pytest.fixture
def sample_events():
    return pd.DataFrame({
        "id": [1, 2, 3, 4],
        "ticket_id": [1, 2, 3, 4],
        "user_id": [10, 20, 30, 200],
        "event_type": ["created", "status_changed", "created", "assigned"],
        "old_value": [None, None, None, None],
        "new_value": ['{"status":"open"}', '{"status":"closed"}', '{"status":"open"}', '{"agent":100}'],
        "metadata": [None, None, None, None],
        "created_at": [
            "2023-06-01 10:00:00", "2023-06-01 11:00:00",
            "2023-06-01 12:00:00", "2024-01-15 09:00:00",
        ],
    })


@pytest.fixture
def sample_feedback():
    return pd.DataFrame({
        "id": [1, 2],
        "ticket_id": [1, 4],
        "customer_id": [10, 30],
        "rating": [5, 3],
        "comment": ["Great service", "Could be better"],
        "created_at": ["2023-06-01 13:00:00", "2024-01-15 12:00:00"],
    })


@pytest.fixture
def empty_messages():
    return pd.DataFrame(columns=["id", "ticket_id", "sender_id", "message", "is_internal", "created_at", "role"])


@pytest.fixture
def empty_events():
    return pd.DataFrame(columns=["id", "ticket_id", "user_id", "event_type", "old_value", "new_value", "metadata", "created_at"])


@pytest.fixture
def empty_feedback():
    return pd.DataFrame(columns=["id", "ticket_id", "customer_id", "rating", "comment", "created_at"])


# ---------------------------------------------------------------------------
# Cleaning Tests
# ---------------------------------------------------------------------------

class TestCleaning:
    def test_null_subject_preserved(self, sample_tickets):
        cleaner = DataCleaner()
        result = cleaner.clean_tickets(sample_tickets)
        assert result.loc[result["id"] == 4, "subject"].isna().all()

    def test_whitespace_trimmed(self, sample_tickets):
        cleaner = DataCleaner()
        result = cleaner.clean_tickets(sample_tickets)
        assert result.loc[0, "subject"] == "Refund please"

    def test_priority_normalized_lowercase(self, sample_tickets):
        cleaner = DataCleaner()
        result = cleaner.clean_tickets(sample_tickets)
        assert result["priority"].str.islower().all()

    def test_priority_critical_mapping(self, sample_tickets):
        cleaner = DataCleaner()
        result = cleaner.clean_tickets(sample_tickets)
        assert result.loc[0, "priority"] == "critical"

    def test_status_normalized(self, sample_tickets):
        cleaner = DataCleaner()
        result = cleaner.clean_tickets(sample_tickets)
        assert result.loc[1, "status"] == "closed"
        assert result.loc[3, "status"] == "waiting_customer"

    def test_channel_normalized(self, sample_tickets):
        cleaner = DataCleaner()
        result = cleaner.clean_tickets(sample_tickets)
        assert result.loc[0, "channel"] == "email"
        assert result.loc[2, "channel"] == "phone"
        assert result.loc[3, "channel"] == "social_media"

    def test_clean_messages_text(self, sample_messages):
        cleaner = DataCleaner()
        result = cleaner.clean_messages(sample_messages)
        for msg in result["message"]:
            assert "  " not in msg

    def test_empty_messages_handled(self, empty_messages):
        cleaner = DataCleaner()
        result = cleaner.clean_messages(empty_messages)
        assert len(result) == 0


# ---------------------------------------------------------------------------
# Normalization Tests
# ---------------------------------------------------------------------------

class TestNormalization:
    def test_categorical_encoding(self, sample_tickets):
        cleaner = DataCleaner()
        cleaned = cleaner.clean_tickets(sample_tickets)
        normalizer = DataNormalizer()
        result = normalizer.normalize_tickets(cleaned)
        assert "priority_encoded" in result.columns
        assert "status_encoded" in result.columns
        assert result["priority_encoded"].dtype in [np.int64, np.int32, "int64", "int32"]

    def test_encoding_maps_saved(self, sample_tickets):
        cleaner = DataCleaner()
        cleaned = cleaner.clean_tickets(sample_tickets)
        normalizer = DataNormalizer()
        normalizer.normalize_tickets(cleaned)
        assert "priority" in normalizer.encoding_maps
        assert "status" in normalizer.encoding_maps

    def test_text_features_created(self, sample_tickets):
        cleaner = DataCleaner()
        cleaned = cleaner.clean_tickets(sample_tickets)
        normalizer = DataNormalizer()
        result = normalizer.normalize_tickets(cleaned)
        assert "subject_length" in result.columns
        assert "description_word_count" in result.columns

    def test_message_encoding(self, sample_messages):
        normalizer = DataNormalizer()
        result = normalizer.normalize_messages(sample_messages)
        assert "role_encoded" in result.columns
        assert "message_length" in result.columns

    def test_feedback_normalization(self, sample_feedback):
        normalizer = DataNormalizer()
        result = normalizer.normalize_feedback(sample_feedback)
        assert "rating_normalized" in result.columns
        assert result["rating_normalized"].between(0, 1).all()


# ---------------------------------------------------------------------------
# Feature Engineering Tests
# ---------------------------------------------------------------------------

class TestFeatureEngineering:
    def test_target_variables_created(self, sample_tickets, empty_messages, empty_events, empty_feedback):
        engineer = FeatureEngineer()
        result = engineer.create_ticket_features(
            sample_tickets, empty_messages, empty_events, empty_feedback,
        )
        assert "target_success" in result.columns
        assert "target_priority" in result.columns
        assert "target_status" in result.columns

    def test_message_features_with_messages(self, sample_tickets, sample_messages, empty_events, empty_feedback):
        engineer = FeatureEngineer()
        result = engineer.create_ticket_features(
            sample_tickets, sample_messages, empty_events, empty_feedback,
        )
        assert "msg_count" in result.columns
        assert "msg_customer_count" in result.columns
        assert "msg_agent_count" in result.columns

    def test_message_features_no_messages(self, sample_tickets, empty_messages, empty_events, empty_feedback):
        engineer = FeatureEngineer()
        result = engineer.create_ticket_features(
            sample_tickets, empty_messages, empty_events, empty_feedback,
        )
        assert "msg_count" in result.columns
        assert (result["msg_count"] == 0).all()

    def test_event_features_created(self, sample_tickets, empty_messages, sample_events, empty_feedback):
        engineer = FeatureEngineer()
        result = engineer.create_ticket_features(
            sample_tickets, empty_messages, sample_events, empty_feedback,
        )
        assert "evt_count" in result.columns

    def test_temporal_features_created(self, sample_tickets, empty_messages, empty_events, empty_feedback):
        engineer = FeatureEngineer()
        result = engineer.create_ticket_features(
            sample_tickets, empty_messages, empty_events, empty_feedback,
        )
        assert "created_hour" in result.columns
        assert "created_dayofweek" in result.columns
        assert "created_is_weekend" in result.columns
        assert "created_month_sin" in result.columns

    def test_customer_history_features(self, sample_tickets, empty_messages, empty_events, empty_feedback):
        engineer = FeatureEngineer()
        result = engineer.create_ticket_features(
            sample_tickets, empty_messages, empty_events, empty_feedback,
        )
        assert "cust_total_tickets" in result.columns
        assert "cust_categories" in result.columns

    def test_no_tfidf_features(self, sample_tickets, empty_messages, empty_events, empty_feedback):
        engineer = FeatureEngineer()
        result = engineer.create_ticket_features(
            sample_tickets, empty_messages, empty_events, empty_feedback,
        )
        tfidf_cols = [c for c in result.columns if "tfidf" in c.lower()]
        assert len(tfidf_cols) == 0, f"TF-IDF features should not exist: {tfidf_cols}"

    def test_msg_column_no_id_collision(self, sample_tickets, sample_messages, empty_events, empty_feedback):
        engineer = FeatureEngineer()
        result = engineer.create_ticket_features(
            sample_tickets, sample_messages, empty_events, empty_feedback,
        )
        id_count = sum(1 for c in result.columns if c == "id")
        assert id_count == 1, "Should have exactly one 'id' column"


# ---------------------------------------------------------------------------
# Leakage Analysis Tests
# ---------------------------------------------------------------------------

class TestLeakageAnalysis:
    def test_temporal_leakage_detected(self, sample_tickets, empty_messages, empty_events, empty_feedback):
        engineer = FeatureEngineer()
        features = engineer.create_ticket_features(
            sample_tickets, empty_messages, empty_events, empty_feedback,
        )
        analyzer = LeakageAnalyzer()
        issues = analyzer.analyze_leakage(features, "target_success")
        temporal = [i for i in issues if i.category == "temporal_leakage"]
        assert len(temporal) > 0, "Should detect temporal leakage from resolved_at/closed_at"

    def test_id_leakage_detected(self, sample_tickets, empty_messages, empty_events, empty_feedback):
        engineer = FeatureEngineer()
        features = engineer.create_ticket_features(
            sample_tickets, empty_messages, empty_events, empty_feedback,
        )
        analyzer = LeakageAnalyzer()
        issues = analyzer.analyze_leakage(features, "target_success")
        id_leak = [i for i in issues if i.category == "id_leakage"]
        assert len(id_leak) > 0, "Should detect ID leakage from customer_id etc."


# ---------------------------------------------------------------------------
# ML Dataset Split Tests
# ---------------------------------------------------------------------------

class TestMLDataset:
    def test_historical_live_separation(self, sample_tickets):
        dataset = MLReadyDataset()
        strategy = dataset._determine_split_strategy(
            historical=sample_tickets[sample_tickets["source"] == "historical_import"],
            live=sample_tickets[sample_tickets["source"] == "live"],
        )
        assert strategy["historical_count"] == 3
        assert strategy["live_count"] == 2

    def test_insufficient_live_data_fallback(self, sample_tickets):
        dataset = MLReadyDataset()
        live = sample_tickets[sample_tickets["source"] == "live"]
        strategy = dataset._determine_split_strategy(
            historical=sample_tickets[sample_tickets["source"] == "historical_import"],
            live=live,
        )
        assert strategy["temporal_validation_possible"] is False
        assert any("Insufficient" in lim for lim in strategy["limitations"])

    def test_timestamp_limitation_documented(self, sample_tickets):
        dataset = MLReadyDataset()
        historical = sample_tickets[sample_tickets["source"] == "historical_import"]
        strategy = dataset._determine_split_strategy(historical, pd.DataFrame())
        assert any("created_at = import time" in lim or "import time" in lim
                    for lim in strategy["limitations"])


# ---------------------------------------------------------------------------
# Determinism Tests
# ---------------------------------------------------------------------------

class TestDeterminism:
    def test_cleaning_deterministic(self, sample_tickets):
        c1 = DataCleaner()
        r1 = c1.clean_tickets(sample_tickets)
        c2 = DataCleaner()
        r2 = c2.clean_tickets(sample_tickets)
        pd.testing.assert_frame_equal(r1, r2)

    def test_normalization_encoding_deterministic(self, sample_tickets):
        c = DataCleaner()
        cleaned = c.clean_tickets(sample_tickets)
        n1 = DataNormalizer()
        n1.normalize_tickets(cleaned)
        n2 = DataNormalizer()
        n2.normalize_tickets(cleaned)
        assert n1.encoding_maps == n2.encoding_maps

    def test_features_deterministic(self, sample_tickets, empty_messages, empty_events, empty_feedback):
        e1 = FeatureEngineer()
        r1 = e1.create_ticket_features(sample_tickets, empty_messages, empty_events, empty_feedback)
        e2 = FeatureEngineer()
        r2 = e2.create_ticket_features(sample_tickets, empty_messages, empty_events, empty_feedback)
        pd.testing.assert_frame_equal(r1, r2)
