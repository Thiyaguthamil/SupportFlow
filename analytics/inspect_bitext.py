import pandas as pd

df = pd.read_csv(r'C:\Users\TAMIL\OneDrive\Documents\Bitext_Sample_Customer_Support_Training_Dataset_27K_responses-v11.csv')

print("=== Category distribution ===")
cat_dist = df['category'].value_counts()
for cat, count in cat_dist.items():
    print(f"  {cat:25s}: {count:5d} ({count/len(df)*100:.1f}%)")
print(f"  Total categories: {len(cat_dist)}")

print()
print("=== Intent distribution ===")
intent_dist = df['intent'].value_counts()
for intent, count in intent_dist.items():
    print(f"  {intent:35s}: {count:5d} ({count/len(df)*100:.1f}%)")
print(f"  Total intents: {len(intent_dist)}")

print()
print("=== Flags distribution ===")
flag_dist = df['flags'].value_counts()
for flag, count in flag_dist.items():
    print(f"  {flag:10s}: {count:5d} ({count/len(df)*100:.1f}%)")

print()
print("=== Instruction length stats ===")
lens = df['instruction'].str.len()
print(f"  Mean: {lens.mean():.0f}")
print(f"  Median: {lens.median():.0f}")
print(f"  Min: {lens.min()}")
print(f"  Max: {lens.max()}")
print(f"  Std: {lens.std():.0f}")

print()
print("=== Shortest instructions ===")
shortest = df.nsmallest(5, 'instruction')
for _, row in shortest.iterrows():
    print(f"  [{row['instruction']}] -> {row['intent']}")

print()
print("=== Longest instructions ===")
longest = df.nlargest(3, 'instruction')
for _, row in longest.iterrows():
    val = row['instruction'][:120]
    print(f"  [{val}...] -> {row['intent']}")

print()
print("=== Intent per category ===")
for cat in sorted(df['category'].unique()):
    intents = df[df['category'] == cat]['intent'].unique()
    print(f"  {cat}: {len(intents)} intents -> {list(intents)}")

print()
print("=== Duplicate instruction+intent pairs ===")
dup_pairs = df.duplicated(subset=['instruction', 'intent'], keep=False)
print(f"  Count: {dup_pairs.sum()}")

print()
print("=== Duplicate instructions (any intent) ===")
dup_inst = df.duplicated(subset=['instruction'], keep=False)
print(f"  Count: {dup_inst.sum()}")
if dup_inst.sum() > 0:
    examples = df[dup_inst].head(6)
    for _, row in examples.iterrows():
        inst = row['instruction'][:80]
        print(f"  [{inst}] -> {row['intent']}")
