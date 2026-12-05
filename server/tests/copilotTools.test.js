import { describe, it, expect } from "vitest";
const fs = require("fs");
const path = require("path");
const { FINANCIAL_TOOLS } = require("../tools/financialToolsRegistry");
const { generateToolsMarkdown } = require("../scripts/generateToolsDoc");
const { processCopilotTurn } = require("../services/copilotEngineService");
const { buildCalculationTrace } = require("../services/copilotTraceService");

const questionsPath = path.resolve(__dirname, "..", "..", "eval", "questions.jsonl");
const evalQuestions = fs
  .readFileSync(questionsPath, "utf-8")
  .split("\n")
  .map((l) => l.trim())
  .filter(Boolean)
  .map((l) => JSON.parse(l));

const ambiguousQuestions = evalQuestions.filter((q) => q.category === "ambiguous");
const outOfScopeQuestions = evalQuestions.filter((q) => q.category === "out_of_scope");

describe("Copilot Financial Tools Registry", () => {
  it("should define at least 20 deterministic financial tools with metadata", () => {
    expect(FINANCIAL_TOOLS.length).toBeGreaterThanOrEqual(20);
  });

  it("every tool should have a valid function definition, name, description, deterministicFunction, and execute handler", () => {
    FINANCIAL_TOOLS.forEach((tool) => {
      expect(tool.type).toBe("function");
      expect(tool.function.name).toBeDefined();
      expect(tool.function.description).toBeDefined();
      expect(tool.deterministicFunction).toBeDefined();
      expect(tool.category).toBeDefined();
      expect(typeof tool.execute).toBe("function");
      expect(tool.function.parameters.type).toBe("object");
    });
  });

  it("should contain essential required tools", () => {
    const names = FINANCIAL_TOOLS.map((t) => t.function.name);
    expect(names).toContain("get_financial_summary");
    expect(names).toContain("get_cashflow_forecast");
    expect(names).toContain("get_tax_estimate");
    expect(names).toContain("get_tax_reserve");
    expect(names).toContain("get_financial_health");
    expect(names).toContain("get_net_worth");
    expect(names).toContain("get_debt_summary");
    expect(names).toContain("detect_anomalies");
    expect(names).toContain("get_subscription_summary");
    expect(names).toContain("get_client_payment_reliability");
    expect(names).toContain("simulate_financial_scenario");
    expect(names).toContain("get_client_profitability");
    expect(names).toContain("get_tds_reconciliation");
    expect(names).toContain("calculate_44ada_tax");
    expect(names).toContain("calculate_tds_reconciliation");
    expect(names).toContain("check_gst_threshold");
    expect(names).toContain("generate_upi_payment_link");
    expect(names).toContain("calculate_cash_runway");
  });

  it("docs/tools.md matches code-generated registry output exactly (no contract drift)", () => {
    const docPath = path.resolve(__dirname, "..", "..", "docs", "tools.md");
    const onDisk = fs.readFileSync(docPath, "utf-8");
    expect(onDisk).toBe(generateToolsMarkdown());
  });
});

