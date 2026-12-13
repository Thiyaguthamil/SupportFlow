#!/usr/bin/env python
"""
Training script for Ticket Category Classification.

Usage:
    python -m src.ml.train

Produces:
    - Trained model: models/category_classifier.pkl
    - Metadata: models/category_classifier_metadata.json
    - Training report: models/training_report.json
"""

import sys
import os
from pathlib import Path
from datetime import datetime
import json

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".."))

from src.ml.data import load_category_data, split_data
from src.ml.model import CategoryClassifier, compute_metrics


def main():
    print("=" * 60)
    print("SupportFlow — Ticket Category Classification Training")
    print("=" * 60)

    # 1. Load data
    print("\n[1/6] Loading data...")
    df = load_category_data()
    print(f"  Total samples: {len(df)}")
    print(f"  Categories: {df['category'].nunique()}")
    print(f"  Category distribution:")
    for cat, count in df["category"].value_counts().items():
        print(f"    {cat}: {count}")

    categories = sorted(df["category"].unique().tolist())

    # 2. Split data
    print("\n[2/6] Splitting data (70/15/15, stratified)...")
    train_df, val_df, test_df = split_data(df, test_size=0.15, val_size=0.15, random_state=42)
    print(f"  Train: {len(train_df)}")
    print(f"  Val:   {len(val_df)}")
    print(f"  Test:  {len(test_df)}")

    # 3. Train model
    print("\n[3/6] Training TF-IDF + Logistic Regression...")
    classifier = CategoryClassifier()
    val_metrics = classifier.train(train_df, val_df, categories)
    print(f"  Val Accuracy:    {val_metrics['accuracy']:.4f}")
    print(f"  Val Macro F1:    {val_metrics['macro_f1']:.4f}")
    print(f"  Val Weighted F1: {val_metrics['weighted_f1']:.4f}")

    # 4. Evaluate on test set
    print("\n[4/6] Evaluating on test set...")
    test_metrics = classifier.evaluate(test_df)
    print(f"  Test Accuracy:    {test_metrics['accuracy']:.4f}")
    print(f"  Test Macro F1:    {test_metrics['macro_f1']:.4f}")
    print(f"  Test Weighted F1: {test_metrics['weighted_f1']:.4f}")

    print(f"\n  Per-class metrics:")
    for cat, m in test_metrics["per_class"].items():
        print(f"    {cat}: P={m['precision']:.3f} R={m['recall']:.3f} F1={m['f1-score']:.3f} (n={m['support']})")

    print(f"\n  Confusion Matrix:")
    labels = test_metrics["confusion_matrix_labels"]
    cm = test_metrics["confusion_matrix"]
    header = "".join(f"{lbl[:8]:>9}" for lbl in labels)
    print(f"    {'':>8}{header}")
    for i, row_label in enumerate(labels):
        row = "".join(f"{cm[i][j]:>9}" for j in range(len(labels)))
        print(f"    {row_label[:8]:>8}{row}")

    # 5. Save model
    print("\n[5/6] Saving model...")
    model_path = classifier.save("category_classifier")
    print(f"  Model saved to: {model_path}")

    # 6. Save training report
    print("\n[6/6] Saving training report...")
    report = {
        "timestamp": datetime.now().isoformat(),
        "model_name": "tfidf_logreg_category",
        "dataset": {
            "total_samples": len(df),
            "train_samples": len(train_df),
            "val_samples": len(val_df),
            "test_samples": len(test_df),
            "n_categories": len(categories),
            "categories": categories,
            "split_strategy": "stratified 70/15/15 (historical_import, no reliable chronology)",
        },
        "val_metrics": {
            "accuracy": val_metrics["accuracy"],
            "macro_f1": val_metrics["macro_f1"],
            "weighted_f1": val_metrics["weighted_f1"],
        },
        "test_metrics": {
            "accuracy": test_metrics["accuracy"],
            "macro_precision": test_metrics["macro_precision"],
            "macro_recall": test_metrics["macro_recall"],
            "macro_f1": test_metrics["macro_f1"],
            "weighted_f1": test_metrics["weighted_f1"],
            "per_class": test_metrics["per_class"],
            "confusion_matrix": test_metrics["confusion_matrix"],
            "confusion_matrix_labels": test_metrics["confusion_matrix_labels"],
            "class_distribution": test_metrics["class_distribution"],
        },
        "error_analysis": _error_analysis(test_df, classifier, categories),
    }

    report_path = Path(__file__).parent.parent.parent / "models" / "training_report.json"
    with open(report_path, "w") as f:
        json.dump(report, f, indent=2, default=str)
    print(f"  Report saved to: {report_path}")

    # Quick inference demo
    print("\n" + "=" * 60)
    print("Quick Inference Demo")
    print("=" * 60)
    demo_subjects = [
        ("Refund request", "I need a refund for my recent purchase"),
        ("Technical issue", "My product is broken and won't turn on"),
        ("Cancellation", "I want to cancel my subscription immediately"),
        ("Product question", "Does this product support wireless connectivity?"),
        ("Billing", "Why was I charged twice for the same order?"),
    ]
    for label, desc in demo_subjects:
        result = classifier.predict_category(label, desc, top_k=3)
        print(f"\n  Input: '{label}' + '{desc[:50]}...'")
        print(f"  Predicted: {result['predicted_category']} (confidence: {result['confidence']:.3f})")
        for alt in result["top_k"][1:]:
            print(f"    Alternative: {alt['category']} ({alt['probability']:.3f})")

    print("\n" + "=" * 60)
    print("Training complete!")
    print("=" * 60)


def _error_analysis(test_df, classifier, categories):
    """Identify commonly confused category pairs."""
    X_test = classifier._prepare_text(test_df)
    y_true = test_df["category"].values
    y_pred = classifier.pipeline.predict(X_test)

    errors = []
    for i in range(len(y_true)):
        if y_true[i] != y_pred[i]:
            errors.append({
                "subject": test_df.iloc[i]["subject"],
                "true": y_true[i],
                "predicted": y_pred[i],
            })

    confusion_pairs = {}
    for err in errors:
        pair = (err["true"], err["predicted"])
        confusion_pairs[pair] = confusion_pairs.get(pair, 0) + 1

    top_confusions = sorted(confusion_pairs.items(), key=lambda x: x[1], reverse=True)[:10]
    return {
        "total_errors": len(errors),
        "error_rate": len(errors) / len(y_true) if len(y_true) > 0 else 0,
        "top_confused_pairs": [
            {"true": pair[0], "predicted": pair[1], "count": count}
            for pair, count in top_confusions
        ],
        "error_samples": errors[:20],
    }


if __name__ == "__main__":
    main()
