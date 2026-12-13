"""
Data Profiling Module for SupportFlow Data Engineering Pipeline.

This module performs comprehensive data profiling on the support ticket dataset,
including statistical summaries, missing value analysis, distribution analysis,
and data type validation.
"""

import os
import json
import pandas as pd
import numpy as np
from typing import Dict, Any, List, Optional
from datetime import datetime
from pathlib import Path

from src.data_loader import load_tickets, load_messages, load_events, load_feedback


class DataProfiler:
    """Performs comprehensive data profiling on the support ticket dataset."""
    
    def __init__(self, output_dir: str = "data/profiling"):
        self.output_dir = Path(output_dir)
        self.output_dir.mkdir(parents=True, exist_ok=True)
        self.profile_results: Dict[str, Any] = {}
    
    def profile_tickets(self, df: pd.DataFrame) -> Dict[str, Any]:
        """Profile the tickets dataframe."""
        profile = {
            "shape": df.shape,
            "columns": list(df.columns),
            "dtypes": {col: str(dtype) for col, dtype in df.dtypes.items()},
            "memory_usage_mb": df.memory_usage(deep=True).sum() / 1024 / 1024,
            "missing_values": df.isnull().sum().to_dict(),
            "missing_percentage": (df.isnull().sum() / len(df) * 100).round(2).to_dict(),
            "duplicate_rows": int(df.duplicated().sum()),
            "unique_values": {col: int(df[col].nunique()) for col in df.columns},
        }
        
        # Numeric columns statistics
        numeric_cols = df.select_dtypes(include=[np.number]).columns
        if len(numeric_cols) > 0:
            profile["numeric_stats"] = df[numeric_cols].describe().to_dict()
        
        # Categorical columns statistics
        categorical_cols = df.select_dtypes(include=['object', 'category']).columns
        profile["categorical_stats"] = {}
        for col in categorical_cols:
            if col in df.columns:
                value_counts = df[col].value_counts()
                profile["categorical_stats"][col] = {
                    "unique_count": int(df[col].nunique()),
                    "top_values": value_counts.head(10).to_dict(),
                    "value_counts": value_counts.to_dict()
                }
        
        # Date columns analysis
        date_cols = [col for col in df.columns if 'date' in col.lower() or 'time' in col.lower() or 'at' in col.lower()]
        profile["date_analysis"] = {}
        for col in date_cols:
            if col in df.columns:
                try:
                    parsed = pd.to_datetime(df[col], errors='coerce')
                    profile["date_analysis"][col] = {
                        "parsed_count": int(parsed.notna().sum()),
                        "null_count": int(parsed.isna().sum()),
                        "min": str(parsed.min()) if parsed.notna().any() else None,
                        "max": str(parsed.max()) if parsed.notna().any() else None,
                        "range_days": int((parsed.max() - parsed.min()).days) if parsed.notna().any() else None
                    }
                except Exception as e:
                    profile["date_analysis"][col] = {"error": str(e)}
        
        return profile
    
    def profile_messages(self, df: pd.DataFrame) -> Dict[str, Any]:
        """Profile the messages dataframe."""
        profile = {
            "shape": df.shape,
            "columns": list(df.columns),
            "missing_values": df.isnull().sum().to_dict(),
            "unique_tickets": int(df['ticket_id'].nunique()) if 'ticket_id' in df.columns else 0,
            "unique_senders": int(df['sender_id'].nunique()) if 'sender_id' in df.columns else 0,
            "messages_per_ticket": {},
            "sender_role_distribution": {}
        }
        
        if 'ticket_id' in df.columns:
            msg_counts = df.groupby('ticket_id').size()
            profile["messages_per_ticket"] = {
                "mean": float(msg_counts.mean()),
                "median": float(msg_counts.median()),
                "min": int(msg_counts.min()),
                "max": int(msg_counts.max()),
                "std": float(msg_counts.std())
            }
        
        if 'role' in df.columns:
            profile["sender_role_distribution"] = df['role'].value_counts().to_dict()
        
        return profile
    
    def profile_events(self, df: pd.DataFrame) -> Dict[str, Any]:
        """Profile the events dataframe."""
        profile = {
            "shape": df.shape,
            "columns": list(df.columns),
            "missing_values": df.isnull().sum().to_dict(),
            "event_types": {}
        }
        
        if 'event_type' in df.columns:
            profile["event_types"] = df['event_type'].value_counts().to_dict()
        
        return profile
    
    def profile_feedback(self, df: pd.DataFrame) -> Dict[str, Any]:
        """Profile the feedback dataframe."""
        profile = {
            "shape": df.shape,
            "columns": list(df.columns),
            "missing_values": df.isnull().sum().to_dict(),
        }
        
        if 'rating' in df.columns:
            profile["rating_distribution"] = df['rating'].value_counts().sort_index().to_dict()
            profile["rating_stats"] = {
                "mean": float(df['rating'].mean()),
                "median": float(df['rating'].median()),
                "std": float(df['rating'].std())
            }
        
        return profile
    
    def run_profiling(self) -> Dict[str, Any]:
        """Run complete profiling on all datasets."""
        print("Loading data...")
        tickets = load_tickets()
        messages = load_messages()
        events = load_events()
        feedback = load_feedback()
        
        print("Profiling tickets...")
        self.profile_results["tickets"] = self.profile_tickets(tickets)
        
        print("Profiling messages...")
        self.profile_results["messages"] = self.profile_messages(messages)
        
        print("Profiling events...")
        self.profile_results["events"] = self.profile_events(events)
        
        print("Profiling feedback...")
        self.profile_results["feedback"] = self.profile_feedback(feedback)
        
        # Cross-dataset analysis
        print("Running cross-dataset analysis...")
        self.profile_results["cross_analysis"] = self._cross_analysis(tickets, messages, events, feedback)
        
        # Save results
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        output_file = self.output_dir / f"profile_report_{timestamp}.json"
        with open(output_file, 'w') as f:
            json.dump(self.profile_results, f, indent=2, default=str)
        
        print(f"Profile report saved to {output_file}")
        return self.profile_results
    
    def _cross_analysis(self, tickets: pd.DataFrame, messages: pd.DataFrame, 
                        events: pd.DataFrame, feedback: pd.DataFrame) -> Dict[str, Any]:
        """Perform cross-dataset analysis."""
        analysis = {}
        
        # Tickets with messages
        if 'ticket_id' in messages.columns and 'id' in tickets.columns:
            tickets_with_msgs = messages['ticket_id'].nunique()
            analysis["tickets_with_messages"] = int(tickets_with_msgs)
            analysis["tickets_without_messages"] = int(len(tickets) - tickets_with_msgs)
        
        # Tickets with feedback
        if 'ticket_id' in feedback.columns and 'id' in tickets.columns:
            tickets_with_feedback = feedback['ticket_id'].nunique()
            analysis["tickets_with_feedback"] = int(tickets_with_feedback)
        
        # Average messages per ticket by status
        if 'status' in tickets.columns and 'ticket_id' in messages.columns:
            msg_counts = messages.groupby('ticket_id').size()
            tickets_with_msgs = tickets[tickets['id'].isin(msg_counts.index)]
            if len(tickets_with_msgs) > 0:
                merged = tickets_with_msgs.merge(msg_counts.rename('msg_count'), left_on='id', right_index=True)
                analysis["avg_messages_by_status"] = merged.groupby('status')['msg_count'].mean().to_dict()
        
        # Response time analysis
        if 'first_response_at' in tickets.columns and 'created_at' in tickets.columns:
            try:
                tickets_dt = tickets.copy()
                tickets_dt['created_at'] = pd.to_datetime(tickets_dt['created_at'], errors='coerce')
                tickets_dt['first_response_at'] = pd.to_datetime(tickets_dt['first_response_at'], errors='coerce')
                tickets_dt['response_time_hours'] = (tickets_dt['first_response_at'] - tickets_dt['created_at']).dt.total_seconds() / 3600
                valid = tickets_dt['response_time_hours'].dropna()
                if len(valid) > 0:
                    analysis["response_time_hours"] = {
                        "mean": float(valid.mean()),
                        "median": float(valid.median()),
                        "min": float(valid.min()),
                        "max": float(valid.max()),
                        "std": float(valid.std())
                    }
            except Exception as e:
                analysis["response_time_error"] = str(e)
        
        return analysis


def main():
    """Main entry point for data profiling."""
    profiler = DataProfiler()
    results = profiler.run_profiling()
    print("\nProfiling complete!")
    print(f"Results keys: {list(results.keys())}")


if __name__ == "__main__":
    main()