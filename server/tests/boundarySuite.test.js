import { describe, it, expect, vi, afterEach } from "vitest";
const { evaluate44ADAEligibility } = require("../services/taxEligibilityService");
const { compute44ADATax, calculateGSTStatus } = require("../services/taxIntelligenceService");
const { getFinancialYearFromDate, getRulesForDate } = require("../services/taxRuleResolver");
const { parseCsvStatement, parseFlexibleDate } = require("../services/statementParserService");
const { run3WayTDSReconciliation } = require("../services/tdsReconciliationService");
const Invoice = require("../models/Invoice");
const Income = require("../models/Income");
const CanonicalTransaction = require("../models/CanonicalTransaction");
const TDSRecord = require("../models/TDSRecord");

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Boundary Suite — Statutory Thresholds, CSV TDS Reconciliation, and Rollover Dates", () => {
  describe("1. Section 44ADA Ceiling (Exact Limit vs +₹1 Above)", () => {
    it("allows digital receipts exactly at ₹75,00,000 ceiling and rejects ₹75,00,001", async () => {
      const atCeiling = await evaluate44ADAEligibility({
        grossReceipts: 7500000,
        cashReceipts: 0,
        taxpayerType: "INDIVIDUAL",
        profession: "INFORMATION_TECHNOLOGY",
        financialYear: "2025-26",
      });

      expect(atCeiling.isEligible).toBe(true);
      expect(atCeiling.status).toBe("ELIGIBLE");
      expect(atCeiling.applicableGrossLimit).toBe(7500000);
      expect(atCeiling.deemedProfit).toBe(3750000);

      const oneRupeeAbove = await evaluate44ADAEligibility({
        grossReceipts: 7500001,
        cashReceipts: 0,
        taxpayerType: "INDIVIDUAL",
        profession: "INFORMATION_TECHNOLOGY",
        financialYear: "2025-26",
      });

      expect(oneRupeeAbove.isEligible).toBe(false);
      expect(oneRupeeAbove.status).toBe("INELIGIBLE");
      expect(oneRupeeAbove.reasons[0]).toContain("75,00,000");

      const taxAtCeiling = await compute44ADATax(7500000, true, {}, { financialYear: "2025-26" });
      const taxAbove = await compute44ADATax(7500001, true, {}, { financialYear: "2025-26" });
      expect(taxAtCeiling.isEligible).toBe(true);
      expect(taxAbove.isEligible).toBe(false);
    });

    it("enforces exact 5% cash threshold boundary between ₹75L and ₹50L ceilings", async () => {
      const exact5PctCash = await evaluate44ADAEligibility({
        grossReceipts: 7500000,
        cashReceipts: 375000, // exactly 5.00%
        taxpayerType: "INDIVIDUAL",
        profession: "TECHNICAL_CONSULTANCY",
      });
      expect(exact5PctCash.isEligible).toBe(true);
      expect(exact5PctCash.applicableGrossLimit).toBe(7500000);

      const over5PctCash = await evaluate44ADAEligibility({
        grossReceipts: 7500000,
        cashReceipts: 375001, // 5.000013% -> falls back to 50L limit
        taxpayerType: "INDIVIDUAL",
        profession: "TECHNICAL_CONSULTANCY",
      });
      expect(over5PctCash.isEligible).toBe(false);
      expect(over5PctCash.applicableGrossLimit).toBe(5000000);
    });
  });

  describe("2. GST Threshold Crossed Mid-Year", () => {
    it("transitions from safe -> warning -> danger -> mandatory_registration mid-year at ₹20,00,000", async () => {
      const monthlyInvoices = [
        { month: "2025-04", amount: 350000 },
        { month: "2025-05", amount: 350000 },
        { month: "2025-06", amount: 350000 },
        { month: "2025-07", amount: 350000 }, // 14,00,000 -> safe
        { month: "2025-08", amount: 420000 }, // 18,20,000 -> warning
        { month: "2025-09", amount: 179999 }, // 19,99,999 -> danger (₹1 short)
        { month: "2025-10", amount: 150000 }, // 21,49,999 -> mandatory_registration mid-year
      ];

      let cumulative = 0;
      const statuses = [];
      for (const inv of monthlyInvoices) {
        cumulative += inv.amount;
        const gst = await calculateGSTStatus(cumulative, false, "2025-26");
        statuses.push({ month: inv.month, cumulative, status: gst.status, crossed: gst.crossed, remaining: gst.remainingToThreshold });
      }

      expect(statuses[3].status).toBe("safe");
      expect(statuses[4].status).toBe("warning");
      expect(statuses[5].status).toBe("danger");
      expect(statuses[5].remaining).toBe(1);
      expect(statuses[5].crossed).toBe(false);
      expect(statuses[6].status).toBe("mandatory_registration");
      expect(statuses[6].crossed).toBe(true);
      expect(statuses[6].remaining).toBe(0);
    });
  });

  describe("3. TDS Credit Mismatch Against Real Bank-Statement CSV", () => {
    it("parses a realistic bank-statement CSV and detects TDS_MISMATCH, MATCHED, and MISSING_TDS", async () => {
      const bankStatementCsv = [
        "Txn Date,Narration,Debit,Credit,Closing Balance",
        "10/06/2025,NEFT CR-ACME TECH PVT LTD-INV-2025-001,,90000.00,240000.00",
        "18/07/2025,NEFT CR-BETA DIGITAL LLP-INV-2025-002,,49000.00,289000.00",
        "05/08/2025,NEFT CR-GAMMA DESIGN STUDIO-INV-2025-003,,108000.00,397000.00",
      ].join("\n");

      const parsedCsv = parseCsvStatement(Buffer.from(bankStatementCsv, "utf-8"));
      expect(parsedCsv.rows).toHaveLength(3);
      expect(parsedCsv.columnMapping.credit).toBe("Credit");
      expect(parsedCsv.columnMapping.description).toBe("Narration");

      const parsedBankTxns = parsedCsv.rows.map((row, idx) => ({
        _id: `csv-tx-${idx + 1}`,
        amount: parseFloat(row.Credit),
        date: parseFlexibleDate(row["Txn Date"]),
        rawDescription: row.Narration,
        reference: row.Narration,
      }));

      const invoicesFixture = [
        {
          _id: "inv-1",
          invoiceNumber: "INV-2025-001",
          clientName: "Acme Technologies Pvt Ltd",
          amount: 100000,
          tdsRate: 10, // 194J 10% -> expected TDS ₹10,000, bank ₹90,000
          issueDate: new Date(2025, 5, 1),
        },
        {
          _id: "inv-2",
          invoiceNumber: "INV-2025-002",
          clientName: "Beta Digital LLP",
          amount: 50000,
          tdsRate: 2, // 194J 2% -> expected TDS ₹1,000, bank ₹49,000
          issueDate: new Date(2025, 6, 10),
        },
        {
          _id: "inv-3",
          invoiceNumber: "INV-2025-003",
          clientName: "Gamma Design Studio",
          amount: 120000,
          tdsRate: 10, // 194J 10% -> expected TDS ₹12,000, bank ₹1,08,000 (missing 26AS)
          issueDate: new Date(2025, 7, 1),
        },
      ];

      const form26asFixture = [
        {
          _id: "tds-1",
          deductorName: "ACME TECH",
          creditAmount: 100000,
          tdsDeducted: 5000, // Mismatch: ₹5,000 instead of ₹10,000
          transactionDate: new Date(2025, 5, 10),
        },
        {
          _id: "tds-2",
          deductorName: "BETA DIGITAL",
          creditAmount: 50000,
          tdsDeducted: 1000, // Exact match
          transactionDate: new Date(2025, 6, 18),
        },
      ];

      vi.spyOn(Invoice, "find").mockResolvedValue(invoicesFixture);
      vi.spyOn(Income, "find").mockResolvedValue([]);
      vi.spyOn(CanonicalTransaction, "find").mockResolvedValue(parsedBankTxns);
      vi.spyOn(TDSRecord, "find").mockResolvedValue(form26asFixture);

      const report = await run3WayTDSReconciliation("user-boundary-test", { financialYear: "2025-26" });

      expect(report.totalInvoices).toBe(3);
      expect(report.statusCounts.TDS_MISMATCH).toBe(1);
      expect(report.statusCounts.MATCHED).toBe(1);
      expect(report.statusCounts.MISSING_TDS).toBe(1);

      const inv1 = report.reconciledItems.find((i) => i.invoiceNumber === "INV-2025-001");
      const inv2 = report.reconciledItems.find((i) => i.invoiceNumber === "INV-2025-002");
      const inv3 = report.reconciledItems.find((i) => i.invoiceNumber === "INV-2025-003");

      expect(inv1.matchStatus).toBe("TDS_MISMATCH");
      expect(inv1.discrepancyAmount).toBe(5000);
      expect(inv2.matchStatus).toBe("MATCHED");
      expect(inv2.discrepancyAmount).toBe(0);
      expect(inv3.matchStatus).toBe("MISSING_TDS");
      expect(inv3.discrepancyAmount).toBe(12000);
    });
  });

  describe("4. Leap-Year and Financial-Year Rollover Dates", () => {
    it("resolves leap days and March 31 / April 1 FY boundaries accurately", async () => {
      // Leap day Feb 29, 2024 falls before April 1 -> FY 2023-24
      expect(getFinancialYearFromDate(new Date(2024, 1, 29))).toBe("2023-24");
      expect(getFinancialYearFromDate(new Date(2024, 2, 31))).toBe("2023-24");
      // Rollover on April 1, 2024 -> FY 2024-25
      expect(getFinancialYearFromDate(new Date(2024, 3, 1))).toBe("2024-25");

      // Rollover on March 31 vs April 1, 2025
      expect(getFinancialYearFromDate(new Date(2025, 2, 31))).toBe("2024-25");
      expect(getFinancialYearFromDate(new Date(2025, 3, 1))).toBe("2025-26");

      // Next leap day Feb 29, 2028 -> FY 2027-28
      expect(getFinancialYearFromDate(new Date(2028, 1, 29))).toBe("2027-28");

      const ruleMar31 = await getRulesForDate(new Date(2025, 2, 31));
      const ruleApr01 = await getRulesForDate(new Date(2025, 3, 1));
      expect(ruleMar31.financialYear).toBe("2024-25");
      expect(ruleApr01.financialYear).toBe("2025-26");
    });

    it("accepts valid leap-day 29/02/2024 and rejects non-leap 29/02/2025 in statement parser", () => {
      const validLeap = parseFlexibleDate("29/02/2024");
      expect(validLeap).not.toBeNull();
      expect(validLeap.getFullYear()).toBe(2024);
      expect(validLeap.getMonth()).toBe(1);
      expect(validLeap.getDate()).toBe(29);

      expect(parseFlexibleDate("29/02/2025")).toBeNull();
    });
  });
});
