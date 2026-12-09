const $ = (id) => document.getElementById(id);
const promptBox = $("prompt");
const welcome = $("welcome");
const chat = $("chat");
const sendButton = $("send");

let messages = [];
let attachedText = "";
let attachedImage = null;
let attachedPdf = null;
let pdfText = "";
let imageMode = false;
let recorder = null;
let chunks = [];
let voiceReply = false;
let openRouterKey = localStorage.getItem("justo-openrouter-key") || "";

try { messages = JSON.parse(localStorage.getItem("justo-history") || "[]"); } catch {}
if (!Array.isArray(messages)) messages = [];

function save() {
  try {
    localStorage.setItem("justo-history", JSON.stringify(
      messages.slice(-60).map(({ role, content, image }) => ({ role, content, image }))
    ));
  } catch {}
}

function render() {
  welcome.classList.toggle("hidden", messages.length > 0);
  chat.classList.toggle("hidden", messages.length === 0);
  chat.replaceChildren();

  for (const message of messages) {
    const row = document.createElement("div");
    row.className = "message " + message.role;

    const avatar = document.createElement("div");
    avatar.className = "avatar";
    avatar.textContent = message.role === "user" ? "Y" : "J";

    const body = document.createElement("div");
    body.className = "message-body";
    body.textContent = message.content || "";

    if (message.image) {
      const img = document.createElement("img");
      img.src = message.image;
      img.className = "message-image";
      img.alt = "Image from Justo";
      img.tabIndex = 0;
      img.setAttribute("role", "button");
      img.setAttribute("aria-label", "Open image full screen");
      img.addEventListener("click", () => openImageViewer(message.image));
      img.addEventListener("keydown", event => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          openImageViewer(message.image);
        }
      });
      body.append(img);

      const button = document.createElement("button");
      button.type = "button";
      button.className = "image-download";
      button.textContent = "↓ Save to Photos";
      button.addEventListener("click", () => saveImageToPhotos(message.image));
      body.append(button);
    }

    if (message.role === "assistant" && message.content) {
      const speak = document.createElement("button");
      speak.type = "button";
      speak.className = "tool-button";
      speak.textContent = "🔊 Read aloud";
      speak.addEventListener("click", () => speakText(message.content));
      body.append(speak);
    }

    row.append(avatar, body);
    chat.append(row);
  }
  chat.scrollTop = chat.scrollHeight;
}


function openImageViewer(src) {
  let viewer = $("imageViewer");
  if (!viewer) {
    viewer = document.createElement("div");
    viewer.id = "imageViewer";
    viewer.className = "image-viewer hidden";
    viewer.innerHTML = '<button class="image-viewer-close" type="button" aria-label="Close image">×</button><img alt="Full-size image"><button class="image-viewer-save" type="button">↓ Save to Photos</button>';
    viewer.addEventListener("click", event => {
      if (event.target === viewer || event.target.classList.contains("image-viewer-close")) viewer.classList.add("hidden");
    });
    viewer.querySelector(".image-viewer-save").addEventListener("click", () => saveImageToPhotos(viewer.querySelector("img").src));
    document.body.append(viewer);
  }
  viewer.querySelector("img").src = src;
  viewer.classList.remove("hidden");
}

async function saveImageToPhotos(src) {
  try {
    let blob;
    if (src.startsWith("data:")) {
      const response = await fetch(src);
      blob = await response.blob();
    } else {
      const response = await fetch(src);
      if (!response.ok) throw new Error("Could not download this image.");
      blob = await response.blob();
    }
    const ext = (blob.type.split("/")[1] || "png").replace("jpeg", "jpg");
    const file = new File([blob], "justo-image." + ext, { type: blob.type || "image/png" });
    if (navigator.canShare?.({ files: [file] }) && navigator.share) {
      await navigator.share({ files: [file], title: "Justo image" });
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "justo-image." + ext;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    add("assistant", "Image download started. On iPhone, open the downloaded image and use Share → Save Image to add it to Photos.");
  } catch (error) {
    if (error.name === "AbortError") return;
    const win = window.open(src, "_blank");
    if (!win) add("assistant", "I couldn't open the iPhone save sheet automatically. Tap the image to open it full screen, then press and hold it and choose Save to Photos.");
  }
}

function add(role, content, image) {
  messages.push({ role, content, image });
  save();
  render();
}

function showError(message) {
  add("assistant", "Error: " + message);
}

function typing(on) {
  $("typing")?.remove();
  if (on) {
    const item = document.createElement("div");
    item.id = "typing";
    item.className = "message assistant";
    item.textContent = "Justo is working…";
    chat.append(item);
  }
}

function getApiKey() {
  if (!openRouterKey) {
    const key = prompt("Paste your free OpenRouter API key (sk-or-v1-...). It stays in this browser and is never saved in Justo's GitHub code.");
    if (!key || !key.trim()) throw new Error("Connect a free OpenRouter API key to continue.");
    openRouterKey = key.trim();
    localStorage.setItem("justo-openrouter-key", openRouterKey);
  }
  return openRouterKey;
}

async function activateAI() {
  const key = prompt("Enter your OpenRouter API key. Create one free at openrouter.ai/keys", openRouterKey);
  if (key === null) return;
  if (!key.trim()) { openRouterKey = ""; localStorage.removeItem("justo-openrouter-key"); add("assistant", "OpenRouter key removed from this browser."); return; }
  openRouterKey = key.trim();
  localStorage.setItem("justo-openrouter-key", openRouterKey);
  add("assistant", "OpenRouter connected. Justo is set to use free models only.");
}
function chooseChatModel() { return "openrouter/free"; }
async function callChat(userText) {
  const key = getApiKey();
  const system = { role: "system", content: "You are Justo, a helpful AI assistant. Be accurate, useful, clear and honest about uncertainty. Never claim you performed an action unless you actually did." };
  const history = messages.slice(-24).map(item => ({ role: item.role === "assistant" ? "assistant" : "user", content: String(item.content || "").slice(0, 16000) }));
  if (attachedText) history.push({ role: "user", content: "Attached file content (source material):\\n\\n" + attachedText.slice(0, 60000) });
  if ($("webSearch").checked) throw new Error("Web search is not included in the free-only model route yet. Turn it off to avoid paid search tools.");
  const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { "Authorization": "Bearer " + key, "Content-Type": "application/json", "HTTP-Referer": location.origin, "X-Title": "Justo AI" },
    body: JSON.stringify({ model: "openrouter/free", messages: [system, ...history], max_tokens: 3000 })
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data?.error?.message || "OpenRouter request failed (" + response.status + "). Check your key or free daily limit.");
  return data?.choices?.[0]?.message?.content || "No answer returned.";
}
async function editImage(instruction) {
  add("user", "Please edit this image: " + instruction);
  promptBox.value = "";
  add("assistant", "AI image editing is temporarily unavailable in the free-only setup. OpenRouter's free text models do not guarantee image-editing output. Your original image is unchanged. You can still preview and save it.");
}
async function generateImage(prompt) {
  add("user", "Generate an image: " + prompt);
  promptBox.value = "";
  imageMode = false;
  $("imageMode").classList.remove("recording");
  add("assistant", "AI image generation requires a model that provides image output. The free OpenRouter route currently guarantees free text models only, so I have disabled paid image calls rather than charging you.");
}

