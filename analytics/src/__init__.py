"""
SupportFlow Analytics Package
"""

__version__ = "0.1.0"
__author__ = "SupportFlow Team"

from .profiling import DataProfiler
from .quality import DataQualityChecker, QualityIssue
from .cleaning import DataCleaner, CleaningAction
from .normalization import DataNormalizer, NormalizationAction
from .features import FeatureEngineer, FeatureEngineeringAction
from .leakage import LeakageAnalyzer, LeakageIssue
from .ml_dataset import MLReadyDataset, DatasetInfo

__all__ = [
    "DataProfiler",
    "DataQualityChecker",
    "QualityIssue",
    "DataCleaner",
    "CleaningAction",
    "DataNormalizer",
    "NormalizationAction",
    "FeatureEngineer",
    "FeatureEngineeringAction",
    "LeakageAnalyzer",
    "LeakageIssue",
    "MLReadyDataset",
    "DatasetInfo",
]
