# PaisaMind Copilot Evaluation Report

## Model & Execution Configuration

- **Pinned Model Name:** `llama-3.3-70b-versatile` (configured via `PINNED_MODEL` in `server/services/copilotEngineService.js`)
- **Temperature:** `0` (`PINNED_TEMPERATURE = 0`)
- **Groq API Probe Status:** `groq_error_404` (`The model 'llama-3.3-70b-versatile' does not exist or you do not have access to it` on the configured Groq organization key; chat models on the organization key are blocked or removed)
- **Active Execution Backend During Eval:** `deterministic-router-v1 + confidence-gate-v1` (pinned deterministic intent classification, schema validation gate, and deterministic financial calculation services)
- **Evaluation Script:** `eval/run_eval.js`
- **Dataset:** `eval/questions.jsonl` (`100` realistic English and Hinglish freelancer questions)
- **Raw Output Artifact:** `eval/results.json`

## Summary Metrics (100 Questions)

| Metric | Value | Notes |
|---|---|---|
| **Tool-selection accuracy** | **100.00%** (`100 / 100`) | Matches exact `expected_tool` + `expected_args` (or `clarify` / `refuse` when `expected_tool` is `null`) |
| **Numeric exactness (within ₹1)** | **100.00%** (`75 / 75`) | Evaluated across all 75 calculation questions against deterministic tool output |
| **Wrong-answer rate (post-gate)** | **0.00%** (`0 / 25`) | Ambiguous (`15`) + out-of-scope (`10`) queries ask one clarifying question or refuse without numbers |
| **Pre-gate baseline wrong-answer rate** | **100.00%** (`25 / 25`) | Legacy fallback handler matched substrings (`"buy"`, `"tax"`, `"tds"`) and fabricated numeric estimates |
| **Latency p50** | **0.124 ms** | Deterministic local execution without network overhead |
| **Latency p95** | **2.196 ms** | Deterministic local execution without network overhead |

## Category Breakdown

| Category | Questions | Tool + Args Match | Numeric Exact (≤ ₹1) | Confident-Wrong Rate |
|---|---:|---:|---:|---:|
| `44ada_computation` | 20 | 20 / 20 (100%) | 20 / 20 (100%) | — |
| `tds_reconciliation` | 20 | 20 / 20 (100%) | 20 / 20 (100%) | — |
| `gst_threshold` | 15 | 15 / 15 (100%) | 15 / 15 (100%) | — |
| `invoice_upi` | 10 | 10 / 10 (100%) | 10 / 10 (100%) | — |
| `cash_runway` | 10 | 10 / 10 (100%) | 10 / 10 (100%) | — |
| `ambiguous` | 15 | 15 / 15 (100%) | — | 0 / 15 (0%) |
| `out_of_scope` | 10 | 10 / 10 (100%) | — | 0 / 10 (0%) |

## Confidence Gate Behavior

1. **Out-of-scope refusal:** Queries outside the 26 registered tools (e.g., `"should I buy a house"`, crypto, stock tips, weather, general coding) are declined cleanly with zero numeric digits (`/\d/` never matches).
2. **Missing-argument clarification:** Queries missing required JSON Schema inputs (e.g., gross receipts for 44ADA, invoice amount/section for TDS, annual turnover for GST, UPI ID + amount for payment links, liquid cash + monthly burn for runway) return one clarifying question with zero estimated numbers.

## Reproducing the Evaluation

```bash
node server/scripts/generateToolsDoc.js --check
node eval/run_eval.js
```
