const Income = require("../models/Income");
const Expense = require("../models/Expense");
const Invoice = require("../models/Invoice");
const RecurringTransaction = require("../models/RecurringTransaction");
const User = require("../models/User");
const { calculateCashRunway, computeDirectCashRunway } = require("../services/runwayService");
const { generateCashFlowForecast } = require("../services/forecastingService");
const { detectSpendingAnomalies, detectDuplicates } = require("../services/anomalyService");
const { detectRecurringSubscriptions } = require("../services/recurringIntelligenceService");
const { analyzeIncomeVolatility } = require("../services/incomeVolatilityService");
const { analyzeInvoiceRisk } = require("../services/invoiceRiskService");
const { simulateScenario } = require("../services/simulationService");
const { calculateNetWorthAndDebt } = require("../services/netWorthService");
const { calculateDetailedHealthScore } = require("../services/healthEngineService");
const { calculateProfitabilityOverview } = require("../services/profitabilityService");
const { calculateUpiInvoicePayment } = require("../services/recoveryDrafterService");
const {
  run3WayTDSReconciliation,
  reconcileSingleTdsEntry,
} = require("../services/tdsReconciliationService");
const {
  computeNewRegimeTax,
  computeOldRegimeTax,
  compute44ADATax,
  compareAllRegimes,
  calculateRecommendedTaxReserve,
  calculateGSTStatus,
} = require("../services/taxIntelligenceService");

/**
 * Registry of 26 server-side deterministic financial tools with JSON Schema specifications
 */
