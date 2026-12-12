import express from "express";
import path from "path";
import { fileURLToPath } from "url";

const app = express();
const __dirname = path.dirname(fileURLToPath(import.meta.url));

app.use(express.json({ limit: "16mb" }));

app.get("/health", (_req, res) => res.json({
  status: "ok",
  app: "Justo",
  imageEditing: Boolean(process.env.OPENAI_API_KEY),
  version: "2.1.0"
}));

app.post("/api/image/edit", async (req, res) => {
  try {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      return res.status(503).json({ error: "Image editing is not connected yet. Add OPENAI_API_KEY to your hosting environment variables, then redeploy." });
    }

    const { image, instruction } = req.body || {};
    if (typeof instruction !== "string" || !instruction.trim() || instruction.length > 2000) {
      return res.status(400).json({ error: "Enter an edit instruction (up to 2,000 characters)." });
    }
    if (typeof image !== "string" || image.length > 14_000_000) {
      return res.status(400).json({ error: "Upload a PNG, JPG or WEBP image smaller than 10 MB." });
    }

    const match = image.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
    if (!match) return res.status(400).json({ error: "The image must be a PNG, JPG or WEBP file." });

    // Do not help alter real identity, financial, immigration, employment-screening,
    // insurance, academic or other official records. Clearly labelled mockups are okay.
    const prompt = instruction.trim();
    const officialDoc = /\b(passport|driving licence|driver.?s licence|identity card|background check|screening report|right to work|share code|bank statement|payslip|insurance certificate|certificate of insurance|medical certificate|visa|residence permit|proof of address|official record|government document)\b/i.test(prompt);
    const requestsAlteration = /\b(change|replace|edit|alter|remove|erase|update|modify|swap|correct)\b/i.test(prompt);
    const sampleLabel = /\b(sample|specimen|mock[- ]?up|fictional|not real)\b/i.test(prompt);
    if (officialDoc && requestsAlteration && !sampleLabel) {
      return res.status(400).json({ error: "I can’t alter an official record or make it appear genuine with changed details. For a mockup, explicitly request a clearly visible SAMPLE watermark and state that it is fictional." });
    }

    const bytes = Buffer.from(match[2], "base64");
    if (bytes.length > 10 * 1024 * 1024) return res.status(413).json({ error: "Image is larger than 10 MB. Please choose a smaller image." });

    const extension = match[1] === "image/jpeg" ? "jpg" : match[1].split("/")[1];
    const form = new FormData();
    form.append("model", process.env.OPENAI_IMAGE_MODEL || "gpt-image-1");
    form.append("prompt", prompt);
    form.append("image", new Blob([bytes], { type: match[1] }), "uploaded-page." + extension);
    form.append("size", "auto");
    form.append("quality", "medium");

    const response = await fetch("https://api.openai.com/v1/images/edits", {
      method: "POST",
      headers: { Authorization: "Bearer " + apiKey },
      body: form
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = result?.error?.message || "The image editing service could not complete the request.";
      return res.status(response.status === 429 ? 429 : 502).json({ error: message });
    }
    const edited = result?.data?.[0]?.b64_json;
    if (!edited) return res.status(502).json({ error: "The image service returned no edited image. Please try again." });
    res.json({ image: "data:image/png;base64," + edited });
  } catch (error) {
    console.error("Image edit failed:", error);
    res.status(500).json({ error: "Something went wrong while editing the image. Please try again." });
  }
});

app.use(express.static(path.join(__dirname, "public"), { maxAge: "1h", etag: true }));
app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`Justo is running on port ${port}`));
