#!/usr/bin/env python
"""
Pipeline Orchestrator for SupportFlow Data Engineering Pipeline.

Loads data once from the database, then passes DataFrames through each step:
  raw data -> profiling -> quality -> cleaning -> normalization -> features -> leakage -> ML dataset
"""

import argparse
import sys
import os
from datetime import datetime
from pathlib import Path
from typing import Dict, Any, List, Optional
import json
import pandas as pd

sys.path.insert(0, os.path.join(os.path.dirname(__file__)))

from src.data_loader import load_tickets, load_messages, load_events, load_feedback
from src.profiling import DataProfiler
from src.quality import DataQualityChecker
from src.cleaning import DataCleaner
from src.normalization import DataNormalizer
from src.features import FeatureEngineer
from src.leakage import LeakageAnalyzer
from src.ml_dataset import MLReadyDataset


class PipelineOrchestrator:
    """Orchestrates the complete data engineering pipeline with single-load architecture."""

    def __init__(self, output_base: str = "data/pipeline"):
        self.output_base = Path(output_base)
        self.output_base.mkdir(parents=True, exist_ok=True)
        self.timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        self.run_dir = self.output_base / f"run_{self.timestamp}"
        self.run_dir.mkdir(parents=True, exist_ok=True)
        self.pipeline_log: List[Dict[str, Any]] = []

    def _log_step(self, step: str, status: str, details: Optional[Dict[str, Any]] = None):
        entry = {
            "step": step,
            "status": status,
            "timestamp": datetime.now().isoformat(),
            "details": details or {},
        }
        self.pipeline_log.append(entry)
        print(f"[{entry['timestamp']}] {step}: {status}")
        if details:
            for k, v in details.items():
                print(f"  {k}: {v}")

    def run_profiling(self, raw_data: Dict[str, pd.DataFrame]) -> Dict[str, Any]:
        self._log_step("profiling", "started")
        profiler = DataProfiler(output_dir=str(self.run_dir / "profiling"))
        profiler.profile_tickets(raw_data["tickets"])
        profiler.profile_messages(raw_data["messages"])
        profiler.profile_events(raw_data["events"])
        profiler.profile_feedback(raw_data["feedback"])
        profiler._cross_analysis(
            raw_data["tickets"], raw_data["messages"],
            raw_data["events"], raw_data["feedback"],
        )
        results = profiler.profile_results
        self._log_step("profiling", "completed", {"output_dir": str(profiler.output_dir)})
        return results

    def run_quality_checks(self, raw_data: Dict[str, pd.DataFrame]) -> Dict[str, Any]:
        self._log_step("quality_checks", "started")
        checker = DataQualityChecker(output_dir=str(self.run_dir / "quality"))
        all_issues = []
        all_issues.extend(checker.check_tickets(raw_data["tickets"]))
        all_issues.extend(checker.check_messages(raw_data["messages"]))
        all_issues.extend(checker.check_events(raw_data["events"]))
        all_issues.extend(checker.check_feedback(raw_data["feedback"]))
        checker.issues = all_issues
        checker.summary = checker._generate_summary()
        results = {"summary": checker.summary, "issues": [vars(i) for i in all_issues]}
        self._log_step("quality_checks", "completed", {"total_issues": checker.summary["total_issues"]})
        return results

    def run_cleaning(self, raw_data: Dict[str, pd.DataFrame]) -> Dict[str, pd.DataFrame]:
        self._log_step("cleaning", "started")
        cleaner = DataCleaner(output_dir=str(self.run_dir / "cleaned"))
        tickets = cleaner.clean_tickets(raw_data["tickets"])
        messages = cleaner.clean_messages(raw_data["messages"])
        events = cleaner.clean_events(raw_data["events"])
        feedback = cleaner.clean_feedback(raw_data["feedback"])
        cleaned = {"tickets": tickets, "messages": messages, "events": events, "feedback": feedback}
        self._log_step("cleaning", "completed", {"actions": len(cleaner.actions)})
        return cleaned

    def run_normalization(self, cleaned_data: Dict[str, pd.DataFrame]) -> Dict[str, pd.DataFrame]:
        self._log_step("normalization", "started")
        normalizer = DataNormalizer(output_dir=str(self.run_dir / "normalized"))
        tickets = normalizer.normalize_tickets(cleaned_data["tickets"])
        messages = normalizer.normalize_messages(cleaned_data["messages"])
        events = normalizer.normalize_events(cleaned_data["events"])
        feedback = normalizer.normalize_feedback(cleaned_data["feedback"])
        normalized = {"tickets": tickets, "messages": messages, "events": events, "feedback": feedback}
        self._log_step("normalization", "completed", {"actions": len(normalizer.actions)})
        return normalized

    def run_feature_engineering(self, normalized_data: Dict[str, pd.DataFrame]) -> pd.DataFrame:
        self._log_step("feature_engineering", "started")
        engineer = FeatureEngineer(output_dir=str(self.run_dir / "features"))
        features = engineer.create_ticket_features(
            normalized_data["tickets"], normalized_data["messages"],
            normalized_data["events"], normalized_data["feedback"],
        )
        self._log_step("feature_engineering", "completed", {"n_features": len(features.columns)})
        return features

    def run_leakage_analysis(self, features: pd.DataFrame) -> Dict[str, Any]:
        self._log_step("leakage_analysis", "started")
        analyzer = LeakageAnalyzer(output_dir=str(self.run_dir / "leakage"))
        issues = analyzer.analyze_leakage(features, "target_success")
        report = {
            "total_issues": len(issues),
            "issues": [
                {
                    "severity": i.severity,
                    "category": i.category,
                    "feature": i.feature,
                    "description": i.description,
                    "recommendation": i.recommendation,
                }
                for i in issues
            ],
        }
        self._log_step("leakage_analysis", "completed", {"total_issues": len(issues)})
        return report

    def run_ml_ready_dataset(self, features: pd.DataFrame, leakage_report: Dict[str, Any]) -> Dict[str, Any]:
        self._log_step("ml_ready_dataset", "started")
        dataset = MLReadyDataset(output_dir=str(self.run_dir / "ml_ready"))
        results = dataset.create_ml_ready_dataset_from_features(features, leakage_report)
        self._log_step("ml_ready_dataset", "completed")
        return results

    def run_full_pipeline(self) -> Dict[str, Any]:
        print(f"\n{'=' * 60}")
        print(f"SupportFlow Data Engineering Pipeline")
        print(f"Run ID: {self.timestamp}")
        print(f"Output Directory: {self.run_dir}")
        print(f"{'=' * 60}\n")

        start_time = datetime.now()

        try:
            # Step 0: Load data ONCE
            self._log_step("data_loading", "started")
            raw_data = {
                "tickets": load_tickets(),
                "messages": load_messages(),
                "events": load_events(),
                "feedback": load_feedback(),
            }
            self._log_step("data_loading", "completed", {
                "tickets": len(raw_data["tickets"]),
                "messages": len(raw_data["messages"]),
                "events": len(raw_data["events"]),
                "feedback": len(raw_data["feedback"]),
            })

            # Step 1: Profiling (read-only, operates on raw data)
            self.run_profiling(raw_data)

            # Step 2: Quality checks (read-only, operates on raw data)
            self.run_quality_checks(raw_data)

            # Step 3: Cleaning (produces cleaned DataFrames from raw)
            cleaned_data = self.run_cleaning(raw_data)

            # Step 4: Normalization (produces normalized DataFrames from cleaned)
            normalized_data = self.run_normalization(cleaned_data)

            # Step 5: Feature engineering (produces feature DataFrame from normalized)
            features = self.run_feature_engineering(normalized_data)

            # Step 6: Leakage analysis (read-only, operates on features)
            leakage_report = self.run_leakage_analysis(features)

            # Step 7: ML-ready dataset (produces final splits from features)
            self.run_ml_ready_dataset(features, leakage_report)

            end_time = datetime.now()
            duration = (end_time - start_time).total_seconds()

            self._log_step("pipeline", "completed", {"duration_seconds": duration})

            summary = {
                "run_id": self.timestamp,
                "start_time": start_time.isoformat(),
                "end_time": end_time.isoformat(),
                "duration_seconds": duration,
                "status": "success",
                "output_directory": str(self.run_dir),
                "steps_completed": [
                    "data_loading", "profiling", "quality_checks", "cleaning",
                    "normalization", "feature_engineering", "leakage_analysis", "ml_ready_dataset",
                ],
            }

            summary_file = self.run_dir / "pipeline_summary.json"
            with open(summary_file, "w") as f:
                json.dump(summary, f, indent=2, default=str)

            log_file = self.run_dir / "pipeline_log.json"
            with open(log_file, "w") as f:
                json.dump(self.pipeline_log, f, indent=2, default=str)

            print(f"\n{'=' * 60}")
            print(f"Pipeline completed successfully in {duration:.1f} seconds")
            print(f"Output directory: {self.run_dir}")
            print(f"{'=' * 60}\n")

            return {"status": "success", "run_dir": str(self.run_dir), "duration_seconds": duration}

        except Exception as e:
            end_time = datetime.now()
            duration = (end_time - start_time).total_seconds()

            self._log_step("pipeline", "failed", {"duration_seconds": duration, "error": str(e)})

            summary = {
                "run_id": self.timestamp,
                "start_time": start_time.isoformat(),
                "end_time": end_time.isoformat(),
                "duration_seconds": duration,
                "status": "failed",
                "error": str(e),
                "output_directory": str(self.run_dir),
            }

            summary_file = self.run_dir / "pipeline_summary.json"
            with open(summary_file, "w") as f:
                json.dump(summary, f, indent=2, default=str)

            log_file = self.run_dir / "pipeline_log.json"
            with open(log_file, "w") as f:
                json.dump(self.pipeline_log, f, indent=2, default=str)

            print(f"\n{'=' * 60}")
            print(f"Pipeline failed after {duration:.1f} seconds")
            print(f"Error: {e}")
            print(f"{'=' * 60}\n")

            raise


def main():
    parser = argparse.ArgumentParser(description="SupportFlow Data Engineering Pipeline")
    parser.add_argument(
        "step",
        nargs="?",
        default="full",
        choices=["full"],
        help="Pipeline step to run (default: full)",
    )
    parser.add_argument(
        "--output",
        default="data/pipeline",
        help="Base output directory (default: data/pipeline)",
    )
    args = parser.parse_args()
    orchestrator = PipelineOrchestrator(output_base=args.output)
    orchestrator.run_full_pipeline()


if __name__ == "__main__":
    main()
