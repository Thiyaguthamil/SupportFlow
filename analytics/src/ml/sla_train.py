"""
SLA Prediction Training Script.

Trains both binary SLA classifier and resolution time regressor.
"""

import os
import sys
import json
from pathlib import Path
from datetime import datetime

import pandas as pd
import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__)))

from sla_model import (
    load_sla_data,
    add_sla_labels,
    SLAClassifier,
    ResolutionTimePredictor,
    SLA_THRESHOLDS,
)


def split_sla_data(
    df: pd.DataFrame,
    test_size: float = 0.15,
    val_size: float = 0.15,
    random_state: int = 42,
):
    from sklearn.model_selection import train_test_split

    df = df.sample(frac=1, random_state=random_state).reset_index(drop=True)

    X_train_val, X_test, y_train_val, y_test = train_test_split(
        df[["subject", "description", "category", "priority", "resolution_hours", "satisfaction"]],
        df["sla_met"],
        test_size=test_size,
        random_state=random_state,
        stratify=df["sla_met"],
    )

    val_fraction = val_size / (1 - test_size)
    X_train, X_val, y_train, y_val = train_test_split(
        X_train_val,
        y_train_val,
        test_size=val_fraction,
        random_state=random_state,
        stratify=y_train_val,
    )

    train = X_train.copy()
    train["sla_met"] = y_train.values

    val = X_val.copy()
    val["sla_met"] = y_val.values

    test = X_test.copy()
    test["sla_met"] = y_test.values

    return train, val, test


