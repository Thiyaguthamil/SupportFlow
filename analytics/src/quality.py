"""
Data Quality Checks Module for SupportFlow Data Engineering Pipeline.

This module performs comprehensive data quality checks on the support ticket dataset,
identifying issues such as missing values, invalid values, duplicates, outliers,
and business rule violations.
"""

import pandas as pd
import numpy as np
from typing import Dict, Any, List, Tuple, Optional
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
import json

from src.data_loader import load_tickets, load_messages, load_events, load_feedback


@dataclass
class QualityIssue:
    """Represents a data quality issue."""
    severity: str  # 'critical', 'warning', 'info'
    category: str  # 'missing', 'invalid', 'duplicate', 'business_rule', 'outlier'
    column: str
    description: str
    affected_rows: int
    sample_values: List = field(default_factory=list)
    recommendation: str = ""


class DataQualityChecker:
    """Performs comprehensive data quality checks on the support ticket dataset."""
    
    def __init__(self, output_dir: str = "data/quality"):
        self.output_dir = Path(output_dir)
        self.output_dir.mkdir(parents=True, exist_ok=True)
        self.issues: List[QualityIssue] = []
        self.summary: Dict[str, Any] = {}
    
    def check_tickets(self, df: pd.DataFrame) -> List[QualityIssue]:
        """Run all quality checks on tickets dataframe."""
        issues = []
        
        # 1. Missing values check
        issues.extend(self._check_missing_values(df))
        
        # 2. Invalid values check
        issues.extend(self._check_invalid_values(df))
        
        # 3. Duplicate check
        issues.extend(self._check_duplicates(df))
        
        # 4. Business rule violations
        issues.extend(self._check_business_rules(df))
        
        # 5. Outlier detection
        issues.extend(self._check_outliers(df))
        
        # 6. Date consistency
        issues.extend(self._check_date_consistency(df))
        
        # 7. Data type consistency
        issues.extend(self._check_data_types(df))
        
        return issues
    
    def check_messages(self, df: pd.DataFrame) -> List[QualityIssue]:
        """Run quality checks on messages dataframe."""
        issues = []
        
        issues.extend(self._check_missing_values(df, "messages"))
        issues.extend(self._check_duplicates(df, "messages"))
        
        # Check for messages without valid ticket_id
        if 'ticket_id' in df.columns:
            missing_ticket = df['ticket_id'].isna().sum()
            if missing_ticket > 0:
                issues.append(QualityIssue(
                    severity="critical",
                    category="missing",
                    column="ticket_id",
                    description=f"{missing_ticket} messages missing ticket_id",
                    affected_rows=int(missing_ticket),
                    recommendation="Remove or assign messages without ticket_id"
                ))
        
        return issues
    
    def check_events(self, df: pd.DataFrame) -> List[QualityIssue]:
        """Run quality checks on events dataframe."""
        issues = []
        issues.extend(self._check_missing_values(df, "events"))
        issues.extend(self._check_duplicates(df, "events"))
        return issues
    
    def check_feedback(self, df: pd.DataFrame) -> List[QualityIssue]:
        """Run quality checks on feedback dataframe."""
        issues = []
        issues.extend(self._check_missing_values(df, "feedback"))
        issues.extend(self._check_duplicates(df, "feedback"))
        
        # Rating validation
        if 'rating' in df.columns:
            invalid_rating = df[~df['rating'].between(1, 5)]
            if len(invalid_rating) > 0:
                issues.append(QualityIssue(
                    severity="critical",
                    category="invalid",
                    column="rating",
                    description=f"{len(invalid_rating)} feedback entries with invalid rating (not 1-5)",
                    affected_rows=len(invalid_rating),
                    sample_values=invalid_rating['rating'].unique().tolist()[:10],
                    recommendation="Ensure ratings are between 1 and 5"
                ))
        
        return issues
    
    def _check_missing_values(self, df: pd.DataFrame, table_name: str = "") -> List[QualityIssue]:
        """Check for missing values in all columns."""
        issues = []
        missing = df.isnull().sum()
        total_rows = len(df)
        
        for col, count in missing.items():
            if count > 0:
                pct = (count / total_rows) * 100
                severity = "critical" if pct > 50 else "warning" if pct > 10 else "info"
                issues.append(QualityIssue(
                    severity=severity,
                    category="missing",
                    column=col,
                    description=f"Column '{col}' has {count} missing values ({pct:.1f}%)",
                    affected_rows=int(count),
                    recommendation=self._get_missing_recommendation(col, pct)
                ))
        return issues
    
    def _get_missing_recommendation(self, col: str, pct: float) -> str:
        if pct > 50:
            return f"Column '{col}' is mostly missing. Consider dropping or imputing with domain knowledge."
        elif pct > 10:
            return f"Consider imputation strategy for '{col}' (median for numeric, mode for categorical)."
        return f"Monitor '{col}' missing values. May be acceptable depending on context."
    
    def _check_duplicates(self, df: pd.DataFrame, table_name: str = "") -> List[QualityIssue]:
        """Check for duplicate rows."""
        issues = []
        dup_count = df.duplicated().sum()
        if dup_count > 0:
            issues.append(QualityIssue(
                severity="warning",
                category="duplicate",
                column="all",
                description=f"Found {dup_count} duplicate rows ({dup_count/len(df)*100:.1f}%)",
                affected_rows=int(dup_count),
                recommendation="Investigate and remove exact duplicates"
            ))
        
        # Check for duplicate primary keys if 'id' exists
        if 'id' in df.columns:
            id_dups = df['id'].duplicated().sum()
            if id_dups > 0:
                issues.append(QualityIssue(
                    severity="critical",
                    category="duplicate",
                    column="id",
                    description=f"Found {id_dups} duplicate IDs",
                    affected_rows=int(id_dups),
                    recommendation="Primary key 'id' must be unique. Investigate source."
                ))
        return issues
    
    def _check_invalid_values(self, df: pd.DataFrame) -> List[QualityIssue]:
        """Check for invalid values in categorical columns."""
        issues = []
        
        # Valid values for status
        valid_statuses = ['open', 'assigned', 'in_progress', 'waiting_customer', 'resolved', 'closed']
        if 'status' in df.columns:
            invalid = df[~df['status'].isin(valid_statuses)]
            if len(invalid) > 0:
                issues.append(QualityIssue(
                    severity="critical",
                    category="invalid",
                    column="status",
                    description=f"Invalid status values found",
                    affected_rows=len(invalid),
                    sample_values=invalid['status'].unique().tolist(),
                    recommendation=f"Status must be one of: {valid_statuses}"
                ))
        
        # Valid priorities
        valid_priorities = ['low', 'medium', 'high', 'critical']
        if 'priority' in df.columns:
            invalid = df[~df['priority'].isin(valid_priorities)]
            if len(invalid) > 0:
                issues.append(QualityIssue(
                    severity="critical",
                    category="invalid",
                    column="priority",
                    description=f"Invalid priority values found",
                    affected_rows=len(invalid),
                    sample_values=invalid['priority'].unique().tolist(),
                    recommendation=f"Priority must be one of: {valid_priorities}"
                ))
        
        # Valid channels
        valid_channels = ['email', 'phone', 'chat', 'social_media']
        if 'channel' in df.columns:
            invalid = df[~df['channel'].isin(valid_channels)]
            if len(invalid) > 0:
                issues.append(QualityIssue(
                    severity="warning",
                    category="invalid",
                    column="channel",
                    description=f"Invalid channel values found",
                    affected_rows=len(invalid),
                    sample_values=invalid['channel'].unique().tolist(),
                    recommendation=f"Channel must be one of: {valid_channels}"
                ))
        
        # Valid sources
        valid_sources = ['historical_import', 'live']
        if 'source' in df.columns:
            invalid = df[~df['source'].isin(valid_sources)]
            if len(invalid) > 0:
                issues.append(QualityIssue(
                    severity="warning",
                    category="invalid",
                    column="source",
                    description=f"Invalid source values found",
                    affected_rows=len(invalid),
                    sample_values=invalid['source'].unique().tolist(),
                    recommendation=f"Source must be one of: {valid_sources}"
                ))
        
        # Email format validation
        if 'customer_email' in df.columns:
            email_pattern = r'^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$'
            invalid_emails = df[df['customer_email'].notna() & ~df['customer_email'].str.match(email_pattern, na=False)]
            if len(invalid_emails) > 0:
                issues.append(QualityIssue(
                    severity="warning",
                    category="invalid",
                    column="customer_email",
                    description=f"Invalid email format",
                    affected_rows=len(invalid_emails),
                    sample_values=invalid_emails['customer_email'].unique().tolist()[:10],
                    recommendation="Validate email format"
                ))
        
        return issues
    
    def _check_business_rules(self, df: pd.DataFrame) -> List[QualityIssue]:
        """Check business rule violations."""
        issues = []
        
        # Rule: Resolved tickets should have resolved_at
        if 'status' in df.columns and 'resolved_at' in df.columns:
            resolved_no_date = df[(df['status'] == 'resolved') & (df['resolved_at'].isna())]
            if len(resolved_no_date) > 0:
                issues.append(QualityIssue(
                    severity="critical",
                    category="business_rule",
                    column="resolved_at",
                    description=f"{len(resolved_no_date)} resolved tickets missing resolved_at timestamp",
                    affected_rows=len(resolved_no_date),
                    recommendation="All resolved tickets must have resolved_at timestamp"
                ))
        
        # Rule: Closed tickets should have closed_at
        if 'status' in df.columns and 'closed_at' in df.columns:
            closed_no_date = df[(df['status'] == 'closed') & (df['closed_at'].isna())]
            if len(closed_no_date) > 0:
                issues.append(QualityIssue(
                    severity="critical",
                    category="business_rule",
                    column="closed_at",
                    description=f"{len(closed_no_date)} closed tickets missing closed_at timestamp",
                    affected_rows=len(closed_no_date),
                    recommendation="All closed tickets must have closed_at timestamp"
                ))
        
        # Rule: Resolved/closed tickets should have resolution time after created_at
        if 'resolved_at' in df.columns and 'created_at' in df.columns:
            try:
                df_dt = df.copy()
                df_dt['created_at'] = pd.to_datetime(df_dt['created_at'], errors='coerce')
                df_dt['resolved_at'] = pd.to_datetime(df_dt['resolved_at'], errors='coerce')
                invalid_resolution = df_dt[
                    (df_dt['resolved_at'].notna()) & 
                    (df_dt['created_at'].notna()) & 
                    (df_dt['resolved_at'] < df_dt['created_at'])
                ]
                if len(invalid_resolution) > 0:
                    issues.append(QualityIssue(
                        severity="critical",
                        category="business_rule",
                        column="resolved_at",
                        description=f"{len(invalid_resolution)} tickets resolved before creation",
                        affected_rows=len(invalid_resolution),
                        recommendation="Resolution time must be after creation time"
                    ))
            except Exception:
                pass
        
        # Rule: Assigned tickets should have assigned_agent_id
        if 'status' in df.columns and 'assigned_agent_id' in df.columns:
            assigned_no_agent = df[
                (df['status'].isin(['assigned', 'in_progress'])) & 
                (df['assigned_agent_id'].isna())
            ]
            if len(assigned_no_agent) > 0:
                issues.append(QualityIssue(
                    severity="warning",
                    category="business_rule",
                    column="assigned_agent_id",
                    description=f"{len(assigned_no_agent)} assigned/in_progress tickets missing agent assignment",
                    affected_rows=len(assigned_no_agent),
                    recommendation="All assigned/in_progress tickets should have an assigned agent"
                ))
        
        return issues
    
    def _check_outliers(self, df: pd.DataFrame) -> List[QualityIssue]:
        """Check for outliers in numeric columns."""
        issues = []
        
        numeric_cols = df.select_dtypes(include=[np.number]).columns
        for col in numeric_cols:
            if col in ['id', 'customer_id', 'category_id', 'assigned_agent_id']:
                continue  # Skip ID columns
            
            Q1 = df[col].quantile(0.25)
            Q3 = df[col].quantile(0.75)
            IQR = Q3 - Q1
            
            if IQR > 0:
                lower_bound = Q1 - 1.5 * IQR
                upper_bound = Q3 + 1.5 * IQR
                outliers = df[(df[col] < lower_bound) | (df[col] > upper_bound)]
                
                if len(outliers) > 0:
                    pct = len(outliers) / len(df) * 100
                    issues.append(QualityIssue(
                        severity="info" if pct < 5 else "warning",
                        category="outlier",
                        column=col,
                        description=f"{len(outliers)} outliers detected ({pct:.1f}%) using IQR method",
                        affected_rows=len(outliers),
                        sample_values=outliers[col].unique().tolist()[:10],
                        recommendation="Review outliers for data entry errors or genuine anomalies"
                    ))
        
        return issues
    
    def _check_date_consistency(self, df: pd.DataFrame) -> List[QualityIssue]:
        """Check date column consistency."""
        issues = []
        
        date_cols = ['created_at', 'first_response_at', 'resolved_at', 'closed_at', 'updated_at']
        date_cols = [c for c in date_cols if c in df.columns]
        
        try:
            df_dates = df[date_cols].apply(pd.to_datetime, errors='coerce')
            
            # Check for future dates
            now = pd.Timestamp.now()
            for col in date_cols:
                future_dates = df_dates[df_dates[col] > now]
                if len(future_dates) > 0:
                    issues.append(QualityIssue(
                        severity="warning",
                        category="business_rule",
                        column=col,
                        description=f"{len(future_dates)} records with future dates",
                        affected_rows=len(future_dates),
                        recommendation="Investigate future dates - may be data entry errors"
                    ))
            
            # Check chronological order
            if 'created_at' in df_dates.columns and 'first_response_at' in df_dates.columns:
                out_of_order = df_dates[
                    (df_dates['first_response_at'].notna()) & 
                    (df_dates['created_at'].notna()) & 
                    (df_dates['first_response_at'] < df_dates['created_at'])
                ]
                if len(out_of_order) > 0:
                    issues.append(QualityIssue(
                        severity="critical",
                        category="business_rule",
                        column="first_response_at",
                        description=f"{len(out_of_order)} tickets with first response before creation",
                        affected_rows=len(out_of_order),
                        recommendation="First response must be after creation"
                    ))
            
        except Exception as e:
            issues.append(QualityIssue(
                severity="info",
                category="business_rule",
                column="date_consistency",
                description=f"Date consistency check failed: {str(e)}",
                affected_rows=0,
                recommendation="Review date column formats"
            ))
        
        return issues
    
    def _check_data_types(self, df: pd.DataFrame) -> List[QualityIssue]:
        """Check data type consistency."""
        issues = []
        
        # Check if numeric columns have non-numeric values
        numeric_cols = ['customer_id', 'category_id', 'assigned_agent_id', 'id', 'rating']
        for col in numeric_cols:
            if col in df.columns:
                try:
                    pd.to_numeric(df[col], errors='raise')
                except (ValueError, TypeError):
                    non_numeric = df[pd.to_numeric(df[col], errors='coerce').isna() & df[col].notna()]
                    if len(non_numeric) > 0:
                        issues.append(QualityIssue(
                            severity="critical",
                            category="invalid",
                            column=col,
                            description=f"Non-numeric values in numeric column '{col}'",
                            affected_rows=len(non_numeric),
                            sample_values=non_numeric[col].unique().tolist()[:10],
                            recommendation=f"Column '{col}' should contain only numeric values"
                        ))
        
        return issues
    
    def run_all_checks(self) -> Dict[str, Any]:
        """Run all quality checks on all datasets."""
        print("Loading data...")
        tickets = load_tickets()
        messages = load_messages()
        events = load_events()
        feedback = load_feedback()
        
        print("Running quality checks...")
        all_issues = []
        
        print("Checking tickets...")
        all_issues.extend(self.check_tickets(tickets))
        
        print("Checking messages...")
        all_issues.extend(self.check_messages(messages))
        
        print("Checking events...")
        all_issues.extend(self.check_events(events))
        
        print("Checking feedback...")
        all_issues.extend(self.check_feedback(feedback))
        
        self.issues = all_issues
        
        # Generate summary
        self.summary = self._generate_summary()
        
        # Save results
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        output_file = self.output_dir / f"quality_report_{datetime.now().strftime('%Y%m%d_%H%M%S')}.json"
        
        report = {
            "timestamp": datetime.now().isoformat(),
            "summary": self.summary,
            "issues": [
                {
                    "severity": issue.severity,
                    "category": issue.category,
                    "column": issue.column,
                    "description": issue.description,
                    "affected_rows": issue.affected_rows,
                    "sample_values": issue.sample_values[:10] if issue.sample_values else [],
                    "recommendation": issue.recommendation
                }
                for issue in self.issues
            ]
        }
        
        with open(output_file, 'w') as f:
            json.dump(report, f, indent=2, default=str)
        
        print(f"\nQuality report saved to {output_file}")
        print(f"Total issues found: {len(self.issues)}")
        print(f"  Critical: {sum(1 for i in self.issues if i.severity == 'critical')}")
        print(f"  Warning: {sum(1 for i in self.issues if i.severity == 'warning')}")
        print(f"  Info: {sum(1 for i in self.issues if i.severity == 'info')}")
        
        return report
    
    def _generate_summary(self) -> Dict[str, Any]:
        """Generate summary statistics."""
        return {
            "total_issues": len(self.issues),
            "by_severity": {
                "critical": sum(1 for i in self.issues if i.severity == "critical"),
                "warning": sum(1 for i in self.issues if i.severity == "warning"),
                "info": sum(1 for i in self.issues if i.severity == "info")
            },
            "by_category": {
                cat: sum(1 for i in self.issues if i.category == cat)
                for cat in ["missing", "invalid", "duplicate", "business_rule", "outlier"]
            }
        }


def main():
    """Main entry point for data quality checks."""
    checker = DataQualityChecker()
    results = checker.run_all_checks()
    print("\nQuality checks complete!")


if __name__ == "__main__":
    main()