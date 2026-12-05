# PaisaMind Copilot Tool Contract

> Auto-generated from `server/tools/financialToolsRegistry.js` via `node server/scripts/generateToolsDoc.js`. Do not edit by hand.

**Total Registered Tools:** 26

| # | Tool Name | Category | Deterministic Function | Required Arguments |
|---|---|---|---|---|
| 1 | `get_financial_summary` | `financial_overview` | `services/runwayService.js#calculateCashRunway + services/healthEngineService.js#calculateDetailedHealthScore` | _None_ |
| 2 | `get_monthly_income` | `financial_overview` | `services/incomeVolatilityService.js#analyzeIncomeVolatility` | _None_ |
| 3 | `get_monthly_expenses` | `financial_overview` | `models/Expense.js#Expense.find` | _None_ |
| 4 | `get_spending_by_category` | `financial_overview` | `models/Expense.js#Expense.find` | _None_ |
| 5 | `get_cash_balance` | `cash_runway` | `services/runwayService.js#calculateCashRunway + services/netWorthService.js#calculateNetWorthAndDebt` | _None_ |
| 6 | `get_cashflow_forecast` | `cash_runway` | `services/forecastingService.js#generateCashFlowForecast` | _None_ |
| 7 | `get_upcoming_expenses` | `financial_overview` | `models/RecurringTransaction.js#RecurringTransaction.find + services/netWorthService.js#calculateNetWorthAndDebt` | _None_ |
| 8 | `get_recurring_expenses` | `financial_overview` | `services/recurringIntelligenceService.js#detectRecurringSubscriptions` | _None_ |
| 9 | `get_invoice_summary` | `invoice_upi` | `models/Invoice.js#Invoice.find` | _None_ |
| 10 | `get_invoice_risk` | `invoice_upi` | `services/invoiceRiskService.js#analyzeInvoiceRisk` | _None_ |
| 11 | `get_tax_estimate` | `tax_44ada` | `services/taxIntelligenceService.js#compareAllRegimes` | _None_ |
| 12 | `get_tax_reserve` | `tax_44ada` | `services/taxIntelligenceService.js#calculateRecommendedTaxReserve` | _None_ |
| 13 | `get_financial_health` | `financial_overview` | `services/healthEngineService.js#calculateDetailedHealthScore` | _None_ |
| 14 | `get_net_worth` | `financial_overview` | `services/netWorthService.js#calculateNetWorthAndDebt` | _None_ |
| 15 | `get_debt_summary` | `financial_overview` | `services/netWorthService.js#calculateNetWorthAndDebt` | _None_ |
| 16 | `detect_anomalies` | `risk_audit` | `services/anomalyService.js#detectSpendingAnomalies + services/anomalyService.js#detectDuplicates` | _None_ |
| 17 | `get_subscription_summary` | `financial_overview` | `services/recurringIntelligenceService.js#detectRecurringSubscriptions` | _None_ |
| 18 | `get_client_payment_reliability` | `invoice_upi` | `services/invoiceRiskService.js#analyzeInvoiceRisk` | _None_ |
| 19 | `simulate_financial_scenario` | `scenario_simulation` | `services/simulationService.js#simulateScenario` | `scenarioType` |
| 20 | `get_client_profitability` | `financial_overview` | `services/profitabilityService.js#calculateProfitabilityOverview` | _None_ |
| 21 | `get_tds_reconciliation` | `tds_reconciliation` | `services/tdsReconciliationService.js#run3WayTDSReconciliation` | _None_ |
| 22 | `calculate_44ada_tax` | `tax_44ada` | `services/taxIntelligenceService.js#compute44ADATax` | `grossReceipts` |
| 23 | `calculate_tds_reconciliation` | `tds_reconciliation` | `services/tdsReconciliationService.js#reconcileSingleTdsEntry` | `invoiceAmount`, `section` |
| 24 | `check_gst_threshold` | `gst` | `services/taxIntelligenceService.js#calculateGSTStatus` | `annualTurnover` |
| 25 | `generate_upi_payment_link` | `invoice_upi` | `services/recoveryDrafterService.js#calculateUpiInvoicePayment` | `upiId`, `amount` |
| 26 | `calculate_cash_runway` | `cash_runway` | `services/runwayService.js#computeDirectCashRunway` | `liquidCash`, `monthlyBurn` |

---

## Tool Specifications

### 1. `get_financial_summary`