const FINANCIAL_TOOLS = [
  {
    type: "function",
    category: "financial_overview",
    deterministicFunction: "services/runwayService.js#calculateCashRunway + services/healthEngineService.js#calculateDetailedHealthScore",
    function: {
      name: "get_financial_summary",
      description: "Get a comprehensive financial summary including total income, total expenses, net savings, cash balance, and runway for the user.",
      parameters: {
        type: "object",
        properties: {
          month: { type: "integer", description: "Month number 1-12 (defaults to current month)" },
          year: { type: "integer", description: "4-digit year (defaults to current year)" },
        },
      },
    },
    execute: async (userId, args = {}) => {
      const now = new Date();
      const month = args.month || (now.getMonth() + 1);
      const year = args.year || now.getFullYear();
      const start = new Date(year, month - 1, 1);
      const end = new Date(year, month, 0, 23, 59, 59);

      const [incomes, expenses, runway, health] = await Promise.all([
        Income.find({ userId, date: { $gte: start, $lte: end } }),
        Expense.find({ userId, date: { $gte: start, $lte: end } }),
        calculateCashRunway(userId),
        calculateDetailedHealthScore(userId),
      ]);

      const totalIncome = incomes.reduce((s, i) => s + Number(i.amount || 0), 0);
      const totalExpense = expenses.reduce((s, e) => s + Number(e.amount || 0), 0);
      const netSavings = totalIncome - totalExpense;

      return {
        month,
        year,
        totalIncome: Math.round(totalIncome),
        totalExpense: Math.round(totalExpense),
        netSavings: Math.round(netSavings),
        savingsRate: totalIncome > 0 ? `${Math.round((netSavings / totalIncome) * 100)}%` : "0%",
        liquidCashBalance: runway.liquidCashBalance,
        cashRunwayMonths: runway.expectedRunwayMonths,
        financialHealthScore: health.totalScore,
        healthGrade: health.grade,
      };
    },
  },
  {
    type: "function",
    category: "financial_overview",
    deterministicFunction: "services/incomeVolatilityService.js#analyzeIncomeVolatility",
    function: {
      name: "get_monthly_income",
      description: "Get monthly income history, average monthly income, stability score, and volatility breakdown.",
      parameters: {
        type: "object",
        properties: {
          months: { type: "integer", description: "Number of past months to retrieve (defaults to 6)" },
        },
      },
    },
    execute: async (userId, args = {}) => {
      return await analyzeIncomeVolatility(userId, args.months || 6);
    },
  },
  {
    type: "function",
    category: "financial_overview",
    deterministicFunction: "models/Expense.js#Expense.find",
    function: {
      name: "get_monthly_expenses",
      description: "Get total monthly expenses, recurring vs discretionary split, and monthly burn rate.",
      parameters: {
        type: "object",
        properties: {
          months: { type: "integer", description: "Number of past months to analyze (defaults to 6)" },
        },
      },
    },
    execute: async (userId, args = {}) => {
      const months = args.months || 6;
      const now = new Date();
      const start = new Date(now.getFullYear(), now.getMonth() - (months - 1), 1);

      const expenses = await Expense.find({ userId, date: { $gte: start } }).sort({ date: 1 });
      const monthlyMap = {};

      expenses.forEach((e) => {
        const d = new Date(e.date);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
        if (!monthlyMap[key]) monthlyMap[key] = { total: 0, recurring: 0, count: 0 };
        monthlyMap[key].total += Number(e.amount || 0);
        if (e.isRecurring) monthlyMap[key].recurring += Number(e.amount || 0);
        monthlyMap[key].count += 1;
      });

      return {
        periodMonths: months,
        monthlyHistory: Object.entries(monthlyMap).map(([month, data]) => ({
          month,
          totalExpense: Math.round(data.total),
          recurringExpense: Math.round(data.recurring),
          discretionaryExpense: Math.round(data.total - data.recurring),
          transactionsCount: data.count,
        })),
      };
    },
  },
  {
    type: "function",
    category: "financial_overview",
    deterministicFunction: "models/Expense.js#Expense.find",
    function: {
      name: "get_spending_by_category",
      description: "Get expense breakdown grouped by category for a given month or recent months.",
      parameters: {
        type: "object",
        properties: {
          month: { type: "integer", description: "Month number 1-12 (defaults to current month)" },
          year: { type: "integer", description: "4-digit year (defaults to current year)" },
        },
      },
    },
    execute: async (userId, args = {}) => {
      const now = new Date();
      const month = args.month || (now.getMonth() + 1);
      const year = args.year || now.getFullYear();
      const start = new Date(year, month - 1, 1);
      const end = new Date(year, month, 0, 23, 59, 59);

      const expenses = await Expense.find({ userId, date: { $gte: start, $lte: end } });
      const catMap = {};
      let total = 0;

      expenses.forEach((e) => {
        const cat = e.category || "Other";
        const amt = Number(e.amount || 0);
        catMap[cat] = (catMap[cat] || 0) + amt;
        total += amt;
      });

      const categories = Object.entries(catMap)
        .map(([category, amount]) => ({
          category,
          amount: Math.round(amount),
          percentage: total > 0 ? Number(((amount / total) * 100).toFixed(1)) : 0,
        }))
        .sort((a, b) => b.amount - a.amount);

      return { month, year, totalSpending: Math.round(total), categories };
    },
  },
  {
    type: "function",
    category: "cash_runway",
    deterministicFunction: "services/runwayService.js#calculateCashRunway + services/netWorthService.js#calculateNetWorthAndDebt",
    function: {
      name: "get_cash_balance",
      description: "Get the user's current liquid cash balance, net available cash after tax reserves, and bank account balances.",
      parameters: { type: "object", properties: {} },
    },
    execute: async (userId) => {
      const runway = await calculateCashRunway(userId);
      const netWorth = await calculateNetWorthAndDebt(userId);
      return {
        liquidCashBalance: runway.liquidCashBalance,
        netAvailableCashAfterTaxReserve: runway.netAvailableCash,
        monthlyBurnRate: runway.monthlyBurnRate,
        liquidAssets: netWorth.assets.filter((a) => a.isLiquid),
      };
    },
  },
  {
    type: "function",
    category: "cash_runway",
    deterministicFunction: "services/forecastingService.js#generateCashFlowForecast",
    function: {
      name: "get_cashflow_forecast",
      description: "Get 30, 60, and 90 day statistical cash flow forecasts with upper and lower confidence bounds.",
      parameters: {
        type: "object",
        properties: {
          days: { type: "integer", description: "Forecast horizon in days: 30, 60, or 90 (defaults to 90)" },
        },
      },
    },
    execute: async (userId, args = {}) => {
      return await generateCashFlowForecast(userId);
    },
  },
  {
    type: "function",
    category: "financial_overview",
    deterministicFunction: "models/RecurringTransaction.js#RecurringTransaction.find + services/netWorthService.js#calculateNetWorthAndDebt",
    function: {
      name: "get_upcoming_expenses",
      description: "Get scheduled recurring expenses, upcoming EMIs, and bills due in the next 30 days.",
      parameters: { type: "object", properties: {} },
    },
    execute: async (userId) => {
      const now = new Date();
      const next30Days = new Date(now.getTime() + (30 * 24 * 60 * 60 * 1000));

      const [recurring, netWorth] = await Promise.all([
        RecurringTransaction.find({
          userId,
          type: "expense",
          $or: [{ active: true }, { isActive: true }],
        }),
        calculateNetWorthAndDebt(userId),
      ]);

      return {
        upcomingRecurringExpenses: recurring.map((r) => ({
          title: r.title,
          amount: r.amount,
          frequency: r.frequency,
          nextRunAt: r.nextRunAt,
          category: r.category,
        })),
        upcomingEmis: netWorth.upcomingEmis,
        totalMonthlyCommitments: (recurring.reduce((s, r) => s + r.amount, 0)) + netWorth.totalMonthlyEmi,
      };
    },
  },
  {
    type: "function",
    category: "financial_overview",
    deterministicFunction: "services/recurringIntelligenceService.js#detectRecurringSubscriptions",
    function: {
      name: "get_recurring_expenses",
      description: "List all active recurring subscriptions, SaaS tools, rent, and monthly commitments.",
      parameters: { type: "object", properties: {} },
    },
    execute: async (userId) => {
      return await detectRecurringSubscriptions(userId);
    },
  },
  {
    type: "function",
    category: "invoice_upi",
    deterministicFunction: "models/Invoice.js#Invoice.find",
    function: {
      name: "get_invoice_summary",
      description: "Get summary of all invoices: paid, unpaid, overdue, total receivables, and collection rate.",
      parameters: { type: "object", properties: {} },
    },
    execute: async (userId) => {
      const invoices = await Invoice.find({ userId });
      const now = new Date();

      let paid = 0;
      let unpaid = 0;
      let overdue = 0;
      let paidCount = 0;
      let unpaidCount = 0;
      let overdueCount = 0;

      invoices.forEach((inv) => {
        const amt = Number(inv.amount || inv.totalAmount || 0);
        if (["Paid", "Partially Paid"].includes(inv.status)) {
          paid += amt;
          paidCount++;
        } else if (inv.status === "Overdue" || (inv.status === "Unpaid" && new Date(inv.dueDate) < now)) {
          overdue += amt;
          overdueCount++;
        } else {
          unpaid += amt;
          unpaidCount++;
        }
      });

      return {
        totalInvoicesCount: invoices.length,
        totalPaidAmount: Math.round(paid),
        paidCount,
        totalUnpaidAmount: Math.round(unpaid),
        unpaidCount,
        totalOverdueAmount: Math.round(overdue),
        overdueCount,
        totalOutstandingReceivables: Math.round(unpaid + overdue),
        collectionRate: (paid + unpaid + overdue) > 0 ? `${Math.round((paid / (paid + unpaid + overdue)) * 100)}%` : "100%",
      };
    },
  },
  {
    type: "function",
    category: "invoice_upi",
    deterministicFunction: "services/invoiceRiskService.js#analyzeInvoiceRisk",
    function: {
      name: "get_invoice_risk",
      description: "Assess payment delay risk on pending and overdue invoices, categorized by client reliability.",
      parameters: { type: "object", properties: {} },
    },
    execute: async (userId) => {
      return await analyzeInvoiceRisk(userId);
    },
  },
  {
    type: "function",
    category: "tax_44ada",
    deterministicFunction: "services/taxIntelligenceService.js#compareAllRegimes",
    function: {
      name: "get_tax_estimate",
      description: "Calculate deterministic Indian income tax liabilities comparing Old Regime, New Regime, and Section 44ADA presumptive taxation.",
      parameters: {
        type: "object",
        properties: {
          regime: { type: "string", enum: ["new", "old", "compare"], description: "Tax regime to compute or compare" },
          grossIncome: { type: "number", description: "Optional explicit annual gross income in INR (defaults to DB YTD income)" },
          eligibleExpenses: { type: "number", description: "Optional explicit business expenses in INR" },
          financialYear: { type: "string", description: "Indian Financial Year, e.g. '2025-26'" },
        },
      },
    },
    execute: async (userId, args = {}) => {
      if (args.grossIncome !== undefined && args.grossIncome !== null) {
        return compareAllRegimes(
          Number(args.grossIncome),
          Number(args.eligibleExpenses || 0),
          args.deductions || {},
          { financialYear: args.financialYear || "2025-26" }
        );
      }

      const now = new Date();
      const fyStart = new Date(now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1, 3, 1);
      const [incomes, expenses, user] = await Promise.all([
        Income.find({ userId, date: { $gte: fyStart } }),
        Expense.find({ userId, date: { $gte: fyStart } }),
        User.findById(userId),
      ]);

      const grossIncome = incomes.reduce((s, i) => s + Number(i.amount || 0), 0);
      const eligibleExpenses = expenses.reduce((s, e) => s + Number(e.amount || 0), 0);

      const deductions = {
        section80C: user?.investments80C || 0,
        section80D: user?.investments80D || 0,
      };

      return compareAllRegimes(grossIncome, eligibleExpenses, deductions, {
        financialYear: args.financialYear || "2025-26",
      });
    },
  },
  {
    type: "function",
    category: "tax_44ada",
    deterministicFunction: "services/taxIntelligenceService.js#calculateRecommendedTaxReserve",
    function: {
      name: "get_tax_reserve",
      description: "Get the recommended tax reserve to set aside from income based on current YTD earnings and tax slabs.",
      parameters: {
        type: "object",
        properties: {
          newIncomeAmount: { type: "number", description: "Optional incoming transaction amount to compute exact marginal reserve for" },
          ytdIncome: { type: "number", description: "Optional explicit YTD income in INR" },
          financialYear: { type: "string", description: "Financial year, e.g. '2025-26'" },
        },
      },
    },
    execute: async (userId, args = {}) => {
      let ytdIncome = args.ytdIncome;
      if (ytdIncome === undefined || ytdIncome === null) {
        const now = new Date();
        const fyStart = new Date(now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1, 3, 1);
        const incomes = await Income.find({ userId, date: { $gte: fyStart } });
        ytdIncome = incomes.reduce((s, i) => s + Number(i.amount || 0), 0);
      }

      return calculateRecommendedTaxReserve({
        ytdIncome: Number(ytdIncome || 0),
        newIncomeAmount: Number(args.newIncomeAmount || 0),
        regime: "new",
        use44ADA: true,
        financialYear: args.financialYear || "2025-26",
      });
    },
  },
  {
    type: "function",
    category: "financial_overview",
    deterministicFunction: "services/healthEngineService.js#calculateDetailedHealthScore",
    function: {
      name: "get_financial_health",
      description: "Get the user's transparent 8-component Financial Health Score (0-100) with detailed component breakdowns.",
      parameters: { type: "object", properties: {} },
    },
    execute: async (userId) => {
      return await calculateDetailedHealthScore(userId);
    },
  },
  {
    type: "function",
    category: "financial_overview",
    deterministicFunction: "services/netWorthService.js#calculateNetWorthAndDebt",
    function: {
      name: "get_net_worth",
      description: "Get total assets, total liabilities, net worth, and asset/liability breakdown.",
      parameters: { type: "object", properties: {} },
    },
    execute: async (userId) => {
      return await calculateNetWorthAndDebt(userId);
    },
  },
  {
    type: "function",
    category: "financial_overview",
    deterministicFunction: "services/netWorthService.js#calculateNetWorthAndDebt",
    function: {
      name: "get_debt_summary",
      description: "Get active loans, EMIs, credit card balances, debt-to-income ratio, and upcoming payment pressure.",
      parameters: { type: "object", properties: {} },
    },
    execute: async (userId) => {
      const data = await calculateNetWorthAndDebt(userId);
      return {
        totalLiabilities: data.totalLiabilities,
        totalMonthlyEmi: data.totalMonthlyEmi,
        dtiPercentage: data.dtiPercentage,
        dtiRisk: data.dtiRisk,
        liabilities: data.liabilities,
        upcomingEmis: data.upcomingEmis,
      };
    },
  },
  {
    type: "function",
    category: "risk_audit",
    deterministicFunction: "services/anomalyService.js#detectSpendingAnomalies + services/anomalyService.js#detectDuplicates",
    function: {
      name: "detect_anomalies",
      description: "Scan for spending spikes, category budget surges, and duplicate transactions.",
      parameters: {
        type: "object",
        properties: {
          months: { type: "integer", description: "Number of past months to scan (defaults to 6)" },
        },
      },
    },
    execute: async (userId, args = {}) => {
      const [spendingAnomalies, duplicates] = await Promise.all([
        detectSpendingAnomalies(userId, args.months || 6),
        detectDuplicates(userId, 3),
      ]);
      return {
        spendingAnomalies: spendingAnomalies.anomalies,
        potentialDuplicates: duplicates,
        hasSufficientData: spendingAnomalies.hasSufficientData,
      };
    },
  },
  {
    type: "function",
    category: "financial_overview",
    deterministicFunction: "services/recurringIntelligenceService.js#detectRecurringSubscriptions",
    function: {
      name: "get_subscription_summary",
      description: "Analyze all detected SaaS software, cloud subscriptions, internet, and recurring expenses with price increases.",
      parameters: { type: "object", properties: {} },
    },
    execute: async (userId) => {
      return await detectRecurringSubscriptions(userId);
    },
  },
  {
    type: "function",
    category: "invoice_upi",
    deterministicFunction: "services/invoiceRiskService.js#analyzeInvoiceRisk",
    function: {
      name: "get_client_payment_reliability",
      description: "Check reliability score and payment delay history for a specific client or all clients.",
      parameters: {
        type: "object",
        properties: {
          clientName: { type: "string", description: "Name of the client to inspect" },
        },
      },
    },
    execute: async (userId, args = {}) => {
      const riskData = await analyzeInvoiceRisk(userId);
      if (args.clientName) {
        const found = riskData.clients?.find(
          (c) => c.clientName.toLowerCase().includes(args.clientName.toLowerCase())
        );
        return found || { message: `No historical invoice records found for client "${args.clientName}".` };
      }
      return riskData;
    },
  },
  {
    type: "function",
    category: "scenario_simulation",
    deterministicFunction: "services/simulationService.js#simulateScenario",
    function: {
      name: "simulate_financial_scenario",
      description: "Simulate what happens if income changes, a major one-time purchase is made, a new recurring expense is added, or an invoice is delayed.",
      parameters: {
        type: "object",
        properties: {
          scenarioType: {
            type: "string",
            enum: ["large_purchase", "income_decrease", "income_increase", "new_recurring_expense", "delayed_invoice", "new_emi"],
            description: "Type of scenario to test",
          },
          amount: { type: "number", description: "One-time purchase or recurring EMI amount in INR" },
          percentage: { type: "number", description: "Income change percentage for income_decrease/income_increase" },
          monthlyRecurring: { type: "number", description: "Added monthly recurring expense in INR" },
          delayDays: { type: "integer", description: "Delay duration in days for delayed_invoice" },
          currentCashBalance: { type: "number", description: "Optional explicit current liquid cash balance in INR" },
          currentMonthlyIncome: { type: "number", description: "Optional explicit current monthly income in INR" },
          currentMonthlyExpense: { type: "number", description: "Optional explicit current monthly expense burn in INR" },
          itemDescription: { type: "string", description: "Description of the item or action (e.g. '₹70k MacBook Air')" },
        },
        required: ["scenarioType"],
      },
    },
    execute: async (userId, args) => {
      return await simulateScenario(userId, args);
    },
  },
  {
    type: "function",
    category: "financial_overview",
    deterministicFunction: "services/profitabilityService.js#calculateProfitabilityOverview",
    function: {
      name: "get_client_profitability",
      description: "Get real effective hourly rates, profit margin %, direct project costs, client ROI tier classification (A/B/C/D), and scope creep alerts for clients and projects.",
      parameters: {
        type: "object",
        properties: {
          clientName: { type: "string", description: "Optional name of specific client to inspect" },
        },
      },
    },
    execute: async (userId, args = {}) => {
      const overview = await calculateProfitabilityOverview(userId);
      if (args.clientName) {
        const found = overview.clients.find((c) =>
          c.clientName.toLowerCase().includes(args.clientName.toLowerCase())
        );
        return found || { message: `No project or billing records found for client "${args.clientName}".` };
      }
      return overview;
    },
  },
  {
    type: "function",
    category: "tds_reconciliation",
    deterministicFunction: "services/tdsReconciliationService.js#run3WayTDSReconciliation",
    function: {
      name: "get_tds_reconciliation",
      description: "Get 3-way TDS reconciliation report matching Invoices, Bank Receipts, and Form 26AS/AIS TDS records with discrepancy reasons and suggested actions.",
      parameters: {
        type: "object",
        properties: {
          financialYear: { type: "string", description: "Financial year, e.g. '2025-26'" },
        },
      },
    },
    execute: async (userId, args = {}) => {
      return await run3WayTDSReconciliation(userId, { financialYear: args.financialYear || "2025-26" });
    },
  },
  {
    type: "function",
    category: "tax_44ada",
    deterministicFunction: "services/taxIntelligenceService.js#compute44ADATax",
    function: {
      name: "calculate_44ada_tax",
      description: "Compute Section 44ADA presumptive taxable deemed profit (50%), statutory eligibility, and total income tax including 4% cess for explicit gross receipts.",
      parameters: {
        type: "object",
        properties: {
          grossReceipts: { type: "number", description: "Annual gross professional receipts in INR" },
          cashReceipts: { type: "number", description: "Annual cash receipts in INR (defaults to 0)" },
          taxpayerType: {
            type: "string",
            enum: ["INDIVIDUAL", "HUF", "PARTNERSHIP_FIRM", "LLP", "COMPANY"],
            description: "Entity type (defaults to INDIVIDUAL)",
          },
          profession: { type: "string", description: "Specified profession code (defaults to INFORMATION_TECHNOLOGY)" },
          regime: { type: "string", enum: ["new", "old"], description: "Tax slab regime applied to deemed profit (defaults to new)" },
          financialYear: { type: "string", description: "Indian Financial Year, e.g. '2025-26' or '2024-25'" },
          metric: { type: "string", enum: ["total_tax", "deemed_profit"], description: "Target output figure to highlight" },
        },
        required: ["grossReceipts"],
      },
    },
    execute: async (_userId, args = {}) => {
      const gross = Number(args.grossReceipts);
      if (!Number.isFinite(gross) || gross < 0) {
        throw new Error("Valid non-negative grossReceipts is required for Section 44ADA calculation.");
      }
      const isNew = args.regime !== "old";
      return await compute44ADATax(gross, isNew, args.deductions || {}, {
        financialYear: args.financialYear || "2025-26",
        cashReceipts: Number(args.cashReceipts || 0),
        taxpayerType: args.taxpayerType || "INDIVIDUAL",
        profession: args.profession || "INFORMATION_TECHNOLOGY",
      });
    },
  },
  {
    type: "function",
    category: "tds_reconciliation",
    deterministicFunction: "services/tdsReconciliationService.js#reconcileSingleTdsEntry",
    function: {
      name: "calculate_tds_reconciliation",
      description: "Compute Section 194J (10% professional / 2% technical) or Section 194C (1% individual / 2% company) TDS deduction, net bank receivable, and reconciliation discrepancy against bank/Form 26AS figures.",
      parameters: {
        type: "object",
        properties: {
          invoiceAmount: { type: "number", description: "Gross invoice amount in INR before TDS" },
          section: {
            type: "string",
            enum: ["194J_professional", "194J_technical", "194C_individual", "194C_company"],
            description: "Applicable TDS section and sub-rate",
          },
          bankReceivedAmount: { type: "number", description: "Optional net amount received in bank statement in INR" },
          form26asTdsAmount: { type: "number", description: "Optional TDS credit reflected in Form 26AS/AIS in INR" },
          financialYear: { type: "string", description: "Financial year, e.g. '2025-26'" },
          mode: { type: "string", enum: ["tds", "net_receivable", "reconcile"], description: "Which output metric to highlight" },
        },
        required: ["invoiceAmount", "section"],
      },
    },
    execute: async (_userId, args = {}) => {
      return await reconcileSingleTdsEntry(args);
    },
  },
  {
    type: "function",
    category: "gst",
    deterministicFunction: "services/taxIntelligenceService.js#calculateGSTStatus",
    function: {
      name: "check_gst_threshold",
      description: "Evaluate Indian GST registration threshold status (₹20L services, ₹10L special-category states, ₹40L goods) with optional incremental invoice projection.",
      parameters: {
        type: "object",
        properties: {
          annualTurnover: { type: "number", description: "Current FY aggregate turnover in INR" },
          newInvoiceAmount: { type: "number", description: "Optional upcoming invoice amount in INR to test crossing" },
          isSpecialCategoryState: { type: "boolean", description: "True if supplier operates from a special-category state (₹10L limit)" },
          supplyType: { type: "string", enum: ["services", "goods"], description: "Supply classification (defaults to services)" },
          isRegistered: { type: "boolean", description: "Whether taxpayer already holds GSTIN" },
          financialYear: { type: "string", description: "Financial year, e.g. '2025-26'" },
          metric: { type: "string", enum: ["remaining", "excess", "effective_turnover"], description: "Target metric to return as final figure" },
        },
        required: ["annualTurnover"],
      },
    },
    execute: async (_userId, args = {}) => {
      if (args.annualTurnover === undefined || args.annualTurnover === null || isNaN(Number(args.annualTurnover))) {
        throw new Error("Valid annualTurnover is required for GST threshold evaluation.");
      }
      return await calculateGSTStatus(
        Number(args.annualTurnover),
        Boolean(args.isRegistered),
        args.financialYear || "2025-26",
        {
          newInvoiceAmount: Number(args.newInvoiceAmount || 0),
          isSpecialCategoryState: Boolean(args.isSpecialCategoryState),
          supplyType: args.supplyType || "services",
        }
      );
    },
  },
  {
    type: "function",
    category: "invoice_upi",
    deterministicFunction: "services/recoveryDrafterService.js#calculateUpiInvoicePayment",
    function: {
      name: "generate_upi_payment_link",
      description: "Generate a zero-fee upi://pay payment link and calculate net payable invoice amount after optional GST addition and TDS deduction.",
      parameters: {
        type: "object",
        properties: {
          upiId: { type: "string", description: "Payee Virtual Payment Address (e.g. 'name@okhdfcbank')" },
          amount: { type: "number", description: "Base invoice fee amount in INR" },
          invoiceNumber: { type: "string", description: "Invoice reference code (defaults to INV-001)" },
          payeeName: { type: "string", description: "Payee display name" },
          gstRate: { type: "number", description: "Optional GST rate percentage (e.g. 18)" },
          tdsRate: { type: "number", description: "Optional TDS rate percentage on base fee (e.g. 10 or 2 or 1)" },
        },
        required: ["upiId", "amount"],
      },
    },
    execute: async (_userId, args = {}) => {
      return calculateUpiInvoicePayment(args);
    },
  },
  {
    type: "function",
    category: "cash_runway",
    deterministicFunction: "services/runwayService.js#computeDirectCashRunway",
    function: {
      name: "calculate_cash_runway",
      description: "Calculate expected and conservative cash runway in months from liquid cash balance, monthly burn rate, optional monthly income, tax reserve, and receivables.",
      parameters: {
        type: "object",
        properties: {
          liquidCash: { type: "number", description: "Available liquid bank/cash balance in INR" },
          monthlyBurn: { type: "number", description: "Average monthly fixed + discretionary expense burn in INR" },
          monthlyIncome: { type: "number", description: "Optional recurring monthly baseline income in INR" },
          receivables: { type: "number", description: "Optional pending receivables weighted at 80%" },
          taxReserve: { type: "number", description: "Optional earmarked tax reserve in INR" },
        },
        required: ["liquidCash", "monthlyBurn"],
      },
    },
    execute: async (userId, args = {}) => {
      if (args.liquidCash !== undefined && args.monthlyBurn !== undefined) {
        return computeDirectCashRunway(args);
      }
      return await calculateCashRunway(userId);
    },
  },
];

module.exports = {
  FINANCIAL_TOOLS,
};
