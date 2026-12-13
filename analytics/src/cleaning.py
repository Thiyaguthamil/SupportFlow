"""
Data Cleaning Module for SupportFlow Data Engineering Pipeline.

This module performs data cleaning operations on the support ticket dataset,
including handling missing values, fixing invalid values, removing duplicates,
and applying business rule corrections.
"""

import pandas as pd
import numpy as np
import re
from typing import Dict, Any, List, Optional, Tuple
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
import json

from src.data_loader import load_tickets, load_messages, load_events, load_feedback


@dataclass
class CleaningAction:
    """Represents a cleaning action performed."""
    operation: str
    column: str
    description: str
    rows_affected: int
    details: str = ""


class DataCleaner:
    """Performs data cleaning operations on the support ticket dataset."""
    
    def __init__(self, output_dir: str = "data/cleaned"):
        self.output_dir = Path(output_dir)
        self.output_dir.mkdir(parents=True, exist_ok=True)
        self.actions: List[dict] = []
    
    def clean_tickets(self, df: pd.DataFrame) -> pd.DataFrame:
        """Clean the tickets dataframe."""
        df = df.copy()
        
        # 1. Remove exact duplicates
        df = self._remove_duplicates(df)
        
        # 2. Fix invalid categorical values
        df = self._fix_categorical_values(df)
        
        # 3. Fix invalid dates
        df = self._fix_dates(df)
        
        # 4. Handle missing values
        df = self._handle_missing_values(df)
        
        # 5. Fix business rule violations
        df = self._fix_business_rules(df)
        
        # 6. Fix text issues in description/subject
        df = self._clean_text_fields(df)
        
        # 6. Ensure data types
        df = self._ensure_data_types(df)
        
        return df
    
    def clean_messages(self, df: pd.DataFrame) -> pd.DataFrame:
        """Clean the messages dataframe."""
        df = df.copy()
        
        # Remove duplicates
        df = df.drop_duplicates()
        self._log_action("remove_duplicates", "all", "Removed exact duplicate messages", 
                        len(df) - len(df.drop_duplicates()))
        
        # Remove messages without ticket_id
        if 'ticket_id' in df.columns:
            before = len(df)
            df = df.dropna(subset=['ticket_id'])
            self._log_action("drop_missing_ticket_id", "ticket_id", 
                           "Removed messages without ticket_id", before - len(df))
        
        # Clean message text
        if 'message' in df.columns:
            df['message'] = df['message'].apply(self._clean_text)
            self._log_action("clean_message_text", "message", "Cleaned message text", len(df))
        
        return df
    
    def clean_events(self, df: pd.DataFrame) -> pd.DataFrame:
        """Clean the events dataframe."""
        df = df.copy()
        
        # Remove duplicates
        df = df.drop_duplicates()
        self._log_action("remove_duplicates", "all", "Removed exact duplicate events", 
                        len(df) - len(df.drop_duplicates()))
        
        # Parse JSON fields
        json_cols = ['old_value', 'new_value', 'metadata']
        for col in ['old_value', 'new_value', 'metadata']:
            if col in df.columns:
                df[col] = df[col].apply(self._parse_json_safe)
        
        return df
    
    def clean_feedback(self, df: pd.DataFrame) -> pd.DataFrame:
        """Clean the feedback dataframe."""
        df = df.copy()
        
        # Remove duplicates
        df = df.drop_duplicates()
        self._log_action("remove_duplicates", "all", "Removed exact duplicate feedback", 
                        len(df) - len(df.drop_duplicates()))
        
        # Fix ratings
        if 'rating' in df.columns:
            # Clamp ratings to 1-5
            before = df['rating'].copy()
            df['rating'] = df['rating'].clip(1, 5)
            changed = (before != df['rating']).sum()
            if changed > 0:
                self._log_action("clamp_ratings", "rating", 
                               f"Clamped {changed} ratings to 1-5 range", changed)
        
        return df
    
    def _remove_duplicates(self, df: pd.DataFrame) -> pd.DataFrame:
        """Remove exact duplicate rows."""
        before = len(df)
        df = df.drop_duplicates()
        removed = before - len(df)
        if removed > 0:
            self._log_action("remove_duplicates", "all", 
                           f"Removed {removed} exact duplicate rows", removed)
        return df
    
    def _fix_categorical_values(self, df: pd.DataFrame) -> pd.DataFrame:
        """Fix invalid categorical values."""
        df = df.copy()
        
        # Fix status
        if 'status' in df.columns:
            valid_statuses = ['open', 'assigned', 'in_progress', 'waiting_customer', 'resolved', 'closed']
            status_map = {
                'pending customer response': 'waiting_customer',
                'pending_customer_response': 'waiting_customer',
                'pending': 'waiting_customer',
                'new': 'open',
            }
            df['status'] = df['status'].str.lower().str.strip()
            df['status'] = df['status'].replace(status_map)
            # Map any remaining invalid to 'open'
            invalid_mask = ~df['status'].isin(['open', 'assigned', 'in_progress', 'waiting_customer', 'resolved', 'closed'])
            if invalid_mask.any():
                count = invalid_mask.sum()
                df.loc[invalid_mask, 'status'] = 'open'
                self._log_action("fix_status", "status", f"Fixed {count} invalid status values to 'open'", count)
        
        # Fix priority
        if 'priority' in df.columns:
            valid_priorities = ['low', 'medium', 'high', 'critical']
            priority_map = {
                'urgent': 'critical',
                'highest': 'critical',
                'lowest': 'low',
                'normal': 'medium',
            }
            df['priority'] = df['priority'].str.lower().str.strip()
            df['priority'] = df['priority'].replace(priority_map)
            invalid_mask = ~df['priority'].isin(valid_priorities)
            if invalid_mask.any():
                count = invalid_mask.sum()
                df.loc[invalid_mask, 'priority'] = 'medium'
                self._log_action("fix_priority", "priority", f"Fixed {count} invalid priority values to 'medium'", count)
        
        # Fix channel
        if 'channel' in df.columns:
            valid_channels = ['email', 'phone', 'chat', 'social_media']
            channel_map = {
                'social': 'social_media',
                'web': 'chat',
                'mail': 'email',
            }
            df['channel'] = df['channel'].str.lower().str.strip()
            df['channel'] = df['channel'].replace(channel_map)
            invalid_mask = ~df['channel'].isin(valid_channels)
            if invalid_mask.any():
                count = invalid_mask.sum()
                df.loc[invalid_mask, 'channel'] = 'email'
                self._log_action("fix_channel", "channel", f"Fixed {count} invalid channel values to 'email'", count)
        
        # Fix source
        if 'source' in df.columns:
            valid_sources = ['historical_import', 'live']
            source_map = {
                'imported': 'historical_import',
                'import': 'historical_import',
                'historical': 'historical_import',
                'new': 'live',
            }
            df['source'] = df['source'].str.lower().str.strip()
            df['source'] = df['source'].replace(source_map)
            invalid_mask = ~df['source'].isin(valid_sources)
            if invalid_mask.any():
                count = invalid_mask.sum()
                df.loc[invalid_mask, 'source'] = 'live'
                self._log_action("fix_source", "source", f"Fixed {count} invalid source values to 'live'", count)
        
        return df
    
    def _fix_dates(self, df: pd.DataFrame) -> pd.DataFrame:
        """Fix and parse date columns."""
        df = df.copy()
        
        date_cols = ['created_at', 'first_response_at', 'resolved_at', 'closed_at', 'updated_at', 
                     'created_at', 'first_response_at', 'resolved_at', 'closed_at', 'updated_at']
        date_cols = [c for c in date_cols if c in df.columns]
        
        for col in date_cols:
            if col in df.columns:
                # Parse dates, coerce errors to NaT
                df[col] = pd.to_datetime(df[col], errors='coerce')
                
                # Fix future dates - cap at current date
                now = pd.Timestamp.now()
                future_mask = df[col] > pd.Timestamp.now()
                if future_mask.any():
                    count = future_mask.sum()
                    df.loc[future_mask, col] = pd.Timestamp.now()
                    self._log_action("fix_future_date", col, f"Capped {count} future dates to now", count)
        
        return df
    
    def _handle_missing_values(self, df: pd.DataFrame) -> pd.DataFrame:
        """Handle missing values appropriately."""
        df = df.copy()
        
        # For categorical columns, fill with 'unknown'
        categorical_cols = ['product', 'category_name', 'channel', 'source', 'status', 'priority']
        for col in categorical_cols:
            if col in df.columns:
                missing = df[col].isna().sum()
                if missing > 0:
                    df[col] = df[col].fillna('unknown')
                    self._log_action("fill_missing", col, 
                                   f"Filled {missing} missing values with 'unknown'", missing)
        
        # For assigned_agent_id, keep as NaN (not all tickets are assigned)
        # For numeric columns, don't fill - keep NaN for analysis
        
        return df
    
    def _fix_business_rules(self, df: pd.DataFrame) -> pd.DataFrame:
        """Fix business rule violations."""
        df = df.copy()
        
        # Fix: Resolved tickets without resolved_at
        if 'status' in df.columns and 'resolved_at' in df.columns:
            mask = (df['status'] == 'resolved') & df['resolved_at'].isna()
            if mask.any():
                count = mask.sum()
                df.loc[mask, 'resolved_at'] = df.loc[mask, 'updated_at']
                # If updated_at also missing, use created_at
                still_missing = df.loc[mask, 'resolved_at'].isna()
                if still_missing.any():
                    df.loc[mask & still_missing, 'resolved_at'] = df.loc[mask & still_missing, 'created_at']
                self._log_action("fix_resolved_at", "resolved_at", 
                               f"Fixed {count} resolved tickets missing resolved_at", int(mask.sum()))
        
        # Fix: Closed tickets without closed_at
        if 'status' in df.columns and 'closed_at' in df.columns:
            mask = (df['status'] == 'closed') & df['closed_at'].isna()
            if mask.any():
                count = mask.sum()
                df.loc[mask, 'closed_at'] = df.loc[mask, 'updated_at']
                still_missing = df.loc[mask, 'closed_at'].isna()
                if still_missing.any():
                    df.loc[mask & still_missing, 'closed_at'] = df.loc[mask & still_missing, 'resolved_at']
                self._log_action("fix_closed_at", "closed_at", 
                               f"Fixed {count} closed tickets missing closed_at", int(mask.sum()))
        
        # Fix: Resolved before created
        if 'resolved_at' in df.columns and 'created_at' in df.columns:
            df['resolved_at'] = pd.to_datetime(df['resolved_at'], errors='coerce')
            df['created_at'] = pd.to_datetime(df['created_at'], errors='coerce')
            mask = (df['resolved_at'].notna()) & (df['created_at'].notna()) & (df['resolved_at'] < df['created_at'])
            if mask.any():
                count = mask.sum()
                df.loc[mask, 'resolved_at'] = df.loc[mask, 'created_at']
                self._log_action("fix_resolved_before_created", "resolved_at", 
                               f"Fixed {count} tickets resolved before creation", int(mask.sum()))
        
        return df
    
    def _clean_text_fields(self, df: pd.DataFrame) -> pd.DataFrame:
        """Clean text fields (subject, description, message)."""
        df = df.copy()
        
        text_cols = ['subject', 'description', 'message', 'resolution']
        for col in ['subject', 'description', 'resolution']:
            if col in df.columns:
                df[col] = df[col].apply(self._clean_text)
        
        return df
    
    def _clean_text(self, text: str) -> str:
        """Clean individual text field."""
        if pd.isna(text):
            return text
        
        text = str(text)
        # Remove extra whitespace
        text = re.sub(r'\s+', ' ', text)
        # Remove null bytes
        text = text.replace('\x00', '')
        # Strip
        text = text.strip()
        return text
    
    def _ensure_data_types(self, df: pd.DataFrame) -> pd.DataFrame:
        """Ensure columns have correct data types."""
        df = df.copy()
        
        # Ensure numeric columns
        numeric_cols = ['id', 'customer_id', 'category_id', 'assigned_agent_id', 'rating']
        for col in ['id', 'customer_id', 'category_id', 'assigned_agent_id']:
            if col in df.columns:
                df[col] = pd.to_numeric(df[col], errors='coerce').astype('Int64')
        
        if 'rating' in df.columns:
            df['rating'] = pd.to_numeric(df['rating'], errors='coerce')
        
        # Ensure boolean columns
        if 'is_internal' in df.columns:
            df['is_internal'] = df['is_internal'].astype(bool)
        if 'is_active' in df.columns:
            df['is_active'] = df['is_active'].astype(bool)
        
        return df
    
    def _parse_json_safe(self, val):
        """Safely parse JSON string."""
        if pd.isna(val):
            return None
        try:
            return json.loads(val)
        except (json.JSONDecodeError, TypeError):
            return None
    
    def _log_action(self, operation: str, column: str, description: str, rows_affected: int):
        """Log a cleaning action."""
        self.actions.append({
            "operation": operation,
            "column": column,
            "description": description,
            "rows_affected": rows_affected,
            "timestamp": datetime.now().isoformat()
        })
    
    def run_cleaning(self) -> Dict[str, pd.DataFrame]:
        """Run complete cleaning on all datasets."""
        print("Loading data...")
        tickets = load_tickets()
        messages = load_messages()
        events = load_events()
        feedback = load_feedback()
        
        print("Cleaning tickets...")
        tickets_clean = self.clean_tickets(tickets)
        
        print("Cleaning messages...")
        messages_clean = self.clean_messages(messages)
        
        print("Cleaning events...")
        events_clean = self.clean_events(events)
        
        print("Cleaning feedback...")
        feedback_clean = self.clean_feedback(feedback)
        
        # Save cleaned data
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        output_dir = self.output_dir / f"cleaned_{timestamp}"
        output_dir.mkdir(parents=True, exist_ok=True)
        
        tickets_clean.to_parquet(output_dir / "tickets_cleaned.parquet", index=False)
        messages_clean.to_parquet(output_dir / "messages_cleaned.parquet", index=False)
        events_clean.to_parquet(output_dir / "events_cleaned.parquet", index=False)
        feedback_clean.to_parquet(output_dir / "feedback_cleaned.parquet", index=False)
        
        # Save cleaning log
        log_file = output_dir / "cleaning_log.json"
        with open(log_file, 'w') as f:
            json.dump(self.actions, f, indent=2, default=str)
        
        print(f"\nCleaning complete! Saved to {output_dir}")
        print(f"Actions performed: {len(self.actions)}")
        
        return {
            "tickets": tickets_clean,
            "messages": messages_clean,
            "events": events_clean,
            "feedback": feedback_clean,
            "actions": self.actions
        }


def main():
    """Main entry point for data cleaning."""
    cleaner = DataCleaner()
    results = cleaner.run_cleaning()
    print("\nCleaning complete!")


if __name__ == "__main__":
    main()