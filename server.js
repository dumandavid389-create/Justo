import "dotenv/config";
import express from "express";
import path from "path";
import { fileURLToPath } from "url";

const app = express();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OPENROUTER_BASE = "https://openrouter.ai/api/v1";
const CHAT_MODEL = process.env.OPENROUTER_CHAT_MODEL || "openrouter/free";
const IMAGE_MODEL = process.env.OPENROUTER_IMAGE_MODEL || "recraft/recraft-v4.1-flash-v2:free";

app.use(express.json({ limit: "36mb" }));
app.use(express.static(path.join(__dirname, "public")));

function requireFreeKey(_req, res, next) {
  if (!process.env.OPENROUTER_API_KEY) {
    return res.status(503).json({
      error: "Justo needs a free OpenRouter API key. Add OPENROUTER_API_KEY in the Render Environment settings."
    });
  }
  next();
}

async function openRouterRequest(endpoint, body) {
  const response = await fetch(`${OPENROUTER_BASE}/${endpoint}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
      "Content-Type": "application/json",
      "HTTP-Referer": process.env.APP_URL || "https://justo-ai-wt2k.onrender.com",
      "X-Title": "Justo"
    },
    body: JSON.stringify(body)
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data?.error?.message || data?.message || `AI provider returned HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return data;
}

function sendError(res, err, fallback) {
  console.error("Justo provider error:", err);
  const status = Number(err?.status);
  res.status(status >= 400 && status < 600 ? status : 500).json({
    error: err?.message || fallback
  });
}

app.post("/api/chat", requireFreeKey, async (req, res) => {
  try {
    const { messages = [], webSearch = false, fileText = "" } = req.body || {};
    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: "Send at least one message." });
    }

    const chatMessages = [{
      role: "system",
      content: "You are Justo, a capable AI assistant. Be accurate, helpful, clear and honest about uncertainty. Help with reasoning, writing, research and programming. For code, provide complete runnable examples and explain exactly where files go. Never claim you performed an action unless you actually did."
    }, ...messages.slice(-24).map((message) => ({
      role: message?.role === "assistant" ? "assistant" : "user",
      content: String(message?.content || "").slice(0, 20000)
    }))];

    if (fileText) {
      chatMessages.push({
        role: "user",
        content: "The user attached this text content. Use it as source material:\n\n" + String(fileText).slice(0, 60000)
      });
    }

    const data = await openRouterRequest("chat/completions", {
      model: CHAT_MODEL,
      messages: chatMessages,
      max_tokens: 3000
    });

    const answer = data?.choices?.[0]?.message?.content;
    res.json({
      answer: typeof answer === "string" ? answer : "I couldn't generate a response.",
      notice: webSearch ? "Web search is not included in Justo's free mode." : undefined
    });
  } catch (err) {
    sendError(res, err, "Justo couldn't answer that message.");
  }
});

app.post("/api/image", requireFreeKey, async (req, res) => {
  try {
    const prompt = String(req.body?.prompt || "").trim();
    if (!prompt) return res.status(400).json({ error: "Describe the image you want." });
    if (prompt.length > 12000) return res.status(400).json({ error: "Your image description is too long." });

    const data = await openRouterRequest("images", {
      model: IMAGE_MODEL,
      prompt
    });

    const item = data?.data?.[0];
    if (item?.b64_json) {
      return res.json({ image: `data:image/png;base64,${item.b64_json}` });
    }
    if (item?.url) {
      const imageResponse = await fetch(item.url);
      if (!imageResponse.ok) throw new Error("The image provider returned an unavailable image URL.");
      const bytes = Buffer.from(await imageResponse.arrayBuffer());
      const contentType = imageResponse.headers.get("content-type") || "image/png";
      return res.json({ image: `data:${contentType};base64,${bytes.toString("base64")}` });
    }
    throw new Error("The free image model returned no image.");
  } catch (err) {
    sendError(res, err, "Free image generation is temporarily unavailable. Try again later.");
  }
});

app.post("/api/image/edit", (_req, res) => {
  res.status(501).json({
    error: "Image editing is not available in Justo's zero-cost mode yet. Free image generation is available; editing requires a provider that supports image inputs."
  });
});

app.post("/api/transcribe", (_req, res) => {
  res.status(501).json({
    error: "Voice transcription is not available in Justo's zero-cost mode yet."
  });
});

app.get("/health", (_req, res) => res.json({
  status: "ok",
  app: "Justo",
  aiProvider: "OpenRouter free tier"
}));

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`Justo is running on port ${port}`));
