const formatINR = (val) => {
  const num = Number(val);
  if (!Number.isFinite(num)) return String(val ?? "N/A");
  return `₹${Math.round(num).toLocaleString("en-IN")}`;
};

/**
 * Builds a structured calculation trace from a tool name, arguments, and deterministic result.
 * Used identically by Copilot responses, evaluation scoring, and UI trace rendering.
 */
const buildCalculationTrace = (toolName, args = {}, result = {}) => {
  const inputs = { ...(args || {}) };
  delete inputs.userId;

  switch (toolName) {
    case "calculate_44ada_tax": {
      const metric = inputs.metric === "deemed_profit" ? "deemed_profit" : "total_tax";
      const val = metric === "deemed_profit" ? result.deemedProfit : result.totalTax;
      const label =
        metric === "deemed_profit"
          ? "Section 44ADA Deemed Profit (50%)"
          : "Section 44ADA Estimated Total Tax";
      return {
        toolName,
        inputs,
        formula:
          "deemedProfit = grossReceipts * 50%; slabTax = slabs(deemedProfit) with 87A rebate; totalTax = round(slabTax + slabTax * 4% cess)",
        intermediateValues: {
          grossReceipts: result.grossReceipts,
          presumptiveRate: result.presumptiveRate,
          deemedProfit: result.deemedProfit,
          isEligible: result.isEligible,
          applicableGrossLimit: result.applicableGrossLimit,
          taxBeforeCess: result.taxBeforeCess,
          cess: result.cess,
          ruleVersion: result.ruleVersion,
        },
        finalFigure: {
          label,
          value: val,
          formatted: formatINR(val),
          unit: "INR",
        },
      };
    }

    case "get_tax_estimate": {
      const best = result.recommendedOption || {};
      return {
        toolName,
        inputs,
        formula:
          "Compare New/Old (gross - expenses) vs Sec 44ADA (50% deemed profit); select lowest totalTax including 4% cess",
        intermediateValues: {
          grossIncome: result.grossIncome,
          eligibleExpenses: result.eligibleExpenses,
          newRegimeTax: result.normalNew?.totalTax,
          oldRegimeTax: result.normalOld?.totalTax,
          presumptive44ADATax: result.presumptiveNew?.totalTax,
          recommendedOption: best.name,
          annualTaxSavings: result.annualTaxSavings,
          ruleVersion: result.ruleVersion,
        },
        finalFigure: {
          label: `Recommended (${best.name || "Best Regime"}) Tax`,
          value: best.tax ?? 0,
          formatted: formatINR(best.tax ?? 0),
          unit: "INR",
        },
      };
    }

    case "get_tax_reserve": {
      return {
        toolName,
        inputs,
        formula:
          "marginalTax = tax(ytdIncome + newIncome) - tax(ytdIncome); reserveRate = max(marginalTax / newIncome, defaultReserveRate)",
        intermediateValues: {
          ytdIncomeAfter: result.ytdIncomeAfter,
          incomeEventAmount: result.incomeEventAmount,
          marginalTax: result.marginalTax,
          reservePercentage: result.reservePercentage,
          totalAnnualTaxProjected: result.totalAnnualTaxProjected,
          ruleVersion: result.ruleVersion,
        },
        finalFigure: {
          label: "Recommended Tax Reserve",
          value: result.recommendedReserveAmount ?? 0,
          formatted: formatINR(result.recommendedReserveAmount ?? 0),
          unit: "INR",
        },
      };
    }

    case "calculate_tds_reconciliation": {
      const mode = result.mode || inputs.mode || "tds";
      let val = result.expectedTdsAmount;
      let label = "Expected TDS Deduction";
      if (mode === "net_receivable") {
        val = result.expectedNetReceivable;
        label = "Expected Net Bank Receivable";
      } else if (mode === "reconcile") {
        val = result.discrepancyAmount;
        label = `TDS Reconciliation Discrepancy (${result.matchStatus})`;
      }
      return {
        toolName,
        inputs,
        formula:
          "expectedTDS = round(invoiceAmount * sectionRate); expectedNet = invoiceAmount - expectedTDS; discrepancy = max(|actualTDS - expectedTDS|, |bank - expectedNet|) beyond ±₹5 tolerance",
        intermediateValues: {
          section: result.section,
          tdsRatePct: result.tdsRatePct,
          invoiceAmount: result.invoiceAmount,
          expectedTdsAmount: result.expectedTdsAmount,
          expectedNetReceivable: result.expectedNetReceivable,
          bankReceivedAmount: result.bankReceivedAmount,
          form26asTdsAmount: result.form26asTdsAmount,
          discrepancyAmount: result.discrepancyAmount,
          matchStatus: result.matchStatus,
          ruleVersion: result.ruleVersion,
        },
        finalFigure: {
          label,
          value: val,
          formatted: formatINR(val),
          unit: "INR",
        },
      };
    }

    case "get_tds_reconciliation": {
      return {
        toolName,
        inputs,
        formula:
          "3-way match per invoice: expectedTDS = round(amount * rate), bankDiff <= ±₹5, tdsDiff <= ±₹5 across Form 26AS",
        intermediateValues: {
          financialYear: result.financialYear,
          totalInvoices: result.totalInvoices,
          totalExpectedTds: result.totalExpectedTds,
          totalActualTds: result.totalActualTds,
          totalBankReceived: result.totalBankReceived,
          statusCounts: result.statusCounts,
        },
        finalFigure: {
          label: "Total TDS Discrepancy",
          value: result.totalDiscrepancy ?? 0,
          formatted: formatINR(result.totalDiscrepancy ?? 0),
          unit: "INR",
        },
      };
    }

    case "check_gst_threshold": {
      const metric = inputs.metric || "remaining";
      let val = result.remainingToThreshold;
      let label = "Remaining Before GST Threshold";
      if (metric === "excess") {
        val = result.excessOverThreshold;
        label = "Amount Above GST Threshold";
      } else if (metric === "effective_turnover") {
        val = result.effectiveTurnover;
        label = "Effective Cumulative Turnover";
      }
      return {
        toolName,
        inputs,
        formula:
          "effectiveTurnover = annualTurnover + newInvoiceAmount; remaining = max(0, threshold - effectiveTurnover); crossed = effectiveTurnover >= threshold",
        intermediateValues: {
          baseTurnover: result.annualTurnover,
          newInvoiceAmount: result.newInvoiceAmount,
          effectiveTurnover: result.effectiveTurnover,
          threshold: result.threshold,
          remainingToThreshold: result.remainingToThreshold,
          excessOverThreshold: result.excessOverThreshold,
          crossed: result.crossed,
          status: result.status,
          progressPercent: result.progressPercent,
          ruleVersion: result.ruleVersion,
        },
        finalFigure: {
          label,
          value: val ?? 0,
          formatted: formatINR(val ?? 0),
          unit: "INR",
        },
      };
    }

    case "generate_upi_payment_link": {
      return {
        toolName,
        inputs,
        formula:
          "gstAmount = round(baseAmount * gstRate%); tdsAmount = round(baseAmount * tdsRate%); netPayable = baseAmount + gstAmount - tdsAmount; uri = upi://pay?pa&pn&am&cu=INR&tn",
        intermediateValues: {
          upiId: result.upiId,
          baseAmount: result.baseAmount,
          gstAmount: result.gstAmount,
          tdsAmount: result.tdsAmount,
          netPayable: result.netPayable,
          upiPayload: result.upiPayload,
        },
        finalFigure: {
          label: "UPI Net Payable Amount",
          value: result.netPayable ?? 0,
          formatted: formatINR(result.netPayable ?? 0),
          unit: "INR",
        },
      };
    }

    case "calculate_cash_runway": {
      return {
        toolName,
        inputs,
        formula:
          "netAvailableCash = max(0, liquidCash - taxReserve) + 0.8 * receivables; netMonthlyBurn = monthlyBurn - monthlyIncome; runwayMonths = round(netAvailableCash / netMonthlyBurn, 1)",
        intermediateValues: {
          liquidCashBalance: result.liquidCashBalance,
          netAvailableCash: result.netAvailableCash,
          weightedReceivables: result.weightedReceivables,
          monthlyBurnRate: result.monthlyBurnRate,
          monthlyIncome: result.monthlyIncome,
          netMonthlyBurn: result.netMonthlyBurn,
          conservativeRunwayMonths: result.conservativeRunwayMonths,
          runwayHealth: result.runwayHealth,
        },
        finalFigure: {
          label: "Expected Cash Runway",
          value: result.expectedRunwayMonths ?? 0,
          formatted: `${result.expectedRunwayMonths ?? 0} months`,
          unit: "months",
        },
      };
    }

    case "simulate_financial_scenario": {
      const runway = result.results?.baseCase?.runwayMonths ?? result.baseline?.currentRunwayMonths ?? 0;
      return {
        toolName,
        inputs,
        formula:
          "postCash = liquidCash - oneTimeExpense; monthlyNet = monthlyIncome * scenarioFactor - (monthlyBurn + addedMonthly); runwayMonths = max(0, endingBalance) / newMonthlyBurn",
        intermediateValues: {
          scenarioType: result.scenarioType,
          baselineCash: result.baseline?.currentCashBalance,
          baselineMonthlyBurn: result.baseline?.currentMonthlyExpense,
          baseEndingBalance: result.results?.baseCase?.endingBalance,
          stressRunwayMonths: result.results?.stressCase?.runwayMonths,
          isAffordable: result.results?.isAffordable,
          riskAssessment: result.results?.riskAssessment,
        },
        finalFigure: {
          label: "Base Case Projected Runway",
          value: runway,
          formatted: `${runway} months`,
          unit: "months",
        },
      };
    }

    case "get_cash_balance": {
      return {
        toolName,
        inputs,
        formula:
          "netAvailableCash = max(0, liquidCashBalance - 0.5 * estimatedAnnualTax); runway = netAvailableCash / monthlyBurnRate",
        intermediateValues: {
          liquidCashBalance: result.liquidCashBalance,
          netAvailableCashAfterTaxReserve: result.netAvailableCashAfterTaxReserve,
          monthlyBurnRate: result.monthlyBurnRate,
        },
        finalFigure: {
          label: "Liquid Cash Balance",
          value: result.liquidCashBalance ?? 0,
          formatted: formatINR(result.liquidCashBalance ?? 0),
          unit: "INR",
        },
      };
    }

    case "get_cashflow_forecast": {
      const forecast30 = result.horizon30?.projectedBalance ?? result.projected30Days ?? 0;
      return {
        toolName,
        inputs,
        formula: "Holt linear trend extrapolation on monthly net cashflows over 30/60/90 day horizons",
        intermediateValues: {
          averageMonthlyIncome: result.averageMonthlyIncome,
          averageMonthlyExpense: result.averageMonthlyExpense,
          horizon30: result.horizon30,
          horizon60: result.horizon60,
          horizon90: result.horizon90,
        },
        finalFigure: {
          label: "30-Day Projected Balance",
          value: forecast30,
          formatted: formatINR(forecast30),
          unit: "INR",
        },
      };
    }

    case "get_invoice_summary": {
      return {
        toolName,
        inputs,
        formula: "Sum paid, unpaid, and overdue invoices; collectionRate = paid / (paid + unpaid + overdue)",
        intermediateValues: {
          totalInvoicesCount: result.totalInvoicesCount,
          totalPaidAmount: result.totalPaidAmount,
          totalUnpaidAmount: result.totalUnpaidAmount,
          totalOverdueAmount: result.totalOverdueAmount,
          collectionRate: result.collectionRate,
        },
        finalFigure: {
          label: "Total Outstanding Receivables",
          value: result.totalOutstandingReceivables ?? 0,
          formatted: formatINR(result.totalOutstandingReceivables ?? 0),
          unit: "INR",
        },
      };
    }

    case "get_invoice_risk": {
      return {
        toolName,
        inputs,
        formula: "Aggregate unpaid & overdue invoices scored by client historical payment delay",
        intermediateValues: {
          totalPendingAmount: result.totalPendingAmount,
          totalOverdueAmount: result.totalOverdueAmount,
          atRiskCount: result.atRiskInvoices?.length ?? 0,
        },
        finalFigure: {
          label: "Total Overdue Amount",
          value: result.totalOverdueAmount ?? 0,
          formatted: formatINR(result.totalOverdueAmount ?? 0),
          unit: "INR",
        },
      };
    }

    default: {
      const primaryNumeric =
        result.netSavings ??
        result.totalScore ??
        result.netWorth ??
        result.totalLiabilities ??
        result.totalSpending ??
        result.totalMonthlyCommitments ??
        result.averageMonthlyIncome ??
        0;
      return {
        toolName,
        inputs,
        formula: "Deterministic ledger aggregation over authenticated user records",
        intermediateValues: result,
        finalFigure: {
          label: "Calculated Output",
          value: typeof primaryNumeric === "number" ? primaryNumeric : 0,
          formatted:
            typeof primaryNumeric === "number" ? formatINR(primaryNumeric) : String(primaryNumeric),
          unit: "INR",
        },
      };
    }
  }
};

module.exports = {
  buildCalculationTrace,
  formatINR,
};
