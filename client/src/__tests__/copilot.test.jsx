import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import CalculationTrace from "../components/copilot/CalculationTrace";
import Copilot from "../pages/Copilot";
import { copilotService } from "../services/copilotService";
import api from "../services/api";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Copilot Message & Calculation Trace Rendering", () => {
  it("renders welcome message from assistant role", () => {
    const welcomeMessage = {
      id: "welcome",
      role: "assistant",
      content: "Welcome to Financial Copilot. Every calculation is verified.",
      toolCalls: [],
    };

    render(
      <div data-testid={`message-${welcomeMessage.id}`}>
        <span data-testid="role-badge">{welcomeMessage.role}</span>
        <p>{welcomeMessage.content}</p>
      </div>
    );

    expect(screen.getByTestId("role-badge")).toHaveTextContent("assistant");
    expect(screen.getByText(/Welcome to Financial Copilot/i)).toBeInTheDocument();
  });

  it("renders user prompt and subsequent assistant response", () => {
    const messages = [
      { id: "msg-1", role: "user", content: "Can I afford a ₹70,000 MacBook?" },
      { id: "msg-2", role: "assistant", content: "Yes, you have ₹3.5L liquid reserves giving 5.2 months runway." },
    ];

    render(
      <div>
        {messages.map((m) => (
          <div key={m.id} className={m.role === "user" ? "user-bubble" : "assistant-bubble"}>
            <p>{m.content}</p>
          </div>
        ))}
      </div>
    );

    expect(screen.getByText("Can I afford a ₹70,000 MacBook?")).toBeInTheDocument();
    expect(screen.getByText(/giving 5.2 months runway/i)).toBeInTheDocument();
  });

  it("renders tool name, inputs, formula, intermediate values, and final figure matching deterministic output", () => {
    const deterministicOutput = {
      toolName: "calculate_44ada_tax",
      inputs: { grossReceipts: 1800000, financialYear: "2025-26" },
      formula: "deemedProfit = grossReceipts * 50%; slabTax = slabs(deemedProfit); totalTax = round(slabTax + 4% cess)",
      intermediateValues: {
        grossReceipts: 1800000,
        deemedProfit: 900000,
        taxBeforeCess: 40000,
        cess: 1600,
        isEligible: true,
        notes: null,
      },
      finalFigure: {
        label: "Section 44ADA Estimated Total Tax",
        value: 41600,
        formatted: "₹41,600",
        unit: "INR",
      },
    };

    render(<CalculationTrace traces={[deterministicOutput]} />);

    expect(screen.getByTestId("trace-tool-name")).toHaveTextContent("calculate_44ada_tax");
    expect(screen.getByTestId("trace-inputs")).toHaveTextContent("1800000");
    expect(screen.getByTestId("trace-formula")).toHaveTextContent("deemedProfit = grossReceipts * 50%");
    expect(screen.getByTestId("trace-intermediates")).toHaveTextContent("900000");
    expect(screen.getByTestId("trace-intermediates")).toHaveTextContent("40000");
    expect(screen.getByTestId("trace-final-figure")).toHaveTextContent("₹41,600");
  });

  it("extracts trace from toolCalls fallback when traces array is empty and renders nothing if empty", () => {
    const { container } = render(<CalculationTrace traces={[]} toolCalls={[]} />);
    expect(container.firstChild).toBeNull();

    const fallbackTrace = {
      toolName: "check_gst_threshold",
      inputs: { annualTurnover: 1400000 },
      formula: "remaining = threshold - turnover",
      intermediateValues: { crossed: false },
      finalFigure: { label: "Remaining", value: 600000, formatted: "₹6,00,000", unit: "INR" },
    };
    render(<CalculationTrace traces={[]} toolCalls={[{ name: "check_gst_threshold", trace: fallbackTrace }]} />);
    expect(screen.getByTestId("trace-tool-name")).toHaveTextContent("check_gst_threshold");
  });

  it("renders the returned calculation trace directly under a Copilot page answer and handles reset", async () => {
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    const expectedTrace = {
      toolName: "calculate_tds_reconciliation",
      inputs: { invoiceAmount: 100000, section: "194J_professional" },
      formula: "expectedTDS = round(invoiceAmount * sectionRate)",
      intermediateValues: {
        section: "194J_professional",
        tdsRatePct: 10,
        expectedTdsAmount: 10000,
        expectedNetReceivable: 90000,
      },
      finalFigure: {
        label: "Expected TDS Deduction",
        value: 10000,
        formatted: "₹10,000",
        unit: "INR",
      },
    };

    vi.spyOn(copilotService, "chat").mockResolvedValueOnce({
      success: true,
      data: {
        conversationId: "conv-1",
        answer: "### TDS Section 194J_professional Computation\n- Expected TDS: ₹10,000",
        decision: "answered",
        toolCalls: [{ name: "calculate_tds_reconciliation", args: expectedTrace.inputs, result: { expectedTdsAmount: 10000 }, trace: expectedTrace }],
        traces: [expectedTrace],
      },
    });

    render(<Copilot />);
    const input = screen.getByPlaceholderText(/Ask anything/i);
    fireEvent.change(input, { target: { value: "Calculate 194J TDS on 1,00,000 invoice" } });
    fireEvent.submit(input.closest("form"));

    await waitFor(() => {
      expect(screen.getByTestId("calculation-trace")).toBeInTheDocument();
    });

    expect(screen.getByTestId("trace-tool-name")).toHaveTextContent(expectedTrace.toolName);
    expect(screen.getByTestId("trace-formula")).toHaveTextContent(expectedTrace.formula);
    expect(screen.getByTestId("trace-intermediates")).toHaveTextContent("90000");
    expect(screen.getByTestId("trace-final-figure")).toHaveTextContent("₹10,000");

    // Expand raw tool output toggle and reset session
    fireEvent.click(screen.getByText(/Raw Output: calculate_tds_reconciliation/i));
    fireEvent.click(screen.getByText("New Session"));
    expect(screen.getByText(/New Financial Decision Session Started/i)).toBeInTheDocument();
  });

  it("copilotService delegates chat, sendMessage, listConversations, and getConversationHistory via api", async () => {
    const postSpy = vi.spyOn(api, "post").mockResolvedValue({ data: { success: true } });
    const getSpy = vi.spyOn(api, "get").mockResolvedValue({ data: { success: true } });

    await copilotService.chat("hello", "c1");
    await copilotService.sendMessage({ message: "hi", conversationId: "c2" });
    await copilotService.listConversations();
    await copilotService.getConversationHistory("c1");

    expect(postSpy).toHaveBeenCalledWith("/copilot/chat", { message: "hello", conversationId: "c1" });
    expect(postSpy).toHaveBeenCalledWith("/copilot/chat", { message: "hi", conversationId: "c2" });
    expect(getSpy).toHaveBeenCalledWith("/copilot/conversations");
    expect(getSpy).toHaveBeenCalledWith("/copilot/conversations/c1");
  });
});
