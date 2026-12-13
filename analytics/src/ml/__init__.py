"""
SupportFlow ML Module — Category Classification, Priority Prediction,
SLA/Resolution Prediction, and Model Evaluation.
"""

from .model import CategoryClassifier, compute_metrics
from .data import load_category_data, split_data, get_text
from .priority_model import PriorityClassifier, compute_priority_metrics
from .sla_model import SLAClassifier, ResolutionTimePredictor, load_sla_data, add_sla_labels
from .evaluate import ModelEvaluator, ModelRegistry, register_all_models

__all__ = [
    "CategoryClassifier",
    "compute_metrics",
    "load_category_data",
    "split_data",
    "get_text",
    "PriorityClassifier",
    "compute_priority_metrics",
    "SLAClassifier",
    "ResolutionTimePredictor",
    "load_sla_data",
    "add_sla_labels",
    "ModelEvaluator",
    "ModelRegistry",
    "register_all_models",
]
