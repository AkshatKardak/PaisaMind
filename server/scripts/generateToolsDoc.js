const fs = require("fs");
const path = require("path");
const { FINANCIAL_TOOLS } = require("../tools/financialToolsRegistry");

/**
 * Generates the Markdown documentation directly from FINANCIAL_TOOLS so docs/tools.md
 * stays synchronized with the executable tool contract.
 */
function generateToolsMarkdown() {
  const lines = [];
  lines.push("# PaisaMind Copilot Tool Contract");
  lines.push("");
  lines.push("> Auto-generated from `server/tools/financialToolsRegistry.js` via `node server/scripts/generateToolsDoc.js`. Do not edit by hand.");
  lines.push("");
  lines.push(`**Total Registered Tools:** ${FINANCIAL_TOOLS.length}`);
  lines.push("");
  lines.push("| # | Tool Name | Category | Deterministic Function | Required Arguments |");
  lines.push("|---|---|---|---|---|");

  FINANCIAL_TOOLS.forEach((tool, index) => {
    const fn = tool.function;
    const req = fn.parameters?.required?.length ? fn.parameters.required.map((r) => `\`${r}\``).join(", ") : "_None_";
    const detFn = tool.deterministicFunction || "N/A";
    const cat = tool.category || "general";
    lines.push(`| ${index + 1} | \`${fn.name}\` | \`${cat}\` | \`${detFn}\` | ${req} |`);
  });

  lines.push("");
  lines.push("---");
  lines.push("");
  lines.push("## Tool Specifications");
  lines.push("");

  FINANCIAL_TOOLS.forEach((tool, index) => {
    const fn = tool.function;
    lines.push(`### ${index + 1}. \`${fn.name}\``);
    lines.push("");
    lines.push(`- **Purpose:** ${fn.description}`);
    lines.push(`- **Category:** \`${tool.category || "general"}\``);
    lines.push(`- **Deterministic Function Invoked:** \`${tool.deterministicFunction || "N/A"}\``);
    lines.push("- **Arguments JSON Schema:**");
    lines.push("");
    lines.push("```json");
    lines.push(JSON.stringify(fn.parameters, null, 2));
    lines.push("```");
    lines.push("");
  });

  return lines.join("\n");
}

if (require.main === module) {
  const outPath = path.resolve(__dirname, "..", "..", "docs", "tools.md");
  const markdown = generateToolsMarkdown();

  if (process.argv.includes("--check")) {
    const existing = fs.existsSync(outPath) ? fs.readFileSync(outPath, "utf-8") : "";
    if (existing !== markdown) {
      console.error("docs/tools.md is out of date. Run `node server/scripts/generateToolsDoc.js` to regenerate.");
      process.exit(1);
    }
    console.log("docs/tools.md matches FINANCIAL_TOOLS.");
  } else {
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, markdown, "utf-8");
    console.log(`Generated ${outPath} (${FINANCIAL_TOOLS.length} tools).`);
  }
}

module.exports = {
  generateToolsMarkdown,
};
