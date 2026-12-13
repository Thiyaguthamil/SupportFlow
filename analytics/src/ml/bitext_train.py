"""
Bitext Intent Classification Training Script.

Trains a TF-IDF + Logistic Regression baseline for intent classification.
"""

import os
import sys
import json
from pathlib import Path
from datetime import datetime

import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split

sys.path.insert(0, os.path.join(os.path.dirname(__file__)))

from bitext_prepare import prepare, PROCESSED_DIR, RAW_CSV
from bitext_intent_model import IntentClassifier, compute_intent_metrics

MODEL_DIR = Path(__file__).parent.parent.parent / "models"


def split_data(
    df: pd.DataFrame,
    test_size: float = 0.15,
    val_size: float = 0.15,
    random_state: int = 42,
) -> tuple:
    """Stratified 70/15/15 split on intent."""
    df = df.sample(frac=1, random_state=random_state).reset_index(drop=True)

    X_train_val, X_test, y_train_val, y_test = train_test_split(
        df[["text", "category"]],
        df["intent"],
        test_size=test_size,
        random_state=random_state,
        stratify=df["intent"],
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
    train["intent"] = y_train.values

    val = X_val.copy()
    val["intent"] = y_val.values

    test = X_test.copy()
    test["intent"] = y_test.values

    return train, val, test


def main():
    print("=" * 60)
    print("SupportFlow Bitext Intent Classification Training")
    print("=" * 60)

    # Prepare dataset
    print("\nPreparing Bitext dataset...")
    df = prepare()

    # Split
    print("\nSplitting data (70/15/15 stratified)...")
    train_df, val_df, test_df = split_data(df)
    print(f"  Train: {len(train_df)}")
    print(f"  Val:   {len(val_df)}")
    print(f"  Test:  {len(test_df)}")

    # Check class balance
    intents = sorted(df["intent"].unique())
    print(f"\n  {len(intents)} intent classes")

    # Majority class baseline
    train_dist = train_df["intent"].value_counts()
    majority_class = train_dist.idxmax()
    majority_acc = train_dist.max() / len(train_df)
    print(f"  Majority class: {majority_class} ({majority_acc:.3f})")
    print(f"  Random baseline: {1 / len(intents):.3f}")

    # Train model
    print("\nTraining TF-IDF + Logistic Regression...")
    classifier = IntentClassifier()
    val_metrics = classifier.train(train_df, val_df, intents)

    print(f"\n  Val accuracy:     {val_metrics['accuracy']:.4f}")
    print(f"  Val macro F1:     {val_metrics['macro_f1']:.4f}")
    print(f"  Val weighted F1:  {val_metrics['weighted_f1']:.4f}")

    # Evaluate on test set
    print("\nEvaluating on test set...")
    test_metrics = classifier.evaluate(test_df)

    print(f"  Test accuracy:     {test_metrics['accuracy']:.4f}")
    print(f"  Test macro F1:     {test_metrics['macro_f1']:.4f}")
    print(f"  Test weighted F1:  {test_metrics['weighted_f1']:.4f}")

    # Per-intent breakdown
    print("\n  Per-intent results (sorted by F1):")
    sorted_intents = sorted(
        test_metrics["per_intent"].items(),
        key=lambda x: x[1]["f1-score"],
        reverse=True,
    )
    for intent, stats in sorted_intents:
        print(f"    {intent:35s}  P={stats['precision']:.3f}  R={stats['recall']:.3f}  "
              f"F1={stats['f1-score']:.3f}  N={stats['support']}")

    # Error analysis
    X_test = test_df["text"].tolist()
    y_true = test_df["intent"].values
    y_pred = classifier.pipeline.predict(X_test)

    errors = test_df[y_pred != y_true].copy()
    errors["predicted"] = y_pred[y_pred != y_true]
    errors["true_intent"] = y_true[y_pred != y_true]

    print(f"\n  Error analysis: {len(errors)} / {len(test_df)} misclassified "
          f"({len(errors) / len(test_df) * 100:.1f}%)")

    # Top confused pairs
    confusion_pairs = {}
    for _, row in errors.iterrows():
        pair = (row["true_intent"], row["predicted"])
        confusion_pairs[pair] = confusion_pairs.get(pair, 0) + 1

    sorted_pairs = sorted(confusion_pairs.items(), key=lambda x: x[1], reverse=True)
    print("\n  Top confused pairs:")
    for (true, pred), count in sorted_pairs[:10]:
        print(f"    {true:35s} -> {pred:35s}: {count}")

    # Show 10 incorrect predictions
    print("\n  Sample incorrect predictions:")
    for _, row in errors.head(10).iterrows():
        text = row["text"][:80]
        print(f"    Text: [{text}]")
        print(f"    Actual: {row['true_intent']}  |  Predicted: {row['predicted']}")
        print()

    # Demo predictions
    print("--- Demo Predictions ---")
    demo_texts = [
        "I want to cancel my order",
        "Where is my refund?",
        "I need to change my password",
        "How do I track my package?",
        "I was charged twice",
    ]
    for text in demo_texts:
        result = classifier.predict(text)
        print(f"  \"{text}\"")
        print(f"    Intent: {result['predicted_intent']} (confidence: {result['confidence']:.3f})")
        top3 = result["top_k"]
        top3_str = ", ".join(
            "{intent}({prob:.2f})".format(intent=t["intent"], prob=t["probability"])
            for t in top3
        )
        print(f"    Top 3: {top3_str}")
        print()

    # Save model
    model_dir = Path(__file__).parent.parent.parent / "models"
    model_dir.mkdir(parents=True, exist_ok=True)
    classifier.save("bitext_intent_classifier")
    print(f"Model saved to {model_dir / 'bitext_intent_classifier.pkl'}")

    # Save report
    report = {
        "timestamp": datetime.now().isoformat(),
        "model_name": "tfidf_logreg_intent",
        "dataset": {
            "name": "Bitext Customer Support",
            "source": str(RAW_CSV),
            "total_samples": len(df),
            "train_samples": len(train_df),
            "val_samples": len(val_df),
            "test_samples": len(test_df),
            "n_intents": len(intents),
            "intents": intents,
            "split_strategy": "stratified 70/15/15 (random_state=42)",
        },
        "baselines": {
            "majority_class": majority_class,
            "majority_accuracy": float(majority_acc),
            "random_accuracy": float(1 / len(intents)),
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

    report_path = model_dir / "bitext_intent_training_report.json"
    with open(report_path, "w") as f:
        json.dump(report, f, indent=2, default=str)
    print(f"Report saved to {report_path}")

    print("\n" + "=" * 60)
    print("Bitext Intent Classification Training Complete")
    print("=" * 60)

    return report


if __name__ == "__main__":
    main()
