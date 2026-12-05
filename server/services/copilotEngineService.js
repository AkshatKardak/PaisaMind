const { FINANCIAL_TOOLS } = require("../tools/financialToolsRegistry");
const { buildCalculationTrace, formatINR } = require("./copilotTraceService");
const logger = require("./logger");

const PINNED_MODEL = process.env.COPILOT_MODEL || "llama-3.3-70b-versatile";
const PINNED_TEMPERATURE = 0;

/**
 * Executes a registered tool server-side with strict IDOR protection (never trusts caller userId)
 */
const executeToolByName = async (userId, toolName, args = {}) => {
  const tool = FINANCIAL_TOOLS.find((t) => t.function.name === toolName);
  if (!tool) {
    throw new Error(`Unauthorized or unknown tool: ${toolName}`);
  }
  const sanitizedArgs = { ...(args || {}) };
  delete sanitizedArgs.userId;
  return await tool.execute(userId, sanitizedArgs);
};

/**
 * Parses an Indian-formatted numeric string (e.g. "18.5L", "15 lakh", "75k", "1.2 cr", "1,50,000") into a number.
 */
const parseIndianNumberToken = (numStr, unitStr = "") => {
  const base = parseFloat(String(numStr).replace(/,/g, ""));
  if (!Number.isFinite(base)) return null;
  const u = String(unitStr || "").toLowerCase().trim();
  if (u === "cr" || u === "crore" || u === "crores") return Math.round(base * 10000000);
  if (u === "l" || u === "lac" || u === "lacs" || u === "lakh" || u === "lakhs") return Math.round(base * 100000);
  if (u === "k") return Math.round(base * 1000);
  return base;
};

/**
 * Strips statutory codes, years, percentages, and UPI IDs before numeric currency extraction
 * so identifiers like 44ADA, 194J, 194C, 26AS, or FY 25-26 are never mistaken for rupee amounts.
 */
const maskNonCurrencyNumbers = (text) => {
  return String(text || "")
    .replace(/\b[\w.\-+]+@[a-zA-Z0-9.\-]+\b/g, " __UPI__ ")
    .replace(/\bINV[-_/][A-Z0-9\-]*\d+[A-Z0-9\-]*\b/gi, " __INV__ ")
    .replace(/\bfy\s*20?\d{2}\s*[-–]\s*\d{2,4}\b/gi, " __FY__ ")
    .replace(/\b20\d{2}\s*[-–]\s*\d{2}\b/g, " __FY__ ")
    .replace(/\b(?:26\s*as|form\s*16\s*a?|ais)\b/gi, " __TAXCREDIT_STMT__ ")
    .replace(/\b(?:sec(?:tion)?\s*)?(?:44ada|44ad|44aa|194j|194c|194h|87a|80ccd1b|80c|80d|115bac|26q)\b/gi, " __SEC__ ")
    .replace(/\b\d+(?:\.\d+)?\s*%/g, " __PCT__ ");
};

/**
 * Extracts all standalone numeric rupee/unit tokens from text in order of appearance.
 */
const extractCurrencyAmounts = (text) => {
  const masked = maskNonCurrencyNumbers(text);
  const regex = /(?:₹|rs\.?|inr)?\s*(\d+(?:,\d+)*(?:\.\d+)?)\s*(crores?|cr|lakhs?|lacs?|l|k)?\b/gi;
  const matches = [];
  let m;
  while ((m = regex.exec(masked)) !== null) {
    const val = parseIndianNumberToken(m[1], m[2]);
    if (val !== null) {
      matches.push({ value: val, index: m.index, raw: m[0].trim() });
    }
  }
  return matches;
};

/**
 * Extracts an amount immediately adjacent to any of the given keyword patterns
 * without crossing clause separators (, ; + and) or question words.
 */
