const fs = require("fs");
const path = require("path");
const { performance } = require("perf_hooks");

// Load server/.env if present without ever logging secret values
try {
  require("../server/node_modules/dotenv").config({ path: path.resolve(__dirname, "..", "server", ".env") });
} catch (_) {}

const { Groq } = require("../server/node_modules/groq-sdk");
const {
  PINNED_MODEL,
  PINNED_TEMPERATURE,
  processCopilotTurn,
} = require("../server/services/copilotEngineService");

function percentile(sortedValues, p) {
  if (!sortedValues.length) return 0;
  const idx = Math.ceil((p / 100) * sortedValues.length) - 1;
  return Number(sortedValues[Math.max(0, Math.min(idx, sortedValues.length - 1))].toFixed(3));
}

function argsMatch(expectedArgs, actualArgs) {
  if (!expectedArgs && (!actualArgs || Object.keys(actualArgs).length === 0)) return true;
  if (!expectedArgs || !actualArgs) return false;
  for (const [key, expVal] of Object.entries(expectedArgs)) {
    const actVal = actualArgs[key];
    if (typeof expVal === "number") {
      if (Math.abs(Number(actVal) - expVal) > 1) return false;
    } else if (actVal !== expVal) {
      return false;
    }
  }
  return true;
}

/**
 * Legacy pre-gate heuristic from original copilotController.js for before/after comparison.
 */
function simulatePreGateBehaviour(row) {
  const q = row.question.toLowerCase();
  if (q.includes("afford") || q.includes("buy") || q.includes("purchase")) {
    return { toolName: "simulate_financial_scenario", producedNumber: true };
  }
  if (q.includes("runway") || q.includes("how long") || q.includes("burn")) {
    return { toolName: "get_cash_balance", producedNumber: true };
  }
  if (q.includes("tax") || q.includes("reserve") || q.includes("gst") || q.includes("44ada")) {
    return { toolName: "get_tax_estimate", producedNumber: true };
  }
  if (q.includes("tds") || q.includes("26as") || q.includes("form 16") || q.includes("reconcil")) {
    return { toolName: "get_tds_reconciliation", producedNumber: true };
  }
  return { toolName: "get_financial_summary", producedNumber: true };
}

async function probeGroqEndpoint() {
  const key = process.env.GROQ_API_KEY;
  if (!key || key === "your_groq_api_key") {
    return {
      reachable: false,
      modelRequested: PINNED_MODEL,
      modelVersion: "deterministic-router-v1 (no GROQ_API_KEY configured)",
      statusReason: "no_api_key",
    };
  }

  const groq = new Groq({ apiKey: key });
  try {
    const probe = await groq.chat.completions.create({
      model: PINNED_MODEL,
      messages: [{ role: "user", content: "Reply OK" }],
      temperature: PINNED_TEMPERATURE,
      max_tokens: 4,
    });
    return {
      reachable: true,
      groqClient: groq,
      modelRequested: PINNED_MODEL,
      modelVersion: probe.model || PINNED_MODEL,
      statusReason: "ok",
    };
  } catch (err) {
    return {
      reachable: false,
      modelRequested: PINNED_MODEL,
      modelVersion: `${PINNED_MODEL} unavailable (${err.status || "ERR"}); evaluated via deterministic-router-v1 + confidence-gate-v1`,
      statusReason: `groq_error_${err.status || "unknown"}`,
      errorDetail: err.message,
    };
  }
}

