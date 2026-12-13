"""
Feature Engineering Module for SupportFlow Data Engineering Pipeline.

Creates ML-ready features from normalized support ticket data.
No TF-IDF or aggressive text processing. Only structure-derived and temporal features.
"""

import pandas as pd
import numpy as np
from typing import Dict, Any, List, Optional
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
import json


@dataclass
class FeatureEngineeringAction:
    operation: str
    column: str
    description: str
    parameters: Dict[str, Any] = field(default_factory=dict)


class FeatureEngineer:
    """Creates ML-ready features from normalized support ticket data."""

    def __init__(self, output_dir: str = "data/features"):
        self.output_dir = Path(output_dir)
        self.output_dir.mkdir(parents=True, exist_ok=True)
        self.actions: List[dict] = []

    def create_ticket_features(
        self,
        tickets: pd.DataFrame,
        messages: pd.DataFrame,
        events: pd.DataFrame,
        feedback: pd.DataFrame,
    ) -> pd.DataFrame:
        df = tickets.copy()

        df = self._create_target_variables(df)
        df = self._add_message_features(df, messages)
        df = self._add_event_features(df, events)
        df = self._add_feedback_features(df, feedback)
        df = self._add_customer_history_features(df)
        df = self._add_temporal_features(df)
        df = self._add_text_features(df)

        return df

    def _create_target_variables(self, df: pd.DataFrame) -> pd.DataFrame:
        df = df.copy()

        df["target_is_resolved"] = (df["status"] == "resolved").astype(int)
        df["target_is_closed"] = (df["status"] == "closed").astype(int)
        df["target_success"] = df["status"].isin(["resolved", "closed"]).astype(int)
        df["target_escalated"] = df["priority"].isin(["high", "critical"]).astype(int)

        status_map = {"open": 0, "assigned": 1, "in_progress": 2, "waiting_customer": 3, "resolved": 4, "closed": 5}
        df["target_status"] = df["status"].map(status_map).fillna(0).astype(int)

        priority_map = {"low": 0, "medium": 1, "high": 2, "critical": 3}
        df["target_priority"] = df["priority"].map(priority_map).fillna(1).astype(int)

        if "time_to_resolution_hours" in df.columns:
            df["target_resolution_time"] = df["time_to_resolution_hours"]
            df["target_resolution_time_log"] = np.log1p(df["time_to_resolution_hours"].clip(lower=0))

        if "time_to_first_response_hours" in df.columns:
            df["target_first_response_time"] = df["time_to_first_response_hours"]
            df["target_first_response_time_log"] = np.log1p(
                df["time_to_first_response_hours"].clip(lower=0)
            )

        self._log_action("create_targets", "all", "Created target variables")
        return df

    def _add_message_features(self, df: pd.DataFrame, messages: pd.DataFrame) -> pd.DataFrame:
        if len(messages) == 0:
            df["msg_count"] = 0
            df["msg_customer_count"] = 0
            df["msg_agent_count"] = 0
            df["msg_internal_count"] = 0
            df["msg_agent_ratio"] = 0.0
            df["msg_internal_ratio"] = 0.0
            return df

        msg_agg = messages.groupby("ticket_id").agg(
            total_messages=("id", "count"),
            customer_messages=("role", lambda x: (x == "customer").sum()),
            agent_messages=("role", lambda x: (x == "agent").sum()),
            internal_messages=("is_internal", "sum"),
        ).reset_index()

        msg_agg.rename(columns={
            "ticket_id": "id",
            "total_messages": "msg_count",
            "customer_messages": "msg_customer_count",
            "agent_messages": "msg_agent_count",
            "internal_messages": "msg_internal_count",
        }, inplace=True)

        df = df.merge(msg_agg, on="id", how="left")

        msg_cols = ["msg_count", "msg_customer_count", "msg_agent_count", "msg_internal_count"]
        for c in msg_cols:
            if c in df.columns:
                df[c] = df[c].fillna(0)

        df["msg_agent_ratio"] = np.where(
            df["msg_customer_count"] > 0,
            df["msg_agent_count"] / df["msg_customer_count"],
            df["msg_agent_count"],
        )
        df["msg_internal_ratio"] = np.where(
            df["msg_count"] > 0,
            df["msg_internal_count"] / df["msg_count"],
            0.0,
        )

        self._log_action("add_message_features", "messages", f"Added {len(msg_cols) + 2} message features")
        return df

    def _add_event_features(self, df: pd.DataFrame, events: pd.DataFrame) -> pd.DataFrame:
        if len(events) == 0:
            df["evt_count"] = 0
            df["evt_status_changes"] = 0
            df["evt_assignments"] = 0
            return df

        evt_agg = events.groupby("ticket_id").agg(
            total_events=("id", "count"),
            status_changes=("event_type", lambda x: (x == "status_changed").sum()),
            assignments=("event_type", lambda x: (x == "assigned").sum()),
        ).reset_index()

        evt_agg.rename(columns={
            "ticket_id": "id",
            "total_events": "evt_count",
            "status_changes": "evt_status_changes",
            "assignments": "evt_assignments",
        }, inplace=True)

        df = df.merge(evt_agg, on="id", how="left")

        for c in ["evt_count", "evt_status_changes", "evt_assignments"]:
            if c in df.columns:
                df[c] = df[c].fillna(0)

        self._log_action("add_event_features", "events", "Added 3 event features")
        return df

    def _add_feedback_features(self, df: pd.DataFrame, feedback: pd.DataFrame) -> pd.DataFrame:
        df = df.copy()
        if len(feedback) == 0:
            df["target_satisfied"] = 0
            return df

        fb_cols = [c for c in ["ticket_id", "rating", "rating_normalized", "comment"] if c in feedback.columns]
        fb = feedback[fb_cols].copy()
        df = df.merge(fb, left_on="id", right_on="ticket_id", how="left", suffixes=("", "_fb"))

        df["target_satisfied"] = (df["rating"] >= 4).astype(int)
        if "rating" in df.columns:
            df["rating"] = df["rating"].fillna(df["rating"].median()) if df["rating"].notna().any() else 0
        if "rating_normalized" in df.columns:
            df["rating_normalized"] = df["rating_normalized"].fillna(0.5)
        if "comment" in df.columns:
            df["has_comment"] = df["comment"].notna().astype(int)
            df["comment_length"] = df["comment"].fillna("").str.len()

        if "ticket_id_fb" in df.columns:
            df.drop(columns=["ticket_id_fb"], inplace=True, errors="ignore")

        self._log_action("add_feedback_features", "feedback", "Added feedback features")
        return df

    def _add_customer_history_features(self, df: pd.DataFrame) -> pd.DataFrame:
        df = df.copy()

        cust_agg = df.groupby("customer_id").agg(
            cust_total_tickets=("id", "count"),
            cust_categories=("category_id", "nunique"),
        ).reset_index()

        cust_agg.rename(columns={"customer_id": "_cust_key"}, inplace=True)
        df = df.merge(cust_agg, left_on="customer_id", right_on="_cust_key", how="left")
        df.drop(columns=["_cust_key"], inplace=True, errors="ignore")

        for c in ["cust_total_tickets", "cust_categories"]:
            if c in df.columns:
                df[c] = df[c].fillna(0)

        df["cust_resolution_rate"] = np.where(
            df["cust_total_tickets"] > 0,
            df.groupby("customer_id")["target_success"].transform("mean"),
            0.0,
        )

        self._log_action("add_customer_features", "tickets", "Added customer history features")
        return df

    def _add_temporal_features(self, df: pd.DataFrame) -> pd.DataFrame:
        df = df.copy()

        if "created_at" not in df.columns:
            return df

        dt = pd.to_datetime(df["created_at"], errors="coerce")

        df["created_year"] = dt.dt.year
        df["created_month"] = dt.dt.month
        df["created_day"] = dt.dt.day
        df["created_dayofweek"] = dt.dt.dayofweek
        df["created_hour"] = dt.dt.hour
        df["created_is_weekend"] = (dt.dt.dayofweek >= 5).astype(int)
        df["created_quarter"] = dt.dt.quarter
        df["created_is_month_start"] = dt.dt.is_month_start.astype(int)
        df["created_is_month_end"] = dt.dt.is_month_end.astype(int)

        df["created_month_sin"] = np.sin(2 * np.pi * dt.dt.month / 12)
        df["created_month_cos"] = np.cos(2 * np.pi * dt.dt.month / 12)
        df["created_dayofweek_sin"] = np.sin(2 * np.pi * dt.dt.dayofweek / 7)
        df["created_dayofweek_cos"] = np.cos(2 * np.pi * dt.dt.dayofweek / 7)
        df["created_hour_sin"] = np.sin(2 * np.pi * dt.dt.hour / 24)
        df["created_hour_cos"] = np.cos(2 * np.pi * dt.dt.hour / 24)

        df["created_is_business_hours"] = (
            (dt.dt.hour >= 9) & (dt.dt.hour <= 17) & (dt.dt.dayofweek < 5)
        ).astype(int)

        min_date = dt.min()
        if pd.notna(min_date):
            df["days_since_first_ticket"] = (dt - min_date).dt.days

        self._log_action("add_temporal_features", "created_at", "Added temporal features")
        return df

    def _add_text_features(self, df: pd.DataFrame) -> pd.DataFrame:
        df = df.copy()
        for col in ["subject", "description"]:
            if col in df.columns:
                text = df[col].fillna("")
                df[f"{col}_length"] = text.str.len()
                df[f"{col}_word_count"] = text.str.split().str.len()
        self._log_action("add_text_features", "subject,description", "Added text length features")
        return df

    def _log_action(self, operation: str, column: str, description: str, params: Optional[Dict] = None):
        self.actions.append({
            "operation": operation,
            "column": column,
            "description": description,
            "parameters": params or {},
            "timestamp": datetime.now().isoformat(),
        })

    def save_actions(self, output_dir: Path):
        actions_file = output_dir / "feature_engineering_log.json"
        with open(actions_file, "w") as f:
            json.dump(self.actions, f, indent=2, default=str)