- **Purpose:** Get a comprehensive financial summary including total income, total expenses, net savings, cash balance, and runway for the user.
- **Category:** `financial_overview`
- **Deterministic Function Invoked:** `services/runwayService.js#calculateCashRunway + services/healthEngineService.js#calculateDetailedHealthScore`
- **Arguments JSON Schema:**

```json
{
  "type": "object",
  "properties": {
    "month": {
      "type": "integer",
      "description": "Month number 1-12 (defaults to current month)"
    },
    "year": {
      "type": "integer",
      "description": "4-digit year (defaults to current year)"
    }
  }
}
```

### 2. `get_monthly_income`

- **Purpose:** Get monthly income history, average monthly income, stability score, and volatility breakdown.
- **Category:** `financial_overview`
- **Deterministic Function Invoked:** `services/incomeVolatilityService.js#analyzeIncomeVolatility`
- **Arguments JSON Schema:**

```json
{
  "type": "object",
  "properties": {
    "months": {
      "type": "integer",
      "description": "Number of past months to retrieve (defaults to 6)"
    }
  }
}
```

### 3. `get_monthly_expenses`

- **Purpose:** Get total monthly expenses, recurring vs discretionary split, and monthly burn rate.
- **Category:** `financial_overview`
- **Deterministic Function Invoked:** `models/Expense.js#Expense.find`
- **Arguments JSON Schema:**

```json
{
  "type": "object",
  "properties": {
    "months": {
      "type": "integer",
      "description": "Number of past months to analyze (defaults to 6)"
    }
  }
}
```

### 4. `get_spending_by_category`

- **Purpose:** Get expense breakdown grouped by category for a given month or recent months.
- **Category:** `financial_overview`
- **Deterministic Function Invoked:** `models/Expense.js#Expense.find`
- **Arguments JSON Schema:**

```json
{
  "type": "object",
  "properties": {
    "month": {
      "type": "integer",
      "description": "Month number 1-12 (defaults to current month)"
    },
    "year": {
      "type": "integer",
      "description": "4-digit year (defaults to current year)"
    }
  }
}
```

### 5. `get_cash_balance`

- **Purpose:** Get the user's current liquid cash balance, net available cash after tax reserves, and bank account balances.
- **Category:** `cash_runway`
- **Deterministic Function Invoked:** `services/runwayService.js#calculateCashRunway + services/netWorthService.js#calculateNetWorthAndDebt`
- **Arguments JSON Schema:**

```json
{
  "type": "object",
  "properties": {}
}
```

### 6. `get_cashflow_forecast`

- **Purpose:** Get 30, 60, and 90 day statistical cash flow forecasts with upper and lower confidence bounds.
- **Category:** `cash_runway`
- **Deterministic Function Invoked:** `services/forecastingService.js#generateCashFlowForecast`
- **Arguments JSON Schema:**

```json
{
  "type": "object",
  "properties": {
    "days": {
      "type": "integer",
      "description": "Forecast horizon in days: 30, 60, or 90 (defaults to 90)"
    }
  }
}
```

### 7. `get_upcoming_expenses`

- **Purpose:** Get scheduled recurring expenses, upcoming EMIs, and bills due in the next 30 days.
- **Category:** `financial_overview`
- **Deterministic Function Invoked:** `models/RecurringTransaction.js#RecurringTransaction.find + services/netWorthService.js#calculateNetWorthAndDebt`
- **Arguments JSON Schema:**

```json
{
  "type": "object",
  "properties": {}
}
```

### 8. `get_recurring_expenses`

- **Purpose:** List all active recurring subscriptions, SaaS tools, rent, and monthly commitments.
- **Category:** `financial_overview`
- **Deterministic Function Invoked:** `services/recurringIntelligenceService.js#detectRecurringSubscriptions`
- **Arguments JSON Schema:**

```json
{
  "type": "object",
  "properties": {}
}
```

### 9. `get_invoice_summary`

- **Purpose:** Get summary of all invoices: paid, unpaid, overdue, total receivables, and collection rate.
- **Category:** `invoice_upi`
- **Deterministic Function Invoked:** `models/Invoice.js#Invoice.find`
- **Arguments JSON Schema:**

```json
{
  "type": "object",
  "properties": {}
}
```

### 10. `get_invoice_risk`

- **Purpose:** Assess payment delay risk on pending and overdue invoices, categorized by client reliability.
- **Category:** `invoice_upi`
- **Deterministic Function Invoked:** `services/invoiceRiskService.js#analyzeInvoiceRisk`
- **Arguments JSON Schema:**

```json
{
  "type": "object",
  "properties": {}
}
```

### 11. `get_tax_estimate`

