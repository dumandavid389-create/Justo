import "dotenv/config";
import express from "express";
import OpenAI, { toFile } from "openai";
import path from "path";
import { fileURLToPath } from "url";

const app = express();
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const CHAT_MODEL = process.env.OPENAI_MODEL || "gpt-6.1-sol";
const IMAGE_MODEL = process.env.OPENAI_IMAGE_MODEL || "gpt-image-2.6-sunburst";
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const JSON_BODY_LIMIT = "36mb";

let openai;
function getOpenAI() {
  if (!process.env.OPENAI_API_KEY) {
    throw new Error("OPENAI_API_KEY is not configured on the server.");
  }
  if (!openai) openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  return openai;
}

app.use(express.json({ limit: JSON_BODY_LIMIT }));
app.use(express.static(path.join(__dirname, "public")));

function requireKey(_req, res, next) {
  if (!process.env.OPENAI_API_KEY) {
    return res.status(503).json({
      error: "Justo is not configured yet. Add OPENAI_API_KEY to your hosting environment variables."
    });
  }
  next();
}

function handleError(res, err, fallback) {
  console.error("Justo API error:", err);
  const status = Number(err?.status);
  const safeStatus = status >= 400 && status < 600 ? status : 500;
  res.status(safeStatus).json({
    error: err?.message || fallback
  });
}

app.post("/api/chat", requireKey, async (req, res) => {
  try {
    const { messages = [], webSearch = false, fileText = "" } = req.body || {};
    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: "Send at least one message." });
    }

    const input = messages.slice(-24).map((message) => ({
      role: message?.role === "assistant" ? "assistant" : "user",
      content: String(message?.content || "").slice(0, 20000)
    }));

    if (fileText) {
      input.push({
        role: "user",
        content:
          "The user attached this text content. Use it as source material:\n\n" +
          String(fileText).slice(0, 60000)
      });
    }

    const response = await getOpenAI().responses.create({
      model: CHAT_MODEL,
      instructions: `You are Justo, a capable AI assistant.
Be accurate, helpful, clear and honest about uncertainty.
Help with reasoning, writing, research and programming.
For code, provide complete runnable examples and explain exactly where files go.
Never claim you performed an action unless you actually did.
When web search is enabled, use it for current information and cite sources.`,
      input,
      ...(webSearch ? { tools: [{ type: "web_search_preview" }] } : {})
    });

    res.json({ answer: response.output_text || "I couldn't generate a response." });
  } catch (err) {
    handleError(res, err, "Justo couldn't answer that message.");
  }
});

app.post("/api/image", requireKey, async (req, res) => {
  try {
    const prompt = String(req.body?.prompt || "").trim();
    if (!prompt) {
      return res.status(400).json({ error: "Describe the image you want." });
    }
    if (prompt.length > 12000) {
      return res.status(400).json({ error: "Your image description is too long." });
    }

    const result = await getOpenAI().images.generate({
      model: IMAGE_MODEL,
      prompt,
      quality: "high",
      output_format: "png"
    });

    const image = result.data?.[0]?.b64_json;
    if (!image) throw new Error("The image service returned no image.");

    res.json({ image: `data:image/png;base64,${image}` });
  } catch (err) {
    handleError(res, err, "Image generation failed.");
  }
});

app.post("/api/image/edit", requireKey, async (req, res) => {
  try {
    const { imageData, mimeType, prompt } = req.body || {};
    const instruction = String(prompt || "").trim();

    if (!imageData || !instruction) {
      return res.status(400).json({
        error: "Upload an image and describe the changes you want."
      });
    }
    if (instruction.length > 12000) {
      return res.status(400).json({ error: "Your editing instructions are too long." });
    }

    const allowedTypes = ["image/png", "image/jpeg", "image/webp"];
    if (!allowedTypes.includes(mimeType)) {
      return res.status(400).json({ error: "Use a PNG, JPG or WEBP image." });
    }

    const base64 = String(imageData).replace(
      /^data:image\/(?:png|jpeg|webp);base64,/i,
      ""
    );
    if (!base64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
      return res.status(400).json({ error: "The uploaded image data is invalid." });
    }

    const imageBuffer = Buffer.from(base64, "base64");
    if (!imageBuffer.length || imageBuffer.length > MAX_IMAGE_BYTES) {
      return res.status(413).json({ error: "Images must be smaller than 25 MB." });
    }

    if (!String(imageData).toLowerCase().startsWith(`data:${mimeType};base64,`)) {
      return res.status(400).json({ error: "The image type does not match the uploaded file." });
    }

    const extension = {
      "image/png": "png",
      "image/jpeg": "jpg",
      "image/webp": "webp"
    }[mimeType];

    const imageFile = await toFile(imageBuffer, `justo-upload.${extension}`, {
      type: mimeType
    });

    const editingInstructions = `You are editing the user's supplied original image.

MAIN EDITING INSTRUCTION:
${instruction}

PRESERVATION AND QUALITY:
- Use the uploaded image as the source of truth.
- Make the requested edit accurately.
- Preserve the original subject's identity and recognisable features.
- Preserve faces, expressions, body proportions and important details unless explicitly asked to change them.
- Keep objects, text, logos and background details unchanged unless the instruction requires changing them.
- Do not redesign the entire image when the user asks for a small edit.
- Match lighting, shadows, perspective, reflections, colours and textures naturally.
- Blend new or changed elements realistically into the original photograph.
- Avoid unnecessary changes outside the requested area.
- Do not add extra objects, writing, watermarks or decorations that were not requested.
- If the user requests a creative transformation, follow that request while retaining the source subject where possible.
Return the edited image, not an explanation.`;

    const result = await getOpenAI().images.edit({
      model: IMAGE_MODEL,
      image: imageFile,
      prompt: editingInstructions,
      quality: "high",
      output_format: "png"
    });

    const editedImage = result.data?.[0]?.b64_json;
    if (!editedImage) throw new Error("The image editor returned no edited image.");

    res.json({
      image: `data:image/png;base64,${editedImage}`,
      revisedPrompt: result.data?.[0]?.revised_prompt || null
    });
  } catch (err) {
    handleError(res, err, "Justo couldn't edit that image.");
  }
});

app.post("/api/transcribe", requireKey, async (req, res) => {
  try {
    const { audio, mimeType } = req.body || {};
    if (!audio) return res.status(400).json({ error: "No audio was received." });

    const buffer = Buffer.from(String(audio), "base64");
    if (!buffer.length || buffer.length > 20 * 1024 * 1024) {
      return res.status(413).json({ error: "Audio file is too large." });
    }

    const type = String(mimeType || "audio/webm");
    const extension = type.includes("mp4") ? "mp4" : type.includes("ogg") ? "ogg" : "webm";
    const audioFile = await toFile(buffer, `justo-voice.${extension}`, { type });

    const transcript = await getOpenAI().audio.transcriptions.create({
      model: "gpt-4o-mini-transcribe",
      file: audioFile
    });

    res.json({ text: transcript.text || "" });
  } catch (err) {
    handleError(res, err, "Voice transcription failed.");
  }
});

app.get("/health", (_req, res) => res.json({ status: "ok", app: "Justo" }));

const port = Number(process.env.PORT || 3000);
app.listen(port, () => {
  console.log(`Justo is running on port ${port}`);
});
