const asyncHandler = require("express-async-handler");
const { Groq } = require("groq-sdk");
const AIConversation = require("../models/AIConversation");
const AIMessage = require("../models/AIMessage");
const { logAuditEvent } = require("../services/auditService");
const {
  executeToolByName,
  processCopilotTurn,
} = require("../services/copilotEngineService");

const groq = process.env.GROQ_API_KEY && process.env.GROQ_API_KEY !== "your_groq_api_key"
  ? new Groq({ apiKey: process.env.GROQ_API_KEY })
  : null;

/**
 * Primary Copilot Chat Handler with Tool Calling, Confidence Gate, and Traces
 */
const chatWithCopilot = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const { message, conversationId } = req.body;

  if (!message || !message.trim()) {
    return res.status(400).json({ success: false, message: "Message is required." });
  }

  // Find or create conversation
  let conversation;
  if (conversationId) {
    conversation = await AIConversation.findOne({ _id: conversationId, userId });
  }
  if (!conversation) {
    conversation = await AIConversation.create({
      userId,
      title: message.substring(0, 40) + (message.length > 40 ? "..." : ""),
    });
  }

  // Save User message
  await AIMessage.create({
    conversationId: conversation._id,
    userId,
    role: "user",
    content: message,
  });

  const responseData = await processCopilotTurn({
    userId,
    message,
    groqClient: groq,
  });

  // Save Assistant message to history
  await AIMessage.create({
    conversationId: conversation._id,
    userId,
    role: "assistant",
    content: responseData.answer,
    toolCalls: responseData.toolCalls,
    traces: responseData.traces,
    decision: responseData.decision,
  });

  await AIConversation.findByIdAndUpdate(conversation._id, { lastMessageAt: new Date() });

  // Log financial audit event
  await logAuditEvent({
    userId,
    action: "AI_FINANCIAL_QUERY",
    resource: "Copilot",
    resourceId: String(conversation._id),
    details: {
      message: message.substring(0, 100),
      decision: responseData.decision,
      toolCount: responseData.toolCalls?.length,
    },
    req,
  });

  return res.status(200).json({
    success: true,
    data: {
      conversationId: conversation._id,
      answer: responseData.answer,
      decision: responseData.decision,
      toolCalls: responseData.toolCalls || [],
      traces: responseData.traces || [],
      disclaimer: "PaisaMind calculations are deterministic informational estimates. Not formal tax advice.",
    },
  });
});

/**
 * Get message history for a conversation
 */
const getConversationHistory = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const { conversationId } = req.params;

  const messages = await AIMessage.find({ conversationId, userId }).sort({ createdAt: 1 });

  return res.status(200).json({
    success: true,
    data: messages,
  });
});

/**
 * List all conversations for the user
 */
const listConversations = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const conversations = await AIConversation.find({ userId }).sort({ lastMessageAt: -1 });

  return res.status(200).json({
    success: true,
    data: conversations,
  });
});

module.exports = {
  chatWithCopilot,
  getConversationHistory,
  listConversations,
  executeToolByName,
};
