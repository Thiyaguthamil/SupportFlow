"""
Bitext Dataset Preparation.

Loads the raw Bitext CSV, performs data quality checks,
cleans the dataset, and outputs a Parquet file for ML training.
"""

import os
import json
from pathlib import Path
from datetime import datetime

import pandas as pd
import numpy as np


EXTERNAL_DIR = Path(__file__).resolve().parent.parent.parent.parent / "data" / "external"
PROCESSED_DIR = Path(__file__).resolve().parent.parent.parent.parent / "data" / "processed"
REPORTS_DIR = Path(__file__).resolve().parent.parent.parent.parent / "data" / "reports"

RAW_CSV = EXTERNAL_DIR / "Bitext_Sample_Customer_Support_Training_Dataset_27K_responses-v11.csv"
OUTPUT_PARQUET = PROCESSED_DIR / "bitext_intent_dataset.parquet"
QUALITY_REPORT = REPORTS_DIR / "bitext_quality_report.json"


def load_raw(csv_path: str = None) -> pd.DataFrame:
    """Load the raw Bitext CSV."""
    path = Path(csv_path) if csv_path else RAW_CSV
    df = pd.read_csv(path)
    return df


def profile_dataset(df: pd.DataFrame) -> dict:
    """Generate a profiling report for the raw dataset."""
    report = {
        "timestamp": datetime.now().isoformat(),
        "shape": {"rows": len(df), "columns": len(df.columns)},
        "columns": list(df.columns),
        "dtypes": {col: str(dtype) for col, dtype in df.dtypes.items()},
        "missing_values": {col: int(df[col].isnull().sum()) for col in df.columns},
        "missing_pct": {col: round(df[col].isnull().mean() * 100, 2) for col in df.columns},
        "full_duplicates": int(df.duplicated().sum()),
        "category_distribution": df["category"].value_counts().to_dict(),
        "intent_distribution": df["intent"].value_counts().to_dict(),
        "n_categories": int(df["category"].nunique()),
        "n_intents": int(df["intent"].nunique()),
        "instruction_length": {
            "mean": float(df["instruction"].str.len().mean()),
            "median": float(df["instruction"].str.len().median()),
            "min": int(df["instruction"].str.len().min()),
            "max": int(df["instruction"].str.len().max()),
            "std": float(df["instruction"].str.len().std()),
        },
        "duplicate_instruction_intent_pairs": int(
            df.duplicated(subset=["instruction", "intent"]).sum()
        ),
        "duplicate_instructions_any_intent": int(
            df.duplicated(subset=["instruction"]).sum()
        ),
    }
    return report


def clean_dataset(df: pd.DataFrame) -> tuple:
    """Clean the Bitext dataset. Returns (cleaned_df, decisions_log)."""
    decisions = []
    initial_rows = len(df)

    # Strip whitespace
    for col in ["instruction", "category", "intent", "response", "flags"]:
        if col in df.columns:
            df[col] = df[col].astype(str).str.strip()

    # Remove rows with empty instructions
    empty_mask = df["instruction"].str.len() == 0
    n_empty = empty_mask.sum()
    if n_empty > 0:
        df = df[~empty_mask].copy()
        decisions.append({
            "action": "removed_empty_instructions",
            "count": int(n_empty),
            "reason": "Empty instruction text cannot be used for classification",
        })

    # Remove rows where instruction is just whitespace
    whitespace_mask = df["instruction"].str.match(r"^\s+$")
    n_whitespace = whitespace_mask.sum()
    if n_whitespace > 0:
        df = df[~whitespace_mask].copy()
        decisions.append({
            "action": "removed_whitespace_only_instructions",
            "count": int(n_whitespace),
            "reason": "Whitespace-only instructions are not valid input",
        })

    # Remove exact duplicate rows
    n_before = len(df)
    df = df.drop_duplicates().reset_index(drop=True)
    n_removed = n_before - len(df)
    if n_removed > 0:
        decisions.append({
            "action": "removed_full_duplicates",
            "count": int(n_removed),
            "reason": "Exact duplicate rows removed to prevent train/test leakage",
        })

    # Document but DO NOT remove duplicate instructions with different intents
    dup_inst = df.duplicated(subset=["instruction"], keep=False)
    n_dup_inst = dup_inst.sum()
    if n_dup_inst > 0:
        decisions.append({
            "action": "documented_duplicate_instructions",
            "count": int(n_dup_inst),
            "reason": "Same instruction mapped to different intents — kept as valid multi-label cases",
        })

    # Select and rename columns for ML dataset
    df = df[["instruction", "category", "intent"]].copy()
    df.columns = ["text", "category", "intent"]

    decisions.append({
        "action": "final_dataset",
        "rows": len(df),
        "columns": list(df.columns),
    })

    return df, {
        "initial_rows": initial_rows,
        "final_rows": len(df),
        "rows_removed": initial_rows - len(df),
        "decisions": decisions,
    }


def save_dataset(df: pd.DataFrame, output_path: str = None) -> Path:
    """Save the cleaned dataset as Parquet."""
    path = Path(output_path) if output_path else OUTPUT_PARQUET
    path.parent.mkdir(parents=True, exist_ok=True)
    df.to_parquet(path, index=False)
    return path


def save_report(profile: dict, cleaning_log: dict, output_path: str = None) -> Path:
    """Save the quality report."""
    path = Path(output_path) if output_path else QUALITY_REPORT
    path.parent.mkdir(parents=True, exist_ok=True)

    report = {
        "profiling": profile,
        "cleaning": cleaning_log,
    }

    with open(path, "w") as f:
        json.dump(report, f, indent=2, default=str)
    return path


def prepare(csv_path: str = None) -> pd.DataFrame:
    """Full preparation pipeline. Returns cleaned DataFrame."""
    print("Loading raw Bitext dataset...")
    df = load_raw(csv_path)
    print(f"  Loaded {len(df)} rows")

    print("Profiling dataset...")
    profile = profile_dataset(df)
    print(f"  {profile['n_categories']} categories, {profile['n_intents']} intents")

    print("Cleaning dataset...")
    df_clean, cleaning_log = clean_dataset(df)
    print(f"  {cleaning_log['final_rows']} rows after cleaning ({cleaning_log['rows_removed']} removed)")

    print("Saving Parquet...")
    out_path = save_dataset(df_clean)
    print(f"  Saved to {out_path}")

    print("Saving quality report...")
    report_path = save_report(profile, cleaning_log)
    print(f"  Report saved to {report_path}")

    return df_clean


if __name__ == "__main__":
    prepare()