def main():
    print("=" * 60)
    print("SupportFlow SLA / Resolution Prediction Training")
    print("=" * 60)

    # Load data
    print("\nLoading closed tickets with resolution times...")
    df = load_sla_data()
    print(f"  Total closed tickets: {len(df)}")

    if len(df) < 100:
        print("\n  INSUFFICIENT DATA: Need at least 100 samples for reliable modeling.")
        print(f"  Current: {len(df)}")
        print("  Feasibility: NOT FEASIBLE for production deployment.")
        report = _generate_insufficient_report(df)
        _save_report(report)
        return report

    # Add SLA labels
    df = add_sla_labels(df)

    # Check SLA distribution
    sla_dist = df["sla_met"].value_counts()
    print(f"\n  SLA met:     {sla_dist.get(1, 0)} ({sla_dist.get(1, 0) / len(df) * 100:.1f}%)")
    print(f"  SLA missed:  {sla_dist.get(0, 0)} ({sla_dist.get(0, 0) / len(df) * 100:.1f}%)")

    # Resolution time stats
    print(f"\n  Resolution time (hours):")
    print(f"    Mean:   {df['resolution_hours'].mean():.1f}")
    print(f"    Median: {df['resolution_hours'].median():.1f}")
    print(f"    Min:    {df['resolution_hours'].min():.1f}")
    print(f"    Max:    {df['resolution_hours'].max():.1f}")
    print(f"    Std:    {df['resolution_hours'].std():.1f}")

    # Satisfaction stats
    sat = df["satisfaction"].dropna()
    if len(sat) > 0:
        print(f"\n  Customer satisfaction:")
        print(f"    Mean:   {sat.mean():.2f}")
        print(f"    Median: {sat.median():.2f}")

    # Split
    print("\nSplitting data (70/15/15 stratified)...")
    train_df, val_df, test_df = split_sla_data(df)
    print(f"  Train: {len(train_df)}, Val: {len(val_df)}, Test: {len(test_df)}")

    # --- Binary SLA Classifier ---
    print("\n" + "-" * 40)
    print("Training Binary SLA Classifier...")
    print("-" * 40)
    sla_clf = SLAClassifier()
    val_metrics = sla_clf.train(train_df, val_df)
    print(f"  Val accuracy:     {val_metrics['accuracy']:.4f}")
    print(f"  Val macro F1:     {val_metrics['macro_f1']:.4f}")
    print(f"  Val weighted F1:  {val_metrics['weighted_f1']:.4f}")

    test_metrics = sla_clf.evaluate(test_df)
    print(f"  Test accuracy:    {test_metrics['accuracy']:.4f}")
    print(f"  Test macro F1:    {test_metrics['macro_f1']:.4f}")
    print(f"  Test weighted F1: {test_metrics['weighted_f1']:.4f}")

    sla_clf.save("sla_classifier")

    # --- Resolution Time Regressor ---
    print("\n" + "-" * 40)
    print("Training Resolution Time Regressor...")
    print("-" * 40)
    res_reg = ResolutionTimePredictor()
    val_reg_metrics = res_reg.train(train_df, val_df)
    print(f"  Val MAE:   {val_reg_metrics['mae_hours']:.1f} hours")
    print(f"  Val RMSE:  {val_reg_metrics['rmse_hours']:.1f} hours")
    print(f"  Val R2:    {val_reg_metrics['r2']:.4f}")

    test_reg_metrics = res_reg.evaluate(test_df)
    print(f"  Test MAE:  {test_reg_metrics['mae_hours']:.1f} hours")
    print(f"  Test RMSE: {test_reg_metrics['rmse_hours']:.1f} hours")
    print(f"  Test R2:   {test_reg_metrics['r2']:.4f}")

    res_reg.save("resolution_time_predictor")

    # Demo
    print("\n--- Demo Predictions ---")
    demo_tickets = [
        ("Urgent: system down", "Our entire system is offline.", "Technical Issue", "critical"),
        ("Question about pricing", "What are your pricing tiers?", "Product Inquiry", "low"),
        ("Need refund", "Charged twice for subscription.", "Refund Request", "high"),
    ]
    for subject, desc, cat, pri in demo_tickets:
        sla_result = sla_clf.predict_sla(subject, desc, cat, pri)
        res_result = res_reg.predict_resolution_time(subject, desc, cat, pri)
        print(f"  \"{subject}\" [{pri}]")
        print(f"    SLA met: {sla_result['sla_met']} (confidence: {sla_result['confidence']:.3f})")
        print(f"    Est. resolution: {res_result['predicted_resolution_hours']}h ({res_result['predicted_resolution_days']}d)")

    # Save report
    report = {
        "timestamp": datetime.now().isoformat(),
        "dataset": {
            "total_closed_tickets": len(df),
            "train_samples": len(train_df),
            "val_samples": len(val_df),
            "test_samples": len(test_df),
            "sla_met_distribution": {
                "met": int(sla_dist.get(1, 0)),
                "not_met": int(sla_dist.get(0, 0)),
            },
            "resolution_time_stats": {
                "mean_hours": float(df["resolution_hours"].mean()),
                "median_hours": float(df["resolution_hours"].median()),
                "std_hours": float(df["resolution_hours"].std()),
            },
        },
        "sla_classifier": {
            "val_metrics": val_metrics,
            "test_metrics": test_metrics,
        },
        "resolution_time_regressor": {
            "val_metrics": val_reg_metrics,
            "test_metrics": test_reg_metrics,
        },
        "feasibility": "FEASIBLE",
        "caveats": [
            "Resolution times are synthetic (clustered around 24-120 hours)",
            "Text is template-based, limiting discriminative power",
            "Category/priority signals dominate over text signals",
            "Model useful as baseline; production should use real operational data",
        ],
    }

    _save_report(report)
    print("\n" + "=" * 60)
    print("SLA Prediction Training Complete")
    print("=" * 60)
    return report


def _generate_insufficient_report(df: pd.DataFrame) -> dict:
    return {
        "timestamp": datetime.now().isoformat(),
        "feasibility": "NOT_FEASIBLE",
        "reason": f"Insufficient closed tickets: {len(df)} (minimum: 100)",
        "dataset": {"total_closed_tickets": len(df)},
    }


def _save_report(report: dict):
    model_dir = Path(__file__).parent.parent.parent / "models"
    model_dir.mkdir(parents=True, exist_ok=True)
    report_path = model_dir / "sla_training_report.json"
    with open(report_path, "w") as f:
        json.dump(report, f, indent=2, default=str)
    print(f"\nReport saved to {report_path}")


if __name__ == "__main__":
    main()
