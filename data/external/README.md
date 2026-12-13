# Bitext Customer Support Dataset

## Source
- **Dataset**: Bitext Sample Customer Support Training Dataset
- **File**: `Bitext_Sample_Customer_Support_Training_Dataset_27K_responses-v11.csv`
- **Rows**: 26,872
- **Purpose**: External NLP training/benchmark dataset for intent classification

## Important Disclaimer

**Bitext is used as an external NLP training/benchmark dataset and is not treated as genuine SupportFlow operational data.**

- Bitext records are NOT imported into the production MySQL tickets table
- Bitext is NOT mixed with historical_import SupportFlow tickets
- Bitext categories/intents do NOT represent real SupportFlow customer behavior
- Bitext is a synthetic/hybrid dataset designed for ML benchmarking

## Fields Used

| Field | Purpose |
|-------|---------|
| `instruction` | Customer message text (input feature) |
| `category` | High-level support category (11 categories) |
| `intent` | Specific customer intent (27 intents) |

## Fields Deliberately Excluded

| Field | Reason |
|-------|--------|
| `response` | Agent response (output/reference, not an input feature) |
| `flags` | Data augmentation flags (not relevant to intent classification) |

## Preprocessing

1. Load raw CSV
2. Remove exact duplicate rows (if any)
3. Strip whitespace from text fields
4. Remove rows with empty/missing instructions
5. Output as Parquet to `data/processed/bitext_intent_dataset.parquet`

## Train/Test Methodology

- 70% training / 15% validation / 15% test
- Stratified split on intent label
- Fixed random seed (42) for reproducibility
- No record appears across multiple splits

## Intended Use

- Baseline intent classification model development
- Benchmark for future NLP model comparisons
- Category/intent taxonomy analysis
- NOT for production deployment without real data validation