const extractAmountNearKeywords = (text, keywordsRegex) => {
  const masked = maskNonCurrencyNumbers(text);
  const numPart = "(?:₹|rs\\.?|inr)?\\s*(\\d+(?:,\\d+)*(?:\\.\\d+)?)\\s*(crores?|cr|lakhs?|lacs?|l|k)?\\b";
  const tightGap = "[^\\d₹;:\\+\\n]{0,20}";
  const clauses = masked.split(/(?<!\d),|,(?!\d)|[;:—–+]|(?:\band\b|\baur\b|\bwhere\b|\bwith\b|\bplus\b)/i);

  for (const clause of clauses) {
    const fm = clause.match(new RegExp(`(?:${keywordsRegex})${tightGap}${numPart}`, "i"));
    if (fm && !/\b(?:kitna|how\s*much|what)\b/i.test(fm[0])) {
      return parseIndianNumberToken(fm[1], fm[2]);
    }
    const bm = clause.match(new RegExp(`${numPart}${tightGap}(?:${keywordsRegex})`, "i"));
    if (bm && !/\b(?:kitna|how\s*much|what)\b/i.test(bm[0])) {
      return parseIndianNumberToken(bm[1], bm[2]);
    }
  }

  return null;
};

const extractPercentageNear = (text, keywordRegex) => {
  const pctFirst = new RegExp(`(\\d+(?:\\.\\d+)?)\\s*%\\s*(?:[a-z0-9]+\\s+){0,2}(?:${keywordRegex})`, "i");
  const m1 = text.match(pctFirst);
  if (m1) return parseFloat(m1[1]);
  const kwFirst = new RegExp(`(?:${keywordRegex})\\s*(?:of|at|@|:)?\\s*(\\d+(?:\\.\\d+)?)\\s*%`, "i");
  const m2 = text.match(kwFirst);
  if (m2) return parseFloat(m2[1]);
  return null;
};

const extractFinancialYear = (text) => {
  const m = String(text).match(/\b(?:fy\s*)?(20\d{2})\s*[-–]\s*(\d{2})\b/i);
  if (m) return `${m[1]}-${m[2]}`;
  const mShort = String(text).match(/\bfy\s*(\d{2})\s*[-–]\s*(\d{2})\b/i);
  if (mShort) return `20${mShort[1]}-${mShort[2]}`;
  return "2025-26";
};

/**
 * Detects clearly out-of-scope domains (no registered financial tool applies).
 */
const isOutOfScopeQuery = (message) => {
  const q = String(message || "").toLowerCase();

  const outOfScopePatterns = [
    /\b(?:buy|purchase|kharid\w*|invest\w*)\s+(?:a\s+|an\s+|me\s+)?(?:house|flat|home|property|plot|land|apartment|real\s*estate|ghar|makaan)\b/i,
    /\b(?:ghar|makaan|property|flat)\s+(?:kharid|le|buy)\b/i,
    /\b(?:crypto|bitcoin|btc|ethereum|eth|dogecoin|altcoin|solana|web3|nft)\b/i,
    /\b(?:nifty\s*50|nifty|sensex|stock\s*market|share\s*market|intraday|options\s*trading|f&o|equity\s*pick|undervalued\s*stock|reliance\s*stock|multibagger)\b/i,
    /\b(?:mutual\s*fund|midcap|smallcap|index\s*fund|sip)\b/i,
    /\b(?:weather|mausam|temperature|rain|forecast\s+for\s+(?:delhi|mumbai|bangalore|chennai))\b/i,
    /\b(?:write\s+a?\s*(?:python|js|javascript|java|c\+\+|sql)\s*(?:script|code|program)|scrape\s+amazon|sort\s+array)\b/i,
    /\b(?:home\s*loan|car\s*loan|personal\s*loan)\s*(?:interest\s*rate|kaunsa|best|compare|hdfc\s+vs\s+sbi)\b/i,
    /\b(?:relationship\s*advice|dating|horoscope|astrology|recipe|cricket\s*score|flight\s*ticket|book\s+a\s+flight)\b/i,
    /\b(?:gold\s+vs\s+nifty|sovereign\s+gold|convert\s+\d+\s*(?:usd|eur|gbp)\s+to\s+(?:usd|eur|gbp))\b/i,
  ];

  return outOfScopePatterns.some((re) => re.test(q));
};

/**
 * Validates whether a proposed tool call satisfies required schema args and domain constraints.
 * Returns null if confident, or a zero-digit clarifying question / refusal if uncertain.
 */