- **Purpose:** Calculate deterministic Indian income tax liabilities comparing Old Regime, New Regime, and Section 44ADA presumptive taxation.
- **Category:** `tax_44ada`
- **Deterministic Function Invoked:** `services/taxIntelligenceService.js#compareAllRegimes`
- **Arguments JSON Schema:**

```json
{
  "type": "object",
  "properties": {
    "regime": {
      "type": "string",
      "enum": [
        "new",
        "old",
        "compare"
      ],
      "description": "Tax regime to compute or compare"
    },
    "grossIncome": {
      "type": "number",
      "description": "Optional explicit annual gross income in INR (defaults to DB YTD income)"
    },
    "eligibleExpenses": {
      "type": "number",
      "description": "Optional explicit business expenses in INR"
    },
    "financialYear": {
      "type": "string",
      "description": "Indian Financial Year, e.g. '2025-26'"
    }
  }
}
```

### 12. `get_tax_reserve`

- **Purpose:** Get the recommended tax reserve to set aside from income based on current YTD earnings and tax slabs.
- **Category:** `tax_44ada`
- **Deterministic Function Invoked:** `services/taxIntelligenceService.js#calculateRecommendedTaxReserve`
- **Arguments JSON Schema:**

```json
{
  "type": "object",
  "properties": {
    "newIncomeAmount": {
      "type": "number",
      "description": "Optional incoming transaction amount to compute exact marginal reserve for"
    },
    "ytdIncome": {
      "type": "number",
      "description": "Optional explicit YTD income in INR"
    },
    "financialYear": {
      "type": "string",
      "description": "Financial year, e.g. '2025-26'"
    }
  }
}
```

### 13. `get_financial_health`

- **Purpose:** Get the user's transparent 8-component Financial Health Score (0-100) with detailed component breakdowns.
- **Category:** `financial_overview`
- **Deterministic Function Invoked:** `services/healthEngineService.js#calculateDetailedHealthScore`
- **Arguments JSON Schema:**

```json
{
  "type": "object",
  "properties": {}
}
```

### 14. `get_net_worth`

- **Purpose:** Get total assets, total liabilities, net worth, and asset/liability breakdown.
- **Category:** `financial_overview`
- **Deterministic Function Invoked:** `services/netWorthService.js#calculateNetWorthAndDebt`
- **Arguments JSON Schema:**

```json
{
  "type": "object",
  "properties": {}
}
```

### 15. `get_debt_summary`

- **Purpose:** Get active loans, EMIs, credit card balances, debt-to-income ratio, and upcoming payment pressure.
- **Category:** `financial_overview`
- **Deterministic Function Invoked:** `services/netWorthService.js#calculateNetWorthAndDebt`
- **Arguments JSON Schema:**

```json
{
  "type": "object",
  "properties": {}
}
```

### 16. `detect_anomalies`

- **Purpose:** Scan for spending spikes, category budget surges, and duplicate transactions.
- **Category:** `risk_audit`
- **Deterministic Function Invoked:** `services/anomalyService.js#detectSpendingAnomalies + services/anomalyService.js#detectDuplicates`
- **Arguments JSON Schema:**

```json
{
  "type": "object",
  "properties": {
    "months": {
      "type": "integer",
      "description": "Number of past months to scan (defaults to 6)"
    }
  }
}
```

### 17. `get_subscription_summary`

- **Purpose:** Analyze all detected SaaS software, cloud subscriptions, internet, and recurring expenses with price increases.
- **Category:** `financial_overview`
- **Deterministic Function Invoked:** `services/recurringIntelligenceService.js#detectRecurringSubscriptions`
- **Arguments JSON Schema:**

```json
{
  "type": "object",
  "properties": {}
}
```

### 18. `get_client_payment_reliability`

- **Purpose:** Check reliability score and payment delay history for a specific client or all clients.
- **Category:** `invoice_upi`
- **Deterministic Function Invoked:** `services/invoiceRiskService.js#analyzeInvoiceRisk`
- **Arguments JSON Schema:**

```json
{
  "type": "object",
  "properties": {
    "clientName": {
      "type": "string",
      "description": "Name of the client to inspect"
    }
  }
}
```

### 19. `simulate_financial_scenario`

- **Purpose:** Simulate what happens if income changes, a major one-time purchase is made, a new recurring expense is added, or an invoice is delayed.
- **Category:** `scenario_simulation`
- **Deterministic Function Invoked:** `services/simulationService.js#simulateScenario`
- **Arguments JSON Schema:**

