"""
Data Normalization Module for SupportFlow Data Engineering Pipeline.

Performs categorical encoding (pure pandas), date-based feature extraction,
and text feature computation. No sklearn dependency for encoding/scaling.
"""

import pandas as pd
import numpy as np
import json
from typing import Dict, Any, List, Optional
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path


@dataclass
class NormalizationAction:
    operation: str
    column: str
    description: str
    parameters: Dict[str, Any] = field(default_factory=dict)


class DataNormalizer:
    """Normalizes cleaned support ticket data using pure pandas operations."""

    def __init__(self, output_dir: str = "data/normalized"):
        self.output_dir = Path(output_dir)
        self.output_dir.mkdir(parents=True, exist_ok=True)
        self.actions: List[dict] = []
        self.encoding_maps: Dict[str, Dict[str, int]] = {}

    def normalize_tickets(self, df: pd.DataFrame) -> pd.DataFrame:
        df = df.copy()
        df = self._encode_categorical(df)
        df = self._create_text_features(df)
        return df

    def normalize_messages(self, df: pd.DataFrame) -> pd.DataFrame:
        df = df.copy()
        if "role" in df.columns:
            mapping = {v: i for i, v in enumerate(sorted(df["role"].dropna().unique()))}
            df["role_encoded"] = df["role"].map(mapping).fillna(-1).astype(int)
            self.encoding_maps["message_role"] = mapping
            self._log_action("label_encode", "role", "Label encoded message sender role")

        if "is_internal" in df.columns:
            df["is_internal_encoded"] = df["is_internal"].astype(int)

        if "message" in df.columns:
            df["message_length"] = df["message"].fillna("").str.len()
            df["message_word_count"] = df["message"].fillna("").str.split().str.len()

        return df

    def normalize_events(self, df: pd.DataFrame) -> pd.DataFrame:
        df = df.copy()
        if "event_type" in df.columns:
            mapping = {v: i for i, v in enumerate(sorted(df["event_type"].dropna().unique()))}
            df["event_type_encoded"] = df["event_type"].map(mapping).fillna(-1).astype(int)
            self.encoding_maps["event_type"] = mapping
            self._log_action("label_encode", "event_type", "Label encoded event types")
        return df

    def normalize_feedback(self, df: pd.DataFrame) -> pd.DataFrame:
        df = df.copy()
        if "rating" in df.columns:
            df["rating_normalized"] = (df["rating"] - 1) / 4.0
            self._log_action("minmax_scale", "rating", "Normalized rating to 0-1 scale")
        return df

    def _encode_categorical(self, df: pd.DataFrame) -> pd.DataFrame:
        df = df.copy()
        categorical_cols = ["status", "priority", "channel", "source", "category_name", "product"]

        for col in categorical_cols:
            if col in df.columns:
                unique_vals = sorted(df[col].dropna().unique())
                mapping = {v: i for i, v in enumerate(unique_vals)}
                df[col + "_encoded"] = df[col].map(mapping).fillna(-1).astype(int)
                self.encoding_maps[col] = mapping
                self._log_action("label_encode", col, f"Label encoded {col}")

        return df

    def _create_text_features(self, df: pd.DataFrame) -> pd.DataFrame:
        df = df.copy()
        for col in ["subject", "description"]:
            if col in df.columns:
                text = df[col].fillna("")
                df[f"{col}_length"] = text.str.len()
                df[f"{col}_word_count"] = text.str.split().str.len()
                df[f"{col}_avg_word_length"] = text.apply(
                    lambda x: np.mean([len(w) for w in x.split()]) if x.strip() else 0.0
                )
                df[f"{col}_question_marks"] = text.str.count(r"\?")
                df[f"{col}_exclamation_marks"] = text.str.count(r"!")
                df[f"{col}_uppercase_ratio"] = text.apply(
                    lambda x: sum(1 for c in x if c.isupper()) / len(x) if x else 0.0
                )
        return df

    def _log_action(self, operation: str, column: str, description: str, params: Optional[Dict] = None):
        self.actions.append({
            "operation": operation,
            "column": column,
            "description": description,
            "parameters": params or {},
            "timestamp": datetime.now().isoformat(),
        })

    def save_encoding_maps(self, output_dir: Path):
        maps_file = output_dir / "encoding_maps.json"
        with open(maps_file, "w") as f:
            json.dump(self.encoding_maps, f, indent=2, default=str)

        actions_file = output_dir / "normalization_log.json"
        with open(actions_file, "w") as f:
            json.dump(self.actions, f, indent=2, default=str)