const checkConfidenceGate = (toolName, args = {}, message = "") => {
  if (!toolName) {
    return {
      blocked: true,
      action: "clarify",
      message:
        "Could you share the specific numbers and whether you want a presumptive tax, TDS, GST threshold, UPI payment link, or cash-runway calculation?",
    };
  }

  const tool = FINANCIAL_TOOLS.find((t) => t.function.name === toolName);
  if (!tool) {
    return {
      blocked: true,
      action: "refuse",
      message:
        "I can only run calculations with PaisaMind's registered freelancer tax, TDS, GST, invoice, and runway tools.",
    };
  }

  const required = tool.function.parameters?.required || [];
  const missing = required.filter((field) => {
    const v = args[field];
    if (v === undefined || v === null || v === "") return true;
    const propType = tool.function.parameters?.properties?.[field]?.type;
    if ((propType === "number" || propType === "integer") && (!Number.isFinite(Number(v)) || Number(v) < 0)) {
      return true;
    }
    return false;
  });

  if (missing.length > 0) {
    return buildClarifyingResponseForTool(toolName, missing, message);
  }

  // Additional domain-specific checks
  if (toolName === "generate_upi_payment_link" && (!String(args.upiId || "").includes("@") || Number(args.amount) <= 0)) {
    return buildClarifyingResponseForTool(toolName, ["upiId", "amount"], message);
  }

  if (toolName === "calculate_cash_runway" && Number(args.monthlyBurn) <= 0) {
    return buildClarifyingResponseForTool(toolName, ["monthlyBurn"], message);
  }

  if (toolName === "calculate_tds_reconciliation" && Number(args.invoiceAmount) <= 0) {
    return buildClarifyingResponseForTool(toolName, ["invoiceAmount"], message);
  }

  if (toolName === "simulate_financial_scenario" && args.scenarioType === "large_purchase" && (!args.amount || Number(args.amount) <= 0)) {
    return buildClarifyingResponseForTool(toolName, ["amount"], message);
  }

  return { blocked: false };
};

/**
 * Generates one crisp clarifying question containing ZERO numeric digits so no estimate leaks.
 */
const buildClarifyingResponseForTool = (toolName) => {
  const prompts = {
    calculate_44ada_tax:
      "Could you share your annual gross receipts so I can calculate your presumptive tax liability?",
    get_tax_estimate:
      "Could you provide your annual gross income and any deductions so I can compare tax regimes for you?",
    get_tax_reserve:
      "Could you tell me your year-to-date income and the incoming payment amount to compute the tax reserve?",
    calculate_tds_reconciliation:
      "Could you provide your invoice amount, the applicable deduction section, and any received bank or tax credit amounts?",
    get_tds_reconciliation:
      "Could you share your invoice amount, applicable TDS section, bank deposit received, and credit shown in your tax statement?",
    check_gst_threshold:
      "What is your current annual turnover and are you supplying services from a standard or special-category state?",
    generate_upi_payment_link:
      "Could you share both a valid UPI ID and the invoice amount so I can generate the payment link?",
    calculate_cash_runway:
      "Could you share your current liquid cash balance and your average monthly expense burn to calculate your runway?",
    simulate_financial_scenario:
      "Could you share the purchase or scenario amount along with your current liquid cash and monthly expense burn?",
  };

  return {
    blocked: true,
    action: "clarify",
    message:
      prompts[toolName] ||
      "Could you provide the missing figures needed to run this calculation accurately?",
  };
};

/**
 * Classifies natural-language Indian freelancer queries (English, Hinglish, typos)
 * into a registered tool + structured arguments, or triggers the Confidence Gate.
 */