```json
{
  "type": "object",
  "properties": {
    "scenarioType": {
      "type": "string",
      "enum": [
        "large_purchase",
        "income_decrease",
        "income_increase",
        "new_recurring_expense",
        "delayed_invoice",
        "new_emi"
      ],
      "description": "Type of scenario to test"
    },
    "amount": {
      "type": "number",
      "description": "One-time purchase or recurring EMI amount in INR"
    },
    "percentage": {
      "type": "number",
      "description": "Income change percentage for income_decrease/income_increase"
    },
    "monthlyRecurring": {
      "type": "number",
      "description": "Added monthly recurring expense in INR"
    },
    "delayDays": {
      "type": "integer",
      "description": "Delay duration in days for delayed_invoice"
    },
    "currentCashBalance": {
      "type": "number",
      "description": "Optional explicit current liquid cash balance in INR"
    },
    "currentMonthlyIncome": {
      "type": "number",
      "description": "Optional explicit current monthly income in INR"
    },
    "currentMonthlyExpense": {
      "type": "number",
      "description": "Optional explicit current monthly expense burn in INR"
    },
    "itemDescription": {
      "type": "string",
      "description": "Description of the item or action (e.g. '₹70k MacBook Air')"
    }
  },
  "required": [
    "scenarioType"
  ]
}
```

### 20. `get_client_profitability`

- **Purpose:** Get real effective hourly rates, profit margin %, direct project costs, client ROI tier classification (A/B/C/D), and scope creep alerts for clients and projects.
- **Category:** `financial_overview`
- **Deterministic Function Invoked:** `services/profitabilityService.js#calculateProfitabilityOverview`
- **Arguments JSON Schema:**

```json
{
  "type": "object",
  "properties": {
    "clientName": {
      "type": "string",
      "description": "Optional name of specific client to inspect"
    }
  }
}
```

### 21. `get_tds_reconciliation`

- **Purpose:** Get 3-way TDS reconciliation report matching Invoices, Bank Receipts, and Form 26AS/AIS TDS records with discrepancy reasons and suggested actions.
- **Category:** `tds_reconciliation`
- **Deterministic Function Invoked:** `services/tdsReconciliationService.js#run3WayTDSReconciliation`
- **Arguments JSON Schema:**

```json
{
  "type": "object",
  "properties": {
    "financialYear": {
      "type": "string",
      "description": "Financial year, e.g. '2025-26'"
    }
  }
}
```

### 22. `calculate_44ada_tax`

- **Purpose:** Compute Section 44ADA presumptive taxable deemed profit (50%), statutory eligibility, and total income tax including 4% cess for explicit gross receipts.
- **Category:** `tax_44ada`
- **Deterministic Function Invoked:** `services/taxIntelligenceService.js#compute44ADATax`
- **Arguments JSON Schema:**

```json
{
  "type": "object",
  "properties": {
    "grossReceipts": {
      "type": "number",
      "description": "Annual gross professional receipts in INR"
    },
    "cashReceipts": {
      "type": "number",
      "description": "Annual cash receipts in INR (defaults to 0)"
    },
    "taxpayerType": {
      "type": "string",
      "enum": [
        "INDIVIDUAL",
        "HUF",
        "PARTNERSHIP_FIRM",
        "LLP",
        "COMPANY"
      ],
      "description": "Entity type (defaults to INDIVIDUAL)"
    },
    "profession": {
      "type": "string",
      "description": "Specified profession code (defaults to INFORMATION_TECHNOLOGY)"
    },
    "regime": {
      "type": "string",
      "enum": [
        "new",
        "old"
      ],
      "description": "Tax slab regime applied to deemed profit (defaults to new)"
    },
    "financialYear": {
      "type": "string",
      "description": "Indian Financial Year, e.g. '2025-26' or '2024-25'"
    },
    "metric": {
      "type": "string",
      "enum": [
        "total_tax",
        "deemed_profit"
      ],
      "description": "Target output figure to highlight"
    }
  },
  "required": [
    "grossReceipts"
  ]
}
```

### 23. `calculate_tds_reconciliation`

- **Purpose:** Compute Section 194J (10% professional / 2% technical) or Section 194C (1% individual / 2% company) TDS deduction, net bank receivable, and reconciliation discrepancy against bank/Form 26AS figures.
- **Category:** `tds_reconciliation`
- **Deterministic Function Invoked:** `services/tdsReconciliationService.js#reconcileSingleTdsEntry`
- **Arguments JSON Schema:**

