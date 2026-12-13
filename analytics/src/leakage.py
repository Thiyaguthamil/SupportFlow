"""
Leakage Analysis Module for SupportFlow Data Engineering Pipeline.

Detects potential data leakage: target leakage, temporal leakage, ID leakage,
and high mutual-information features. No model-based importance (out of scope).
"""

import pandas as pd
import numpy as np
from typing import Dict, Any, List, Optional, Set
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
import json


@dataclass
class LeakageIssue:
    severity: str
    category: str
    feature: str
    description: str
    evidence: Dict[str, Any] = field(default_factory=dict)
    recommendation: str = ""
    confidence: float = 1.0


class LeakageAnalyzer:
    """Analyzes features for potential data leakage issues."""

    def __init__(self, output_dir: str = "data/leakage"):
        self.output_dir = Path(output_dir)
        self.output_dir.mkdir(parents=True, exist_ok=True)
        self.issues: List[LeakageIssue] = []

    def analyze_leakage(self, df: pd.DataFrame, target_col: str = "target_success") -> List[LeakageIssue]:
        self.issues = []
        target_cols = [c for c in df.columns if c.startswith("target_")]
        feature_cols = [c for c in df.columns if not c.startswith("target_") and c not in ["id"]]

        print(f"Analyzing {len(feature_cols)} features against {len(target_cols)} targets...")

        self._check_target_leakage(df, target_cols, feature_cols)
        self._check_temporal_leakage(df, target_col)
        self._check_id_leakage(df)
        self._check_high_correlation(df, target_cols, feature_cols)

        self._save_report(target_col)
        return self.issues

    def _check_target_leakage(self, df: pd.DataFrame, target_cols: List[str], feature_cols: List[str]):
        suspicious = ["resolved", "closed", "satisfied", "resolution", "status_change"]
        for col in feature_cols:
            col_lower = col.lower()
            for pattern in suspicious:
                if pattern in col_lower and col not in target_cols:
                    self.issues.append(LeakageIssue(
                        severity="high",
                        category="target_leakage",
                        feature=col,
                        description=f"Feature '{col}' name suggests target-derived information",
                        evidence={"pattern": pattern},
                        recommendation=f"Review '{col}' — may leak target info",
                        confidence=0.7,
                    ))

    def _check_temporal_leakage(self, df: pd.DataFrame, target_col: str):
        future_cols = [c for c in df.columns if any(
            t in c.lower() for t in ["resolved_at", "closed_at", "first_response_at",
                                       "time_to_resolution", "time_to_first_response"]
        )]
        for col in future_cols:
            if col in df.columns:
                self.issues.append(LeakageIssue(
                    severity="critical",
                    category="temporal_leakage",
                    feature=col,
                    description=f"Feature '{col}' uses timestamp from after ticket creation",
                    evidence={"column": col},
                    recommendation=f"Remove '{col}' — not available at prediction time",
                    confidence=0.95,
                ))

    def _check_id_leakage(self, df: pd.DataFrame):
        id_columns = [c for c in df.columns if c.endswith("_id") or c in
                      ["customer_id", "assigned_agent_id", "category_id"]]
        for col in id_columns:
            if col in df.columns:
                self.issues.append(LeakageIssue(
                    severity="high",
                    category="id_leakage",
                    feature=col,
                    description=f"ID column '{col}' may encode entity-specific patterns",
                    evidence={"column": col, "unique_values": int(df[col].nunique())},
                    recommendation=f"Consider removing '{col}' or using entity embeddings",
                    confidence=0.8,
                ))

    def _check_high_correlation(self, df: pd.DataFrame, target_cols: List[str], feature_cols: List[str]):
        for target in target_cols:
            if target not in df.columns:
                continue
            for feat in feature_cols:
                if feat in target_cols or feat not in df.columns:
                    continue
                if df[feat].dtype not in ["int64", "float64", "int32", "float32"]:
                    continue
                try:
                    corr = df[[feat, target]].dropna().corr().iloc[0, 1]
                    if abs(corr) > 0.7:
                        self.issues.append(LeakageIssue(
                            severity="high",
                            category="feature_leakage",
                            feature=feat,
                            description=f"High correlation ({corr:.3f}) with target '{target}'",
                            evidence={"correlation": float(corr), "target": target},
                            recommendation=f"Review '{feat}' — high correlation may indicate leakage",
                            confidence=0.7,
                        ))
                except Exception:
                    pass

    def _save_report(self, target_col: str):
        report = {
            "timestamp": datetime.now().isoformat(),
            "target_column": target_col,
            "total_issues": len(self.issues),
            "issues_by_severity": {
                sev: sum(1 for i in self.issues if i.severity == sev)
                for sev in ["critical", "high", "medium", "low"]
            },
            "issues": [
                {
                    "severity": i.severity,
                    "category": i.category,
                    "feature": i.feature,
                    "description": i.description,
                    "evidence": i.evidence,
                    "recommendation": i.recommendation,
                }
                for i in self.issues
            ],
        }
        output_file = self.output_dir / f"leakage_report_{datetime.now().strftime('%Y%m%d_%H%M%S')}.json"
        with open(output_file, "w") as f:
            json.dump(report, f, indent=2, default=str)