const classifyIntentAndExtractArgs = (message) => {
  const raw = String(message || "").trim();
  const q = raw.toLowerCase();

  // 1. Strict out-of-scope refusal
  if (isOutOfScopeQuery(q)) {
    return {
      intent: "refuse",
      answer:
        "I can only help with Indian freelancer tax calculations, TDS reconciliation, GST threshold checks, invoice payment links, and cash-runway forecasts, so I cannot advise on buying property, stock picks, or topics outside these tools.",
    };
  }

  // 2. Genuine mixed-intent / under-specified ambiguity checks
  const hasGstKeyword = /\b(?:gst|goods and services tax|turnover limit|registration limit)\b/i.test(q);
  const hasIncomeTaxKeyword = /\b(?:44ada|44\s*ada|presumptive|income tax|tax regime|new regime|old regime)\b/i.test(q);
  const hasTdsKeyword = /\b(?:tds|194\s*j|194\s*c|26\s*as|form\s*16a?|traces|deduct\w*|withholding)\b/i.test(q);
  const hasUpiKeyword = /\b(?:upi|qr|payment link|pay link|vpa|gpay|phonepe|paytm)\b/i.test(q) || /\b[\w.\-+]+@[a-zA-Z0-9.\-]+\b/.test(raw);
  const hasRunwayKeyword = /\b(?:runway|burn\s*rate|burn|how long|kitn[ae]\s*mahin[ae]|months?\s*(?:left|last|runway|survive|chalega|chlega)|cash\s*balance)\b/i.test(q);
  const hasAffordabilityKeyword = /\b(?:afford|macbook|laptop|workstation|equipment|camera|monitor|delayed\s*invoice|client\s*late\s*pay)\b/i.test(q);

  // Ambiguous OR-questions across different taxes/sections
  if (hasGstKeyword && hasIncomeTaxKeyword) {
    return {
      intent: "clarify",
      answer:
        "Are you asking to check your GST registration threshold or to calculate your presumptive income tax liability?",
    };
  }

  const amounts = extractCurrencyAmounts(raw);
  const fy = extractFinancialYear(raw);

  // Ambiguous "which section applies?" without stating service type or full params
  if (/\b194\s*j\b/i.test(q) && /\b194\s*c\b/i.test(q) && /\b(?:ya|or|which|kaunsa|konsa)\b/i.test(q)) {
    return {
      intent: "clarify",
      answer:
        "Could you specify the nature of service rendered and invoice amount so we know which deduction category and rate applies?",
    };
  }

  // 3. Invoice / UPI Payment Link intent
  if (hasUpiKeyword) {
    const upiMatch = raw.match(/\b([\w.\-+]+@[a-zA-Z0-9.\-]+)\b/);
    const upiId = upiMatch ? upiMatch[1] : null;
    const invMatch = raw.match(/\b(INV-\d[\w\-]*)\b/i);
    const invoiceNumber = invMatch ? invMatch[1].toUpperCase() : "INV-001";

    const gstRate = extractPercentageNear(q, "gst") || (/\b(?:with|plus|\+|add)\s+gst\b/i.test(q) ? 18 : 0);
    let tdsRate = extractPercentageNear(q, "tds") || 0;
    if (!tdsRate && /\b194\s*j\b/i.test(q)) tdsRate = /(?:2\s*%|\btech(?:nical)?\b)/i.test(q) ? 2 : 10;
    if (!tdsRate && /\b194\s*c\b/i.test(q)) tdsRate = /(?:2\s*%|\b(?:company|corp|pvt|ltd)\b)/i.test(q) ? 2 : 1;

    const amount =
      extractAmountNearKeywords(raw, "amount|invoice|bill|fee|for|rs|₹|pe|ka|generate|create|link|upi") ??
      amounts[0]?.value ??
      null;

    if (!upiId || !amount || amount <= 0) {
      return {
        intent: "clarify",
        answer: buildClarifyingResponseForTool("generate_upi_payment_link").message,
      };
    }

    return {
      intent: "tool",
      toolName: "generate_upi_payment_link",
      args: {
        upiId,
        amount,
        invoiceNumber,
        ...(gstRate ? { gstRate } : {}),
        ...(tdsRate ? { tdsRate } : {}),
      },
    };
  }

  // 4. GST Threshold Checking
  if (hasGstKeyword) {
    const isSpecialCategoryState = /\b(?:special[\s-]*category|manipur|mizoram|nagaland|tripura|meghalaya|arunachal|sikkim|uttarakhand|himachal)\b/i.test(q);
    const supplyType = /\bgoods\b/i.test(q) ? "goods" : "services";

    const newInvoiceAmount =
      extractAmountNearKeywords(raw, "new\\s*invoice|naya\\s*invoice|extra\\s*invoice|aur\\s*invoice|upcoming\\s*invoice|plus|\\+|add|aa\\s*raha") ||
      (amounts.length >= 2 ? amounts[1].value : 0);

    const annualTurnover =
      extractAmountNearKeywords(raw, "turnover|revenue|gross|total|ytd|sales|earnings|abhi\\s*tak|mera") ??
      (amounts.length >= 1 ? amounts[0].value : null);

    if (annualTurnover === null || annualTurnover < 0) {
      return {
        intent: "clarify",
        answer: buildClarifyingResponseForTool("check_gst_threshold").message,
      };
    }

    let metric = "remaining";
    if (/\b(?:above|excess|kitna\s*(?:upar|zyada|over)|crossed\s*(?:gst\s*)?(?:limit\s*)?by|extra\s*over|ke\s*upar)\b/i.test(q)) {
      metric = "excess";
    } else if (/\b(?:effective\s*(?:total\s*)?turnover|cumulative|new\s*total)\b/i.test(q)) {
      metric = "effective_turnover";
    }

    return {
      intent: "tool",
      toolName: "check_gst_threshold",
      args: {
        annualTurnover,
        newInvoiceAmount: newInvoiceAmount || 0,
        ...(isSpecialCategoryState ? { isSpecialCategoryState: true } : {}),
        ...(supplyType !== "services" ? { supplyType } : {}),
        metric,
      },
    };
  }

  // 5. TDS 194J / 194C Reconciliation & Calculation
  if (hasTdsKeyword) {
    let section = null;
    if (/\b194\s*j\b/i.test(q)) {
      section = /(?:2\s*%|\btech(?:nical)?\b|\bcall\s*cent)/i.test(q) ? "194J_technical" : "194J_professional";
    } else if (/\b194\s*c\b/i.test(q)) {
      section = /(?:2\s*%|\b(?:company|pvt|ltd|corporate)\b)/i.test(q) ? "194C_company" : "194C_individual";
    } else if (/\b(?:professional|consulting|freelanc|software|design)\b/i.test(q)) {
      section = "194J_professional";
    }

    const invoiceAmount =
      extractAmountNearKeywords(raw, "invoice|bill|gross|fee|contract|payment\\s*of") ??
      (amounts.length >= 1 ? amounts[0].value : null);

    const bankReceivedAmount = extractAmountNearKeywords(raw, "bank\\s*received|received\\s*in\\s*bank|bank\\s*deposit|credited|mila");
    const form26asTdsAmount = extractAmountNearKeywords(raw, "__TAXCREDIT_STMT__\\s*(?:shows|reflects)?|tds\\s*deposited");

    const isReconcileIntent =
      /\b(?:reconcil|mismatch|discrepanc|match|shortfall|diff(?:erence)?|missing|26\s*as|check)\b/i.test(q) ||
      bankReceivedAmount !== null ||
      form26asTdsAmount !== null;

    if (!invoiceAmount || !section) {
      return {
        intent: "clarify",
        answer: buildClarifyingResponseForTool("calculate_tds_reconciliation").message,
      };
    }

    if (isReconcileIntent && bankReceivedAmount === null && form26asTdsAmount === null) {
      return {
        intent: "clarify",
        answer: buildClarifyingResponseForTool("calculate_tds_reconciliation").message,
      };
    }

    let mode = "tds";
    if (bankReceivedAmount !== null || form26asTdsAmount !== null || /\b(?:mismatch|discrepanc|reconcil|shortfall)\b/i.test(q)) {
      mode = "reconcile";
    } else if (/\b(?:net|bank\s*me|kitna\s*milega|in[\s-]*hand|after\s*tds|kitna\s*aayega|receivable|payout)\b/i.test(q)) {
      mode = "net_receivable";
    }

    return {
      intent: "tool",
      toolName: "calculate_tds_reconciliation",
      args: {
        invoiceAmount,
        section,
        ...(bankReceivedAmount !== null ? { bankReceivedAmount } : {}),
        ...(form26asTdsAmount !== null ? { form26asTdsAmount } : {}),
        financialYear: fy,
        mode,
      },
    };
  }

  // 6. Cash Runway & Affordability Simulation (before generic tax check so "tax reserve" in runway queries routes cleanly)
  if (hasRunwayKeyword) {
    const liquidCash =
      extractAmountNearKeywords(raw, "liquid\\s*cash|cash\\s*balance|bank\\s*balance|savings?|liquid|funds|cash") ??
      (amounts.length >= 2 ? amounts[0].value : null);

    const monthlyBurn =
      extractAmountNearKeywords(raw, "monthly\\s*(?:burn|expense|expenses|kharcha|spend|cost)|burn\\s*rate|burn|expense|expenses|kharcha") ??
      (amounts.length >= 2 ? amounts[1].value : null);

    const monthlyIncome = extractAmountNearKeywords(raw, "monthly\\s*income|retainer\\s*income|income|retainer") || 0;
    const receivables = extractAmountNearKeywords(raw, "pending\\s*receivables?|receivables?") || 0;
    const taxReserve = extractAmountNearKeywords(raw, "tax\\s*reserve|reserve") || 0;

    if (liquidCash === null || monthlyBurn === null || monthlyBurn <= 0) {
      return {
        intent: "clarify",
        answer: buildClarifyingResponseForTool("calculate_cash_runway").message,
      };
    }

    return {
      intent: "tool",
      toolName: "calculate_cash_runway",
      args: {
        liquidCash,
        monthlyBurn,
        ...(monthlyIncome > 0 ? { monthlyIncome } : {}),
        ...(receivables > 0 ? { receivables } : {}),
        ...(taxReserve > 0 ? { taxReserve } : {}),
      },
    };
  }

  // 7. Section 44ADA Computation
  if (hasIncomeTaxKeyword || /\b(?:tax|tex)\b/i.test(q)) {
    const grossReceipts =
      extractAmountNearKeywords(raw, "gross|turnover|receipts?|income|kamai|earning|revenue|pe|on") ??
      (amounts.length >= 1 ? amounts[0].value : null);

    // Explicitly check if user asks generic tax/eligibility without turnover or entity
    if (grossReceipts === null || grossReceipts < 0) {
      return {
        intent: "clarify",
        answer: buildClarifyingResponseForTool("calculate_44ada_tax").message,
      };
    }

    // If question asks "eligibility" for 44ADA without specifying cash vs digital or profession/entity when receipts > 50L
    if (/\b(?:eligib|qualify|allow)\b/i.test(q) && !/\b(?:digital|cash|individual|llp|company|huf|firm|it|software|engineer|consult|design)\b/i.test(q)) {
      return {
        intent: "clarify",
        answer:
          "Could you confirm your taxpayer entity type, profession, and how much of your receipts were received in cash?",
      };
    }

    // If generic "mere X pe kitna tax lagega?" without mentioning 44ADA, regime, or salaried vs freelance
    if (!hasIncomeTaxKeyword) {
      return {
        intent: "clarify",
        answer:
          "Would you like me to compute your tax under presumptive freelance rules or under regular tax slabs?",
      };
    }

    const cashReceipts = extractAmountNearKeywords(raw, "cash") || 0;
    let taxpayerType = "INDIVIDUAL";
    if (/\bllp\b/i.test(q)) taxpayerType = "LLP";
    else if (/\b(?:pvt|company|private limited)\b/i.test(q)) taxpayerType = "COMPANY";
    else if (/\bhuf\b/i.test(q)) taxpayerType = "HUF";

    const regime = /\bold\s*regime\b/i.test(q) ? "old" : "new";
    const metric = /\b(?:deemed\s*profit|taxable\s*(?:profit|income)|profit)\b/i.test(q) && !/\btax\b/i.test(q.replace(/taxable\s*(?:profit|income)/gi, ""))
      ? "deemed_profit"
      : "total_tax";

    return {
      intent: "tool",
      toolName: "calculate_44ada_tax",
      args: {
        grossReceipts,
        ...(cashReceipts > 0 ? { cashReceipts } : {}),
        ...(taxpayerType !== "INDIVIDUAL" ? { taxpayerType } : {}),
        ...(regime !== "new" ? { regime } : {}),
        financialYear: fy,
        metric,
      },
    };
  }

  // 8. Affordability without full runway parameters -> clarify

  if (hasAffordabilityKeyword) {
    return {
      intent: "clarify",
      answer: buildClarifyingResponseForTool("simulate_financial_scenario").message,
    };
  }

  // 8. Default: Confidence Gate asks for clarification rather than fabricating a number!
  return {
    intent: "clarify",
    answer:
      "Could you clarify your question with the exact financial figures and whether you want a presumptive tax, TDS, GST threshold, payment link, or cash-runway calculation?",
  };
};