```json
{
  "type": "object",
  "properties": {
    "invoiceAmount": {
      "type": "number",
      "description": "Gross invoice amount in INR before TDS"
    },
    "section": {
      "type": "string",
      "enum": [
        "194J_professional",
        "194J_technical",
        "194C_individual",
        "194C_company"
      ],
      "description": "Applicable TDS section and sub-rate"
    },
    "bankReceivedAmount": {
      "type": "number",
      "description": "Optional net amount received in bank statement in INR"
    },
    "form26asTdsAmount": {
      "type": "number",
      "description": "Optional TDS credit reflected in Form 26AS/AIS in INR"
    },
    "financialYear": {
      "type": "string",
      "description": "Financial year, e.g. '2025-26'"
    },
    "mode": {
      "type": "string",
      "enum": [
        "tds",
        "net_receivable",
        "reconcile"
      ],
      "description": "Which output metric to highlight"
    }
  },
  "required": [
    "invoiceAmount",
    "section"
  ]
}
```

### 24. `check_gst_threshold`

- **Purpose:** Evaluate Indian GST registration threshold status (₹20L services, ₹10L special-category states, ₹40L goods) with optional incremental invoice projection.
- **Category:** `gst`
- **Deterministic Function Invoked:** `services/taxIntelligenceService.js#calculateGSTStatus`
- **Arguments JSON Schema:**

```json
{
  "type": "object",
  "properties": {
    "annualTurnover": {
      "type": "number",
      "description": "Current FY aggregate turnover in INR"
    },
    "newInvoiceAmount": {
      "type": "number",
      "description": "Optional upcoming invoice amount in INR to test crossing"
    },
    "isSpecialCategoryState": {
      "type": "boolean",
      "description": "True if supplier operates from a special-category state (₹10L limit)"
    },
    "supplyType": {
      "type": "string",
      "enum": [
        "services",
        "goods"
      ],
      "description": "Supply classification (defaults to services)"
    },
    "isRegistered": {
      "type": "boolean",
      "description": "Whether taxpayer already holds GSTIN"
    },
    "financialYear": {
      "type": "string",
      "description": "Financial year, e.g. '2025-26'"
    },
    "metric": {
      "type": "string",
      "enum": [
        "remaining",
        "excess",
        "effective_turnover"
      ],
      "description": "Target metric to return as final figure"
    }
  },
  "required": [
    "annualTurnover"
  ]
}
```

### 25. `generate_upi_payment_link`

- **Purpose:** Generate a zero-fee upi://pay payment link and calculate net payable invoice amount after optional GST addition and TDS deduction.
- **Category:** `invoice_upi`
- **Deterministic Function Invoked:** `services/recoveryDrafterService.js#calculateUpiInvoicePayment`
- **Arguments JSON Schema:**

```json
{
  "type": "object",
  "properties": {
    "upiId": {
      "type": "string",
      "description": "Payee Virtual Payment Address (e.g. 'name@okhdfcbank')"
    },
    "amount": {
      "type": "number",
      "description": "Base invoice fee amount in INR"
    },
    "invoiceNumber": {
      "type": "string",
      "description": "Invoice reference code (defaults to INV-001)"
    },
    "payeeName": {
      "type": "string",
      "description": "Payee display name"
    },
    "gstRate": {
      "type": "number",
      "description": "Optional GST rate percentage (e.g. 18)"
    },
    "tdsRate": {
      "type": "number",
      "description": "Optional TDS rate percentage on base fee (e.g. 10 or 2 or 1)"
    }
  },
  "required": [
    "upiId",
    "amount"
  ]
}
```

### 26. `calculate_cash_runway`

- **Purpose:** Calculate expected and conservative cash runway in months from liquid cash balance, monthly burn rate, optional monthly income, tax reserve, and receivables.
- **Category:** `cash_runway`
- **Deterministic Function Invoked:** `services/runwayService.js#computeDirectCashRunway`
- **Arguments JSON Schema:**

```json
{
  "type": "object",
  "properties": {
    "liquidCash": {
      "type": "number",
      "description": "Available liquid bank/cash balance in INR"
    },
    "monthlyBurn": {
      "type": "number",
      "description": "Average monthly fixed + discretionary expense burn in INR"
    },
    "monthlyIncome": {
      "type": "number",
      "description": "Optional recurring monthly baseline income in INR"
    },
    "receivables": {
      "type": "number",
      "description": "Optional pending receivables weighted at 80%"
    },
    "taxReserve": {
      "type": "number",
      "description": "Optional earmarked tax reserve in INR"
    }
  },
  "required": [
    "liquidCash",
    "monthlyBurn"
  ]
}
```
