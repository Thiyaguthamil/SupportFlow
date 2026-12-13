"""
ML-Ready Dataset Output Module for SupportFlow Data Engineering Pipeline.

Produces final ML-ready dataset splits using an honest strategy:
- Historical tickets (source=historical_import): training pool only, no false chronology
- Live tickets (source=live): temporal train/val/test splits by created_at
- Documents limitations when live data is insufficient for temporal validation
"""

import pandas as pd
import numpy as np
from typing import Dict, Any, List, Optional
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
import json


@dataclass
class DatasetInfo:
    name: str
    size: int
    date_range: Optional[str] = None
    source: Optional[str] = None


class MLReadyDataset:
    """Creates ML-ready dataset with honest train/val/test splitting."""

    MIN_LIVE_FOR_TEMPORAL = 200

    def __init__(self, output_dir: str = "data/ml_ready"):
        self.output_dir = Path(output_dir)
        self.output_dir.mkdir(parents=True, exist_ok=True)
        self.metadata: Dict[str, Any] = {}

    def create_ml_ready_dataset_from_features(
        self,
        features_df: pd.DataFrame,
        leakage_report: Dict[str, Any],
    ) -> Dict[str, Any]:
        print("Building ML-ready dataset...")

        df = self._remove_leaked_features(features_df, leakage_report)
        df = self._remove_non_feature_columns(df)

        historical = df[df["source"] == "historical_import"].copy() if "source" in df.columns else pd.DataFrame()
        live = df[df["source"] == "live"].copy() if "source" in df.columns else df.copy()

        print(f"  Historical tickets: {len(historical)}")
        print(f"  Live tickets: {len(live)}")

        split_strategy = self._determine_split_strategy(historical, live)
        self.metadata["split_strategy"] = split_strategy

        splits = self._create_splits(df, historical, live, split_strategy)
        self._save_dataset(splits, df, leakage_report, split_strategy)

        return {"metadata": self.metadata, "split_strategy": split_strategy}

    def _remove_leaked_features(self, df: pd.DataFrame, leakage_report: Dict[str, Any]) -> pd.DataFrame:
        df = df.copy()
        leaked = set()
        for issue in leakage_report.get("issues", []):
            if issue.get("severity") in ["critical", "high"]:
                leaked.add(issue["feature"])
        if leaked:
            cols_to_drop = [c for c in df.columns if c in leaked]
            df = df.drop(columns=cols_to_drop, errors="ignore")
            print(f"  Removed {len(cols_to_drop)} leaked features: {cols_to_drop}")
        return df

    def _remove_non_feature_columns(self, df: pd.DataFrame) -> pd.DataFrame:
        exclude = {
            "ticket_number", "customer_first", "customer_last",
            "agent_first", "agent_last", "subject", "description",
            "resolution", "comment", "product",
        }
        return df.drop(columns=[c for c in exclude if c in df.columns], errors="ignore")

    def _determine_split_strategy(self, historical: pd.DataFrame, live: pd.DataFrame) -> Dict[str, Any]:
        strategy: Dict[str, Any] = {
            "historical_count": len(historical),
            "live_count": len(live),
            "temporal_validation_possible": False,
            "limitations": [],
        }

        if len(historical) > 0 and "created_at" in historical.columns:
            strategy["historical_created_at_note"] = (
                "Historical tickets have created_at = import time, NOT original creation time. "
                "These timestamps are NOT chronologically meaningful."
            )
            strategy["limitations"].append(
                "Historical tickets cannot be used for temporal validation. "
                "Their created_at reflects import time, not original support events."
            )

        if len(live) >= self.MIN_LIVE_FOR_TEMPORAL and "created_at" in live.columns:
            live_sorted = live.sort_values("created_at")
            strategy["temporal_validation_possible"] = True
            strategy["live_date_range"] = {
                "earliest": str(live_sorted["created_at"].min()),
                "latest": str(live_sorted["created_at"].max()),
            }
            strategy["split_ratio"] = {"train": 0.70, "val": 0.15, "test": 0.15}
        else:
            strategy["temporal_validation_possible"] = False
            if len(live) < self.MIN_LIVE_FOR_TEMPORAL:
                strategy["limitations"].append(
                    f"Insufficient live tickets ({len(live)}) for temporal validation. "
                    f"Need at least {self.MIN_LIVE_FOR_TEMPORAL}. "
                    "Producing combined dataset with recommended 70/15/15 ratio."
                )
            if "created_at" not in live.columns:
                strategy["limitations"].append("No created_at column available for temporal splitting.")
            strategy["split_ratio"] = {"train": 0.70, "val": 0.15, "test": 0.15}

        return strategy

    def _create_splits(
        self,
        all_df: pd.DataFrame,
        historical: pd.DataFrame,
        live: pd.DataFrame,
        strategy: Dict[str, Any],
    ) -> Dict[str, Any]:
        target_cols = [c for c in all_df.columns if c.startswith("target_")]
        feature_cols = [c for c in all_df.columns if not c.startswith("target_") and c not in ["id"]]

        splits: Dict[str, Any] = {}

        for target in target_cols:
            if strategy["temporal_validation_possible"]:
                live_sorted = live.sort_values("created_at")
                n_live = len(live_sorted)
                n_train_live = int(n_live * 0.70)
                n_val = int(n_live * 0.15)

                train_live = live_sorted.iloc[:n_train_live]
                val = live_sorted.iloc[n_train_live:n_train_live + n_val]
                test = live_sorted.iloc[n_train_live + n_val:]

                train = pd.concat([historical, train_live], ignore_index=True)
            else:
                n_all = len(all_df)
                n_train = int(n_all * 0.70)
                n_val = int(n_all * 0.15)

                shuffled = all_df.sample(frac=1, random_state=42).reset_index(drop=True)
                train = shuffled.iloc[:n_train]
                val = shuffled.iloc[n_train:n_train + n_val]
                test = shuffled.iloc[n_train + n_val:]

            splits[target] = {
                "train": {"X": train[feature_cols], "y": train[target], "size": len(train)},
                "val": {"X": val[feature_cols], "y": val[target], "size": len(val)},
                "test": {"X": test[feature_cols], "y": test[target], "size": len(test)},
            }

        self.metadata["n_samples"] = len(all_df)
        self.metadata["n_features"] = len(feature_cols)
        self.metadata["n_targets"] = len(target_cols)
        self.metadata["feature_columns"] = feature_cols
        self.metadata["target_columns"] = target_cols

        return splits

    def _save_dataset(
        self,
        splits: Dict[str, Any],
        all_df: pd.DataFrame,
        leakage_report: Dict[str, Any],
        strategy: Dict[str, Any],
    ):
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        output_dir = self.output_dir / f"ml_ready_{timestamp}"
        output_dir.mkdir(parents=True, exist_ok=True)

        for target_name, target_splits in splits.items():
            target_dir = output_dir / target_name
            target_dir.mkdir(parents=True, exist_ok=True)
            for split_name, split_data in target_splits.items():
                split_data["X"].to_parquet(target_dir / f"X_{split_name}.parquet", index=False)
                split_data["y"].to_frame().to_parquet(target_dir / f"y_{split_name}.parquet", index=False)

        with open(output_dir / "metadata.json", "w") as f:
            self.metadata["timestamp"] = datetime.now().isoformat()
            json.dump(self.metadata, f, indent=2, default=str)

        with open(output_dir / "split_strategy.json", "w") as f:
            json.dump(strategy, f, indent=2, default=str)

        with open(output_dir / "leakage_report.json", "w") as f:
            json.dump(leakage_report, f, indent=2, default=str)

        combined = all_df.sample(frac=1, random_state=42).reset_index(drop=True)
        combined.to_parquet(output_dir / "combined_dataset.parquet", index=False)

        sample = combined.head(min(100, len(combined)))
        sample.to_csv(output_dir / "sample.csv", index=False)

        print(f"\n  Dataset saved to {output_dir}")
        for target_name, target_splits in splits.items():
            sizes = {k: v["size"] for k, v in target_splits.items()}
            print(f"  {target_name}: {sizes}")