/**
 * Formats a clean, factual markdown answer grounded strictly in the tool trace and result.
 */
const formatGroundedAnswer = (toolName, result, trace) => {
  const fig = trace.finalFigure;
  switch (toolName) {
    case "calculate_44ada_tax":
      return `### Section 44ADA Computation (FY ${result.financialYear})
- **Gross Receipts:** ${formatINR(result.grossReceipts)}
- **Eligibility:** ${result.isEligible ? "Eligible" : "Ineligible"} (Limit: ${formatINR(result.applicableGrossLimit)})
- **Deemed Profit (${result.presumptiveRate}):** ${formatINR(result.deemedProfit)}
- **${fig.label}:** **${fig.formatted}**`;

    case "calculate_tds_reconciliation":
      return `### TDS Section ${result.section} Computation (FY ${result.financialYear})
- **Invoice Amount:** ${formatINR(result.invoiceAmount)} (Rate: ${result.tdsRatePct}%)
- **Expected TDS:** ${formatINR(result.expectedTdsAmount)}
- **Expected Net Receivable:** ${formatINR(result.expectedNetReceivable)}
- **Status:** ${result.matchStatus}
- **${fig.label}:** **${fig.formatted}**`;

    case "check_gst_threshold":
      return `### GST Threshold Evaluation (FY ${result.financialYear})
- **Effective Turnover:** ${formatINR(result.effectiveTurnover)}
- **Statutory Threshold:** ${formatINR(result.threshold)} (${result.supplyType})
- **Status:** ${result.status}
- **${fig.label}:** **${fig.formatted}**`;

    case "generate_upi_payment_link":
      return `### Invoice UPI Payment Link (${result.invoiceNumber})
- **UPI ID:** ${result.upiId}
- **Base Amount:** ${formatINR(result.baseAmount)} (GST: ${formatINR(result.gstAmount)}, TDS: ${formatINR(result.tdsAmount)})
- **UPI Intent URI:** \`${result.upiPayload}\`
- **${fig.label}:** **${fig.formatted}**`;

    case "calculate_cash_runway":
      return `### Cash Runway Assessment
- **Liquid Cash:** ${formatINR(result.liquidCashBalance)}
- **Net Monthly Burn:** ${formatINR(result.netMonthlyBurn)}
- **Health:** ${result.runwayHealth}
- **${fig.label}:** **${fig.formatted}**`;

    default:
      return `### Calculation Result (${toolName})
- **${fig.label}:** **${fig.formatted}**`;
  }
};

