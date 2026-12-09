import express from "express";
import path from "path";
import { fileURLToPath } from "url";

const app = express();
const __dirname = path.dirname(fileURLToPath(import.meta.url));

app.use(express.static(path.join(__dirname, "public"), {
  maxAge: "1h",
  etag: true
}));

app.get("/health", (_req, res) => res.json({
  status: "ok",
  app: "Justo",
  aiProvider: "Puter.js client-side gateway",
  version: "2.0.0"
}));

app.get("*", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`Justo is running on port ${port}`));
