"""
Priority Prediction Training Script.

Loads data, trains a TF-IDF + Logistic Regression model for priority
classification, and evaluates on a held-out test set.
"""

import os
import sys
import json
from pathlib import Path
from datetime import datetime

import pandas as pd
import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__)))

from data import load_category_data, split_data, CSV_PATH, CATEGORY_MAP
from priority_model import PriorityClassifier


PRIORITY_MAP = {
    "low": "low",
    "medium": "medium",
    "high": "high",
    "critical": "critical",
}


def load_priority_data(csv_path: str = CSV_PATH) -> pd.DataFrame:
    """Load ticket data for priority classification from CSV."""
    df = pd.read_csv(csv_path)

    records = []
    for _, row in df.iterrows():
        subject = str(row.get("Ticket Subject", "")).strip()
        description = str(row.get("Ticket Description", "")).strip()
        raw_priority = str(row.get("Ticket Priority", "")).strip().lower()
        priority = PRIORITY_MAP.get(raw_priority, raw_priority)

        records.append({
            "subject": subject,
            "description": description,
            "priority": priority,
            "source": "historical_import",
        })

    return pd.DataFrame(records)


def split_priority_data(
    df: pd.DataFrame,
    test_size: float = 0.15,
    val_size: float = 0.15,
    random_state: int = 42,
):
    """Split data into train/val/test with stratification on priority."""
    from sklearn.model_selection import train_test_split

    df = df.sample(frac=1, random_state=random_state).reset_index(drop=True)

    X_train_val, X_test, y_train_val, y_test = train_test_split(
        df[["subject", "description", "source"]],
        df["priority"],
        test_size=test_size,
        random_state=random_state,
        stratify=df["priority"],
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
    train["priority"] = y_train.values

    val = X_val.copy()
    val["priority"] = y_val.values

    test = X_test.copy()
    test["priority"] = y_test.values

    return train, val, test


def main():
    print("=" * 60)
    print("SupportFlow Priority Prediction Training")
    print("=" * 60)

    # Load data
    print("\nLoading priority data...")
    df = load_priority_data()
    print(f"  Total samples: {len(df)}")

    # Check class distribution
    class_dist = df["priority"].value_counts()
    print("\nClass distribution:")
    for cls, count in class_dist.items():
        print(f"  {cls}: {count} ({count / len(df) * 100:.1f}%)")

    # Baseline accuracy (majority class)
    majority_class = class_dist.idxmax()
    baseline_accuracy = class_dist.max() / len(df)
    print(f"\n  Majority class baseline: {majority_class} ({baseline_accuracy:.3f})")
    print(f"  Random baseline (4 classes): {1 / len(class_dist):.3f}")

    # Split data
    print("\nSplitting data (70/15/15 stratified)...")
    train_df, val_df, test_df = split_priority_data(df)
    print(f"  Train: {len(train_df)}")
    print(f"  Val:   {len(val_df)}")
    print(f"  Test:  {len(test_df)}")

    # Train model
    print("\nTraining TF-IDF + Logistic Regression...")
    classifier = PriorityClassifier()
    val_metrics = classifier.train(
        train_df, val_df, priorities=list(class_dist.index),
    )

    print(f"\n  Val accuracy:     {val_metrics['accuracy']:.4f}")
    print(f"  Val macro F1:     {val_metrics['macro_f1']:.4f}")
    print(f"  Val weighted F1:  {val_metrics['weighted_f1']:.4f}")

    # Evaluate on test set
    print("\nEvaluating on test set...")
    test_metrics = classifier.evaluate(test_df)

    print(f"  Test accuracy:     {test_metrics['accuracy']:.4f}")
    print(f"  Test macro F1:     {test_metrics['macro_f1']:.4f}")
    print(f"  Test weighted F1:  {test_metrics['weighted_f1']:.4f}")

    # Per-class breakdown
    print("\n  Per-class results:")
    for pri, stats in test_metrics["per_class"].items():
        print(f"    {pri:12s}  P={stats['precision']:.3f}  R={stats['recall']:.3f}  F1={stats['f1-score']:.3f}  N={stats['support']}")

    # Error analysis
    y_pred = classifier.pipeline.predict(classifier._prepare_text(test_df))
    y_true = test_df["priority"].values
    errors = test_df[y_pred != y_true].copy()
    errors["predicted"] = y_pred[y_pred != y_true]
    errors["true_priority"] = y_true[y_pred != y_true]

    print(f"\n  Error analysis: {len(errors)} / {len(test_df)} misclassified ({len(errors) / len(test_df) * 100:.1f}%)")

    # Top confused pairs
    confusion_pairs = {}
    for _, row in errors.iterrows():
        pair = (row["true_priority"], row["predicted"])
        confusion_pairs[pair] = confusion_pairs.get(pair, 0) + 1

    sorted_pairs = sorted(confusion_pairs.items(), key=lambda x: x[1], reverse=True)
    print("\n  Top confused pairs:")
    for (true, pred), count in sorted_pairs[:8]:
        print(f"    {true:12s} -> {pred:12s}: {count}")

    # Demo predictions
    print("\n--- Demo Predictions ---")
    demo_tickets = [
        ("Urgent: system down", "Our entire system is offline and we cannot process orders. This is critical."),
        ("Question about pricing", "What are your pricing tiers for the enterprise plan?"),
        ("Need refund", "I was charged twice for my subscription. Please refund the extra charge."),
        ("Cancel my account", "I want to cancel my subscription immediately and get a refund."),
    ]
    for subject, desc in demo_tickets:
        result = classifier.predict_priority(subject, desc)
        print(f"  \"{subject}\" -> {result['predicted_priority']} (confidence: {result['confidence']:.3f})")

    # Save model
    model_dir = Path(__file__).parent.parent.parent / "models"
    model_dir.mkdir(parents=True, exist_ok=True)
    classifier.save("priority_classifier")
    print(f"\nModel saved to {model_dir / 'priority_classifier.pkl'}")

    # Save report
    report = {
        "timestamp": datetime.now().isoformat(),
        "model_name": "tfidf_logreg_priority",
        "dataset": {
            "total_samples": len(df),
            "train_samples": len(train_df),
            "val_samples": len(val_df),
            "test_samples": len(test_df),
            "n_priorities": len(class_dist),
            "priorities": list(class_dist.index),
            "split_strategy": "stratified 70/15/15 (historical_import, no reliable chronology)",
        },
        "baselines": {
            "majority_class": majority_class,
            "majority_accuracy": float(baseline_accuracy),
            "random_accuracy": float(1 / len(class_dist)),
        },
        "val_metrics": {
            "accuracy": val_metrics["accuracy"],
            "macro_f1": val_metrics["macro_f1"],
            "weighted_f1": val_metrics["weighted_f1"],
        },
        "test_metrics": test_metrics,
        "error_analysis": {
            "total_errors": len(errors),
            "error_rate": len(errors) / len(test_df),
            "top_confused_pairs": [
                {"true": t, "predicted": p, "count": c}
                for (t, p), c in sorted_pairs[:10]
            ],
        },
    }

    report_path = model_dir / "priority_training_report.json"
    with open(report_path, "w") as f:
        json.dump(report, f, indent=2, default=str)
    print(f"Report saved to {report_path}")

    print("\n" + "=" * 60)
    print("Priority Prediction Training Complete")
    print("=" * 60)

    return report


if __name__ == "__main__":
    main()