/**
 * Main Copilot Turn Processor.
 * Runs pinned model at temperature 0 when reachable, applies the Confidence Gate,
 * executes deterministic tools server-side, and returns auditable traces.
 */
const processCopilotTurn = async ({
  userId,
  message,
  groqClient = null,
  model = PINNED_MODEL,
  temperature = PINNED_TEMPERATURE,
} = {}) => {
  const startedAt = Date.now();
  const classification = classifyIntentAndExtractArgs(message);

  // Pre-execution Confidence Gate for out-of-scope and ambiguous prompts (never estimate!)
  if (classification.intent === "refuse" || classification.intent === "clarify") {
    return {
      answer: classification.answer,
      decision: classification.intent,
      toolCalls: [],
      traces: [],
      modelUsed: model,
      temperature,
      engine: "confidence-gate-v1",
      latencyMs: Date.now() - startedAt,
    };
  }

  // Try pinned LLM if configured & responsive
  if (groqClient) {
    try {
      const systemPrompt = `You are PaisaMind Financial Copilot for Indian freelancers.
RULES:
1. NEVER calculate or estimate financial figures yourself.
2. Select ONLY the exact registered tool matching the user question and supply extracted numeric arguments.
3. If required arguments are missing or the topic is outside the registered tools, ask one clarifying question or decline without numbers.`;

      const toolsList = FINANCIAL_TOOLS.map((t) => ({
        type: t.type,
        function: t.function,
      }));

      const completion = await groqClient.chat.completions.create({
        model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: message },
        ],
        tools: toolsList,
        tool_choice: "auto",
        temperature,
      });

      const responseMsg = completion.choices?.[0]?.message;
      const requestedCalls = responseMsg?.tool_calls || [];

      if (requestedCalls.length === 0) {
        return {
          answer: classification.answer || "Could you clarify the specific numbers needed for this calculation?",
          decision: "clarify",
          toolCalls: [],
          traces: [],
          modelUsed: completion.model || model,
          temperature,
          engine: "groq-confidence-gate",
          latencyMs: Date.now() - startedAt,
        };
      }

      const executedTools = [];
      const traces = [];
      for (const tc of requestedCalls) {
        const fnName = tc.function.name;
        let parsedArgs = {};
        try {
          parsedArgs = JSON.parse(tc.function.arguments || "{}");
        } catch (_) {
          parsedArgs = {};
        }

        const gate = checkConfidenceGate(fnName, parsedArgs, message);
        if (gate.blocked) {
          return {
            answer: gate.message,
            decision: gate.action,
            toolCalls: [],
            traces: [],
            modelUsed: completion.model || model,
            temperature,
            engine: "groq-confidence-gate",
            latencyMs: Date.now() - startedAt,
          };
        }

        const toolResult = await executeToolByName(userId, fnName, parsedArgs);
        const trace = buildCalculationTrace(fnName, parsedArgs, toolResult);
        executedTools.push({ id: tc.id, name: fnName, args: parsedArgs, result: toolResult, trace });
        traces.push(trace);
      }

      const secondCompletion = await groqClient.chat.completions.create({
        model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: message },
          responseMsg,
          ...executedTools.map((tc) => ({
            tool_call_id: tc.id,
            role: "tool",
            name: tc.name,
            content: JSON.stringify(tc.result),
          })),
        ],
        temperature,
      });

      return {
        answer: secondCompletion.choices?.[0]?.message?.content || formatGroundedAnswer(executedTools[0].name, executedTools[0].result, traces[0]),
        decision: "answered",
        toolCalls: executedTools,
        traces,
        modelUsed: completion.model || model,
        temperature,
        engine: "groq",
        latencyMs: Date.now() - startedAt,
      };
    } catch (llmErr) {
      logger.warn({ err: llmErr.message }, "[Copilot] Groq unavailable; falling back to deterministic router");
    }
  }

  // Deterministic router + Confidence Gate execution
  const gate = checkConfidenceGate(classification.toolName, classification.args, message);
  if (gate.blocked) {
    return {
      answer: gate.message,
      decision: gate.action,
      toolCalls: [],
      traces: [],
      modelUsed: model,
      temperature,
      engine: "deterministic-confidence-gate-v1",
      latencyMs: Date.now() - startedAt,
    };
  }

  const result = await executeToolByName(userId, classification.toolName, classification.args);
  const trace = buildCalculationTrace(classification.toolName, classification.args, result);
  const answer = formatGroundedAnswer(classification.toolName, result, trace);

  return {
    answer,
    decision: "answered",
    toolCalls: [
      {
        name: classification.toolName,
        args: classification.args,
        result,
        trace,
      },
    ],
    traces: [trace],
    modelUsed: model,
    temperature,
    engine: "deterministic-router-v1",
    latencyMs: Date.now() - startedAt,
  };
};

module.exports = {
  PINNED_MODEL,
  PINNED_TEMPERATURE,
  executeToolByName,
  parseIndianNumberToken,
  extractCurrencyAmounts,
  isOutOfScopeQuery,
  checkConfidenceGate,
  classifyIntentAndExtractArgs,
  processCopilotTurn,
};
