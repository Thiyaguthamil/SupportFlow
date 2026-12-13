"""
ML Prediction CLI — Advisory Intent Classification.

Long-lived child process that reads JSON from stdin and writes JSON to stdout.
Model is loaded once at startup. Used by backend/src/services/mlService.ts.

Protocol:
  - Input:  one JSON object per line on stdin
  - Output: one JSON object per line on stdout
  - Each request has an "id" field echoed back for request-response matching

Request format:
  {"id": "req-123", "text": "I want a refund"}

Response format:
  {"id": "req-123", "predicted_intent": "get_refund", "confidence": 0.94, "top_k": [...]}
"""

import sys
import os
import json
import time
import traceback
from pathlib import Path

# Add analytics/src to Python path so we can import ml modules
ANALYTICS_ROOT = Path(__file__).resolve().parent.parent
SRC_DIR = ANALYTICS_ROOT / "src"
sys.path.insert(0, str(SRC_DIR))

from ml.bitext_intent_model import IntentClassifier
from ml.bitext_mapping import CATEGORY_MAPPING, SUPPORTFLOW_CATEGORIES


# Intent → Bitext Category mapping (derived from the Bitext dataset)
INTENT_TO_CATEGORY = {
    # ACCOUNT
    "create_account": "ACCOUNT",
    "delete_account": "ACCOUNT",
    "edit_account": "ACCOUNT",
    "recover_password": "ACCOUNT",
    "registration_problems": "ACCOUNT",
    "switch_account": "ACCOUNT",
    # CANCEL
    "check_cancellation_fee": "CANCEL",
    # CONTACT
    "contact_customer_service": "CONTACT",
    "contact_human_agent": "CONTACT",
    # DELIVERY
    "delivery_options": "DELIVERY",
    "delivery_period": "DELIVERY",
    # FEEDBACK
    "complaint": "FEEDBACK",
    "review": "FEEDBACK",
    # INVOICE
    "check_invoice": "INVOICE",
    "get_invoice": "INVOICE",
    # ORDER
    "cancel_order": "ORDER",
    "change_order": "ORDER",
    "place_order": "ORDER",
    "track_order": "ORDER",
    # PAYMENT
    "check_payment_methods": "PAYMENT",
    "payment_issue": "PAYMENT",
    # REFUND
    "check_refund_policy": "REFUND",
    "get_refund": "REFUND",
    "track_refund": "REFUND",
    # SHIPPING
    "change_shipping_address": "SHIPPING",
    "set_up_shipping_address": "SHIPPING",
    # SUBSCRIPTION
    "newsletter_subscription": "SUBSCRIPTION",
}


def log_error(msg: str):
    """Log to stderr (does not interfere with stdout protocol)."""
    print(f"[ml_predict] {msg}", file=sys.stderr, flush=True)


def load_model() -> IntentClassifier:
    """Load the trained intent classifier."""
    model_dir = ANALYTICS_ROOT / "models"
    classifier = IntentClassifier(model_dir=model_dir)
    classifier.load("bitext_intent_classifier")
    log_error(f"Model loaded: {len(classifier.intents)} intents")
    return classifier


def map_intent_to_supportflow(intent: str) -> dict:
    """Map a predicted intent to a SupportFlow category."""
    bitext_category = INTENT_TO_CATEGORY.get(intent)
    if bitext_category is None:
        return {
            "bitextCategory": None,
            "supportflowCategory": None,
            "mapped": False,
        }

    mapping = CATEGORY_MAPPING.get(bitext_category)
    if mapping is None:
        return {
            "bitextCategory": bitext_category,
            "supportflowCategory": None,
            "mapped": False,
        }

    sf_category = mapping[0]  # First element is the SupportFlow category
    return {
        "bitextCategory": bitext_category,
        "supportflowCategory": sf_category,
        "mapped": sf_category is not None,
    }


def handle_request(classifier: IntentClassifier, request: dict) -> dict:
    """Process a single prediction request."""
    request_id = request.get("id", "unknown")
    text = request.get("text", "")

    if not text or not text.strip():
        return {
            "id": request_id,
            "error": "Text is required and must not be empty",
            "code": "INVALID_INPUT",
        }

    start = time.time()
    result = classifier.predict(text.strip(), top_k=3)
    latency_ms = round((time.time() - start) * 1000, 1)

    # Map intent to SupportFlow category
    category_mapping = map_intent_to_supportflow(result["predicted_intent"])

    # Map top_k intents to categories
    top_k_mapped = []
    for item in result["top_k"]:
        top_k_mapped.append({
            "intent": item["intent"],
            "confidence": round(item["probability"], 4),
            "supportflowCategory": map_intent_to_supportflow(item["intent"])["supportflowCategory"],
        })

    return {
        "id": request_id,
        "predictedIntent": result["predicted_intent"],
        "confidence": round(result["confidence"], 4),
        "topPredictions": top_k_mapped,
        "supportflowCategory": category_mapping["supportflowCategory"],
        "bitextCategory": category_mapping["bitextCategory"],
        "mapped": category_mapping["mapped"],
        "latencyMs": latency_ms,
    }


def main():
    """Main loop: read JSON from stdin, write JSON to stdout."""
    log_error("Starting ML prediction service")

    try:
        classifier = load_model()
    except Exception as e:
        log_error(f"Failed to load model: {e}")
        traceback.print_exc(file=sys.stderr)
        # Write error response for any incoming requests
        for line in sys.stdin:
            line = line.strip()
            if not line:
                continue
            try:
                req = json.loads(line)
                resp = {
                    "id": req.get("id", "unknown"),
                    "error": "Model unavailable",
                    "code": "MODEL_UNAVAILABLE",
                }
                print(json.dumps(resp), flush=True)
            except json.JSONDecodeError:
                pass
        return

    log_error("Model ready, listening on stdin")

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue

        try:
            request = json.loads(line)
        except json.JSONDecodeError as e:
            log_error(f"Invalid JSON: {e}")
            resp = {"id": "unknown", "error": "Invalid JSON", "code": "INVALID_JSON"}
            print(json.dumps(resp), flush=True)
            continue

        try:
            response = handle_request(classifier, request)
        except Exception as e:
            log_error(f"Prediction error: {e}")
            traceback.print_exc(file=sys.stderr)
            response = {
                "id": request.get("id", "unknown"),
                "error": "Prediction failed",
                "code": "PREDICTION_ERROR",
            }

        print(json.dumps(response), flush=True)


if __name__ == "__main__":
    main()