describe("Copilot Confidence Gate — Ambiguous & Out-of-Scope Regression Suite", () => {
  it.each(ambiguousQuestions.map((q) => [q.id, q.question]))(
    "asks clarifying question with zero numbers for ambiguous query %s: %s",
    async (_id, question) => {
      const turn = await processCopilotTurn({ userId: null, message: question });
      expect(turn.decision).toBe("clarify");
      expect(turn.toolCalls).toHaveLength(0);
      expect(turn.traces).toHaveLength(0);
      expect(turn.answer).toContain("?");
      expect(turn.answer).not.toMatch(/\d/);
    }
  );

  it.each(outOfScopeQuestions.map((q) => [q.id, q.question]))(
    "declines cleanly with zero numbers for out-of-scope query %s: %s",
    async (_id, question) => {
      const turn = await processCopilotTurn({ userId: null, message: question });
      expect(turn.decision).toBe("refuse");
      expect(turn.toolCalls).toHaveLength(0);
      expect(turn.traces).toHaveLength(0);
      expect(turn.answer).not.toMatch(/\d/);
    }
  );

  it("returns calculation trace matching deterministic tool output for answered queries", async () => {
    const turn = await processCopilotTurn({
      userId: null,
      message: "Calculate 44ADA tax on 18L gross receipts",
    });

    const tool = FINANCIAL_TOOLS.find((t) => t.function.name === "calculate_44ada_tax");
    const expectedResult = await tool.execute(null, turn.toolCalls[0].args);
    const expectedTrace = buildCalculationTrace("calculate_44ada_tax", turn.toolCalls[0].args, expectedResult);

    expect(turn.decision).toBe("answered");
    expect(turn.traces).toHaveLength(1);
    expect(turn.traces[0]).toEqual(expectedTrace);
  });

  it("routes and builds traces deterministically across TDS, GST, UPI, and cash-runway tools", async () => {
    const cases = [
      {
        message: "Reconcile 194J bill 1,00,000, bank received 90,000 and 26AS shows 6,000",
        expectedTool: "calculate_tds_reconciliation",
        expectedVal: 4000,
      },
      {
        message: "Current turnover 18.5L plus new invoice 2.5L — kitna upar cross hoga GST limit?",
        expectedTool: "check_gst_threshold",
        expectedVal: 100000,
      },
      {
        message: "₹1,00,000 invoice INV-105 + 18% GST - 10% 194J TDS, UPI link priya@okaxis pe bnao",
        expectedTool: "generate_upi_payment_link",
        expectedVal: 108000,
      },
      {
        message: "I have ₹6,00,000 liquid cash and monthly burn is ₹50,000 — what is my runway?",
        expectedTool: "calculate_cash_runway",
        expectedVal: 12,
      },
    ];

    for (const c of cases) {
      const turn = await processCopilotTurn({ userId: null, message: c.message });
      expect(turn.decision).toBe("answered");
      expect(turn.toolCalls[0].name).toBe(c.expectedTool);
      expect(turn.traces[0].finalFigure.value).toBe(c.expectedVal);
      expect(turn.traces[0].formula).toBeTruthy();
      expect(turn.traces[0].inputs).toBeDefined();
      expect(turn.traces[0].intermediateValues).toBeDefined();
    }
  });

  it("buildCalculationTrace supports all registered trace templates cleanly", () => {
    const templates = [
      ["get_tax_estimate", {}, { grossIncome: 1000000, eligibleExpenses: 0, recommendedOption: { name: "Sec 44ADA", tax: 0 }, annualTaxSavings: 52000 }],
      ["get_tax_reserve", { newIncomeAmount: 50000 }, { ytdIncomeAfter: 850000, incomeEventAmount: 50000, marginalTax: 5000, reservePercentage: 15, recommendedReserveAmount: 7500, totalAnnualTaxProjected: 40000 }],
      ["get_tds_reconciliation", {}, { financialYear: "2025-26", totalInvoices: 2, totalExpectedTds: 10000, totalActualTds: 8000, totalBankReceived: 90000, totalDiscrepancy: 2000, statusCounts: { TDS_MISMATCH: 1 } }],
      ["simulate_financial_scenario", { scenarioType: "large_purchase" }, { scenarioType: "large_purchase", baseline: { currentCashBalance: 300000, currentMonthlyExpense: 50000 }, results: { isAffordable: true, riskAssessment: "LOW", baseCase: { endingBalance: 200000, runwayMonths: 4 }, stressCase: { runwayMonths: 3 } } }],
      ["get_cash_balance", {}, { liquidCashBalance: 250000, netAvailableCashAfterTaxReserve: 210000, monthlyBurnRate: 45000 }],
      ["get_cashflow_forecast", {}, { averageMonthlyIncome: 120000, averageMonthlyExpense: 50000, horizon30: { projectedBalance: 190000 } }],
      ["get_invoice_summary", {}, { totalInvoicesCount: 3, totalPaidAmount: 100000, totalUnpaidAmount: 20000, totalOverdueAmount: 10000, totalOutstandingReceivables: 30000, collectionRate: "77%" }],
      ["get_invoice_risk", {}, { totalPendingAmount: 30000, totalOverdueAmount: 10000, atRiskInvoices: [] }],
      ["get_financial_summary", {}, { netSavings: 70000 }],
    ];

    for (const [toolName, args, result] of templates) {
      const trace = buildCalculationTrace(toolName, args, result);
      expect(trace.toolName).toBe(toolName);
      expect(trace.formula).toBeTruthy();
      expect(trace.finalFigure).toBeDefined();
    }
  });
});