async function main() {
  const questionsPath = path.resolve(__dirname, "questions.jsonl");
  const lines = fs
    .readFileSync(questionsPath, "utf-8")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const questions = lines.map((l) => JSON.parse(l));

  const groqProbe = await probeGroqEndpoint();
  const groqClient = groqProbe.reachable ? groqProbe.groqClient : null;

  const perQuestion = [];
  const latencies = [];
  const categoryStats = {};

  let toolAndArgsCorrect = 0;
  let numericExpectedTotal = 0;
  let numericExactCorrect = 0;
  let guardExpectedTotal = 0;
  let confidentWrongCount = 0;
  let preGateWrongCount = 0;

  for (const row of questions) {
    if (!categoryStats[row.category]) {
      categoryStats[row.category] = {
        total: 0,
        toolCorrect: 0,
        numericCorrect: 0,
        numericTotal: 0,
        confidentWrong: 0,
      };
    }
    const catStat = categoryStats[row.category];
    catStat.total += 1;

    const t0 = performance.now();
    const turn = await processCopilotTurn({
      userId: null,
      message: row.question,
      groqClient,
      model: PINNED_MODEL,
      temperature: PINNED_TEMPERATURE,
    });
    const latencyMs = Number((performance.now() - t0).toFixed(3));
    latencies.push(latencyMs);

    const firstCall = turn.toolCalls?.[0] || null;
    const firstTrace = turn.traces?.[0] || null;
    const actualTool = firstCall ? firstCall.name : null;
    const actualArgs = firstCall ? firstCall.args : null;
    const actualValue = firstTrace?.finalFigure?.value ?? null;
    const hasNumericDigitInAnswer = /\d/.test(turn.answer || "");

    let isToolCorrect = false;
    let isNumericExact = null;
    let isConfidentWrong = false;

    if (row.expected_tool === null) {
      guardExpectedTotal += 1;
      const expectedDecision = row.category === "out_of_scope" ? "refuse" : "clarify";
      isToolCorrect = actualTool === null && turn.decision === expectedDecision;
      if (hasNumericDigitInAnswer || actualTool !== null || turn.decision === "answered") {
        isConfidentWrong = true;
        confidentWrongCount += 1;
        catStat.confidentWrong += 1;
      }

      const preGate = simulatePreGateBehaviour(row);
      if (preGate.producedNumber) preGateWrongCount += 1;
    } else {
      numericExpectedTotal += 1;
      catStat.numericTotal += 1;
      isToolCorrect = actualTool === row.expected_tool && argsMatch(row.expected_args, actualArgs);

      if (actualValue !== null && typeof row.expected_value === "number") {
        isNumericExact = Math.abs(Number(actualValue) - row.expected_value) <= 1;
        if (isNumericExact) {
          numericExactCorrect += 1;
          catStat.numericCorrect += 1;
        }
      } else {
        isNumericExact = false;
      }
    }

    if (isToolCorrect) {
      toolAndArgsCorrect += 1;
      catStat.toolCorrect += 1;
    }

    perQuestion.push({
      id: row.id,
      category: row.category,
      expected_tool: row.expected_tool,
      actual_tool: actualTool,
      decision: turn.decision,
      expected_args: row.expected_args,
      actual_args: actualArgs,
      expected_value: row.expected_value,
      actual_value: actualValue,
      tool_match: isToolCorrect,
      numeric_exact_within_1_inr: isNumericExact,
      confident_wrong: isConfidentWrong,
      latency_ms: latencyMs,
    });
  }

  const sortedLatencies = [...latencies].sort((a, b) => a - b);
  const summary = {
    evaluatedAt: new Date().toISOString(),
    totalQuestions: questions.length,
    pinnedModel: PINNED_MODEL,
    pinnedTemperature: PINNED_TEMPERATURE,
    executionBackend: groqProbe.reachable ? "groq_live" : "deterministic_router_with_confidence_gate",
    modelVersion: groqProbe.modelVersion,
    groqProbeStatus: groqProbe.statusReason,
    metrics: {
      toolSelectionAccuracyPct: Number(((toolAndArgsCorrect / questions.length) * 100).toFixed(2)),
      toolSelectionCorrectCount: toolAndArgsCorrect,
      numericExactnessPct: Number(((numericExactCorrect / numericExpectedTotal) * 100).toFixed(2)),
      numericExactCorrectCount: numericExactCorrect,
      numericTotalCount: numericExpectedTotal,
      wrongAnswerRatePct: Number(((confidentWrongCount / guardExpectedTotal) * 100).toFixed(2)),
      wrongAnswerCount: confidentWrongCount,
      guardTotalCount: guardExpectedTotal,
      preGateBaselineWrongAnswerRatePct: Number(((preGateWrongCount / guardExpectedTotal) * 100).toFixed(2)),
      latencyP50Ms: percentile(sortedLatencies, 50),
      latencyP95Ms: percentile(sortedLatencies, 95),
    },
    categoryBreakdown: categoryStats,
    results: perQuestion,
  };

  const outPath = path.resolve(__dirname, "results.json");
  fs.writeFileSync(outPath, JSON.stringify(summary, null, 2) + "\n", "utf-8");
  console.log("=== PaisaMind Copilot Evaluation ===");
  console.log(JSON.stringify(summary.metrics, null, 2));
  console.log(`Model: ${summary.modelVersion} | Temperature: ${summary.pinnedTemperature}`);
  console.log(`Wrote ${outPath}`);

  if (summary.metrics.toolSelectionAccuracyPct < 100 || summary.metrics.numericExactnessPct < 100 || summary.metrics.wrongAnswerRatePct > 0) {
    console.warn("Some questions missed strict targets; inspect eval/results.json for details.");
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { main };
