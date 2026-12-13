"""
Data Loading for Category Classification.

Reads directly from the source CSV. Normalizes category names to match
the database schema (title case). No database dependency required.
"""

import os
import pandas as pd
from typing import Tuple


CSV_PATH = os.path.join(
    os.path.dirname(__file__), "..", "..", "..",
    "customer_support_tickets.csv", "customer_support_tickets.csv",
)

CATEGORY_MAP = {
    "Refund request": "Refund Request",
    "Technical issue": "Technical Issue",
    "Cancellation request": "Cancellation Request",
    "Product inquiry": "Product Inquiry",
    "Billing inquiry": "Billing Inquiry",
}


def load_category_data(csv_path: str = CSV_PATH) -> pd.DataFrame:
    """Load ticket data for category classification from CSV.

    Returns DataFrame with columns:
        - subject (str)
        - description (str)
        - category (str, normalized)
        - source (str: 'historical_import' for all CSV rows)
    """
    df = pd.read_csv(csv_path)

    records = []
    for _, row in df.iterrows():
        subject = str(row.get("Ticket Subject", "")).strip()
        description = str(row.get("Ticket Description", "")).strip()
        raw_category = str(row.get("Ticket Type", "")).strip()
        category = CATEGORY_MAP.get(raw_category, raw_category)

        records.append({
            "subject": subject,
            "description": description,
            "category": category,
            "source": "historical_import",
        })

    return pd.DataFrame(records)


def get_text(subject: str, description: str) -> str:
    """Combine subject and description into a single text field."""
    subject = str(subject).strip() if subject else ""
    description = str(description).strip() if description else ""
    if subject and description:
        return f"{subject}. {description}"
    return subject or description


def split_data(
    df: pd.DataFrame,
    test_size: float = 0.15,
    val_size: float = 0.15,
    random_state: int = 42,
) -> Tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """Split data into train/val/test with stratification.

    Since all data is historical_import (no reliable chronology),
    we use stratified random splitting to preserve class distribution.
    """
    from sklearn.model_selection import train_test_split

    df = df.sample(frac=1, random_state=random_state).reset_index(drop=True)

    X_train_val, X_test, y_train_val, y_test = train_test_split(
        df[["subject", "description", "source"]],
        df["category"],
        test_size=test_size,
        random_state=random_state,
        stratify=df["category"],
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
    train["category"] = y_train.values

    val = X_val.copy()
    val["category"] = y_val.values

    test = X_test.copy()
    test["category"] = y_test.values

    return train, val, test
