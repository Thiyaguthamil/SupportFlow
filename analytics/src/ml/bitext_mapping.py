"""
Bitext → SupportFlow Category Mapping.

Maps Bitext categories to SupportFlow ticket categories where a legitimate
mapping exists. Unmapped categories are explicitly documented.
"""

from typing import Dict, Optional


# SupportFlow categories (from database schema)
SUPPORTFLOW_CATEGORIES = [
    "Billing Inquiry",
    "Cancellation Request",
    "Product Inquiry",
    "Refund Request",
    "Technical Issue",
]

# Bitext categories (from dataset)
BITEXT_CATEGORIES = [
    "ACCOUNT",
    "CANCEL",
    "CONTACT",
    "DELIVERY",
    "FEEDBACK",
    "INVOICE",
    "ORDER",
    "PAYMENT",
    "REFUND",
    "SHIPPING",
    "SUBSCRIPTION",
]


# Mapping configuration
# Each entry: bitext_category → (supportflow_category, confidence, reason)
CATEGORY_MAPPING: Dict[str, Optional[tuple]] = {
    "REFUND": (
        "Refund Request",
        "high",
        "Direct semantic match: Bitext REFUND maps to SupportFlow Refund Request",
    ),
    "CANCEL": (
        "Cancellation Request",
        "high",
        "Direct semantic match: Bitext CANCEL maps to SupportFlow Cancellation Request",
    ),
    "ORDER": (
        "Product Inquiry",
        "medium",
        "Partial match: Bitext ORDER covers order placement/tracking/status, "
        "closest SupportFlow equivalent is Product Inquiry",
    ),
    "INVOICE": (
        "Billing Inquiry",
        "high",
        "Direct semantic match: Bitext INVOICE maps to SupportFlow Billing Inquiry",
    ),
    "PAYMENT": (
        "Billing Inquiry",
        "high",
        "Direct semantic match: Bitext PAYMENT maps to SupportFlow Billing Inquiry",
    ),
    "ACCOUNT": (
        None,
        "unmapped",
        "No direct SupportFlow equivalent. ACCOUNT covers registration, "
        "password recovery, profile editing — not a ticket category in SupportFlow",
    ),
    "CONTACT": (
        None,
        "unmapped",
        "No direct SupportFlow equivalent. CONTACT covers reaching human agents — "
        "not a ticket category in SupportFlow",
    ),
    "DELIVERY": (
        None,
        "unmapped",
        "No direct SupportFlow equivalent. DELIVERY covers delivery periods, "
        "options — not a ticket category in SupportFlow",
    ),
    "FEEDBACK": (
        None,
        "unmapped",
        "No direct SupportFlow equivalent. FEEDBACK covers reviews and complaints — "
        "not a ticket category in SupportFlow",
    ),
    "SHIPPING": (
        None,
        "unmapped",
        "No direct SupportFlow equivalent. SHIPPING covers address changes, "
        "shipping options — not a ticket category in SupportFlow",
    ),
    "SUBSCRIPTION": (
        None,
        "unmapped",
        "No direct SupportFlow equivalent. SUBSCRIPTION covers newsletter "
        "subscriptions — not a ticket category in SupportFlow",
    ),
}


def get_mapping() -> Dict[str, Dict[str, str]]:
    """Get the full mapping configuration."""
    result = {}
    for bitext_cat, mapping in CATEGORY_MAPPING.items():
        if mapping is None:
            result[bitext_cat] = {
                "supportflow_category": None,
                "confidence": "unmapped",
                "reason": CATEGORY_MAPPING[bitext_cat][2] if mapping is None else mapping[2],
            }
        else:
            sf_cat, confidence, reason = mapping
            result[bitext_cat] = {
                "supportflow_category": sf_cat,
                "confidence": confidence,
                "reason": reason,
            }
    return result


def map_category(bitext_category: str) -> Optional[str]:
    """Map a Bitext category to a SupportFlow category. Returns None if unmapped."""
    mapping = CATEGORY_MAPPING.get(bitext_category)
    if mapping is None:
        return None
    return mapping[0]


def get_mapped_intents() -> Dict[str, list]:
    """Get intents grouped by whether their category is mapped."""
    mapped = {}
    unmapped = {}
    for bitext_cat, mapping in CATEGORY_MAPPING.items():
        if mapping is not None:
            mapped[bitext_cat] = mapping[0]
        else:
            unmapped[bitext_cat] = True
    return {"mapped": mapped, "unmapped": list(unmapped.keys())}


def print_mapping_report():
    """Print a human-readable mapping report."""
    print("=" * 70)
    print("Bitext → SupportFlow Category Mapping")
    print("=" * 70)

    mapping = get_mapping()
    mapped_count = 0
    unmapped_count = 0

    for bitext_cat in sorted(mapping.keys()):
        info = mapping[bitext_cat]
        sf_cat = info["supportflow_category"]
        conf = info["confidence"]

        if sf_cat:
            print(f"\n  {bitext_cat:15s} → {sf_cat}")
            print(f"    Confidence: {conf}")
            print(f"    Reason: {info['reason']}")
            mapped_count += 1
        else:
            print(f"\n  {bitext_cat:15s} → UNMAPPED")
            print(f"    Reason: {info['reason']}")
            unmapped_count += 1

    print(f"\n{'=' * 70}")
    print(f"  Mapped: {mapped_count}/{len(mapping)} categories")
    print(f"  Unmapped: {unmapped_count}/{len(mapping)} categories")
    print("=" * 70)


if __name__ == "__main__":
    print_mapping_report()
