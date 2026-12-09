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

function ensurePuter() {
  if (!window.puter?.ai) {
    throw new Error("The AI service did not load. Refresh the page and try again.");
  }
  return window.puter;
}

async function activateAI() {
  try {
    const p = ensurePuter();
    if (p.auth?.isSignedIn?.()) {
      const user = await p.auth.getUser();
      add("assistant", "AI is connected" + (user?.username ? " as " + user.username : "") + ".");
      return;
    }
    await p.auth.signIn();
    const user = await p.auth.getUser();
    add("assistant", "AI connected" + (user?.username ? " as " + user.username : "") + ". You can start chatting.");
  } catch (error) {
    showError(error.message || "Could not connect your AI account.");
  }
}

function chooseChatModel(text, webSearch) {
  if (webSearch) return "openai/gpt-5.3-chat";
  const value = text.toLowerCase();
  const coding = /\b(code|coding|javascript|typescript|python|java|swift|html|css|sql|debug|program|function|api|github|terminal)\b/.test(value);
  const reasoning = /\b(prove|derive|complex|step by step|mathematical|algorithm|architecture|compare in depth|reasoning)\b/.test(value);
  if (coding || reasoning) return "deepseek/deepseek-v4-pro";
  return "google/gemini-3.6-flash";
}

function getTextFromResponse(response) {
  const candidates = [
    response?.message?.content,
    response?.content,
    response?.text,
    response?.message?.text,
    typeof response?.message === "string" ? response.message : null
  ];
  for (const content of candidates) {
    if (typeof content === "string" && content.trim()) return content;
    if (Array.isArray(content)) {
      const text = content.map(part => typeof part === "string" ? part : part?.text || part?.content || "").filter(Boolean).join("\\n");
      if (text) return text;
    }
  }
  return "I’ve finished processing your request.";
}

async function callChat(userText) {
  const p = ensurePuter();
  const system = {
    role: "system",
    content: "You are Justo, a helpful AI assistant. Be accurate, useful, clear and honest about uncertainty. Never claim you performed an action unless you actually did."
  };
  const history = messages.slice(-24).map(item => ({
    role: item.role === "assistant" ? "assistant" : "user",
    content: String(item.content || "").slice(0, 16000)
  }));
  if (attachedText) {
    history.push({
      role: "user",
      content: "The user attached this text file. Treat it as source material:\n\n" + attachedText.slice(0, 60000)
    });
  }

  const model = chooseChatModel(userText, $("webSearch").checked);
  const options = { model, max_tokens: 3000 };
  if ($("webSearch").checked) options.tools = [{ type: "web_search" }];

  let response;
  try {
    response = await p.ai.chat([system, ...history], options);
  } catch (firstError) {
    if ($("webSearch").checked) {
      throw new Error("Web search is unavailable for this model right now. Turn off Web search and try again. " + firstError.message);
    }
    response = await p.ai.chat([system, ...history], { model: "google/gemini-3.6-flash", max_tokens: 2500 });
  }
  return getTextFromResponse(response);
}

async function send() {
  const text = promptBox.value.trim();

  if (attachedImage) {
    if (!text) {
      showError("Describe what you want changed in the uploaded image.");
      return;
    }
    return editImage(text);
  }

  if (attachedPdf) return handlePdfRequest(text || "Please analyse this PDF.");

  if (imageMode) {
    if (!text) {
      showError("Describe the image you want Justo to create.");
      return;
    }
    return generateImage(text);
  }

  if (!text && !attachedText && !pdfText) return;

  const userText = text || "Please analyse the attached file.";
  add("user", userText);
  promptBox.value = "";
  sendButton.disabled = true;
  typing(true);

  try {
    const answer = await callChat(userText);
    $("typing")?.remove();
    add("assistant", answer);
    clearAttachment();
    if (voiceReply) await speakText(answer);
  } catch (error) {
    $("typing")?.remove();
    showError(error.message || "Justo could not answer.");
  } finally {
    sendButton.disabled = false;
  }
}

function dataUrlToFile(dataUrl, name, mimeType) {
  const [header, encoded] = dataUrl.split(",");
  const bytes = atob(encoded);
  const array = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) array[i] = bytes.charCodeAt(i);
  return new File([array], name || "image.png", { type: mimeType || header.match(/data:(.*?);/)?.[1] || "image/png" });
}

async function editImage(instruction) {
  const original = attachedImage;
  add("user", "Please edit this image: " + instruction);
  promptBox.value = "";
  sendButton.disabled = true;
  typing(true);

  try {
    const p = ensurePuter();
    const file = dataUrlToFile(original.dataUrl, original.name, original.type);
    const result = await p.ai.chat(
      instruction + ". Edit the supplied image and return the edited image. Preserve everything not mentioned in the instruction.",
      file,
      false,
      { model: "google/gemini-3-pro-image-preview", image_config: { image_size: "4K" } }
    );
    const image = result?.message?.images?.[0]?.image_url?.url || result?.message?.images?.[0]?.url;
    if (!image) throw new Error(getTextFromResponse(result) || "The image model returned no edited image.");
    $("typing")?.remove();
    add("assistant", "Here is your edited image.", image);
    attachedImage = { dataUrl: image, type: "image/png", name: "justo-edited-image.png" };
    $("attachment").classList.add("hidden");
    $("attachment").replaceChildren();
    promptBox.placeholder = "Describe another change to this image…";
  } catch (error) {
    $("typing")?.remove();
    showError(error.message || "Image editing failed.");
  } finally {
    sendButton.disabled = false;
  }
}

async function generateImage(prompt) {
  add("user", "Generate an image: " + prompt);
  promptBox.value = "";
  imageMode = false;
  $("imageMode").classList.remove("recording");
  sendButton.disabled = true;
  typing(true);

  try {
    const p = ensurePuter();
    const result = await p.ai.chat(prompt, {
      model: "gemini-3.1-flash-image-preview",
      image_config: { image_size: "1K" }
    });
    const image = result?.message?.images?.[0]?.image_url?.url;
    if (!image) throw new Error(getTextFromResponse(result) || "The image model returned no image.");
    $("typing")?.remove();
    add("assistant", "Here is the image I created.", image);
  } catch (error) {
    $("typing")?.remove();
    showError(error.message || "Image generation failed.");
  } finally {
    sendButton.disabled = false;
  }
}

async function loadPdfEngines() {
  if (!window.PDFLib) await new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js";
    script.onload = resolve;
    script.onerror = () => reject(new Error("PDF editor could not load."));
    document.head.append(script);
  });
  if (!window.__justoPdfJS) {
    window.__justoPdfJS = await import("https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.mjs");
    window.__justoPdfJS.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.mjs";
  }
  return { PDFLib: window.PDFLib, pdfjs: window.__justoPdfJS };
}

async function extractPdf(file) {
  const { pdfjs } = await loadPdfEngines();
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await pdfjs.getDocument({ data }).promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const content = await page.getTextContent();
    let text = content.items.map(item => item.str || "").join(" ").replace(/\s+/g, " ").trim();
    if (text.length < 25) {
      const viewport = page.getViewport({ scale: 1.6 });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
      const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
      if (blob && blob.size < 10 * 1024 * 1024) {
        try { text = await ensurePuter().ai.img2txt(blob, { provider: "mistral" }); }
        catch { text = await ensurePuter().ai.img2txt(blob); }
      }
      canvas.width = 0;
      canvas.height = 0;
    }
    pages.push("PAGE " + n + "\n" + (text || "[No readable text detected.]"));
  }
  return { bytes: data, pages: doc.numPages, text: pages.join("\n\n") };
}

async function handlePdfRequest(instruction) {
  const { PDFLib } = await loadPdfEngines();
  const doc = await PDFLib.PDFDocument.load(attachedPdf.bytes);
  const pageCount = doc.getPageCount();
  const lower = instruction.toLowerCase();
  const del = lower.match(/(?:delete|remove) pages? (\d+(?:\s*(?:,|and)\s*\d+)*)/i);
  const rot = lower.match(/rotate page (\d+) (90|180|270)/i);
  const addText = instruction.match(/add text [“"'](.+?)[”"'] to page (\d+)/i);

  if (del) {
    const nums = [...del[1].matchAll(/\d+/g)].map(m => Number(m[0])).sort((a,b)=>b-a);
    for (const n of nums) {
      if (n < 1 || n > doc.getPageCount()) throw new Error("Page number out of range.");
      doc.removePage(n - 1);
    }
    downloadPdf(await doc.save(), attachedPdf.name);
    add("assistant", "Removed page(s) " + nums.reverse().join(", ") + ". Downloaded a new copy; the original is unchanged.");
    return;
  }

  if (rot) {
    const n = Number(rot[1]);
    if (n < 1 || n > pageCount) throw new Error("Page number out of range.");
    const page = doc.getPage(n - 1);
    page.setRotation(PDFLib.degrees(((page.getRotation().angle || 0) + Number(rot[2])) % 360));
    downloadPdf(await doc.save(), attachedPdf.name);
    add("assistant", "Rotated page " + n + " by " + rot[2] + " degrees. Downloaded a new copy; the original is unchanged.");
    return;
  }

  if (addText) {
    const n = Number(addText[2]);
    if (n < 1 || n > pageCount) throw new Error("Page number out of range.");
    const page = doc.getPage(n - 1);
    const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
    const size = page.getSize();
    page.drawText(addText[1], { x: 40, y: size.height - 55, size: 11, font, maxWidth: size.width - 80 });
    downloadPdf(await doc.save(), attachedPdf.name);
    add("assistant", "Added text near the top of page " + n + ". Downloaded a new copy; the original is unchanged.");
    return;
  }

  const result = await ensurePuter().ai.chat(
    "Answer using only the PDF text below. Cite page numbers for every key fact. If asked to replace existing text, explain that precise in-place replacement is not supported yet.\n\n" +
    "PDF: " + attachedPdf.name + " (" + attachedPdf.pages + " pages)\n" + pdfText.slice(0, 90000) +
    "\n\nRequest: " + instruction,
    { model: "google/gemini-3.6-flash", max_tokens: 3500 }
  );
  add("assistant", getTextFromResponse(result));
}

function downloadPdf(bytes, name) {
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name.replace(/\.pdf$/i, "") + "-edited.pdf";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function clearAttachment() {
  attachedText = "";
  attachedImage = null;
  attachedPdf = null;
  pdfText = "";
  $("attachment").classList.add("hidden");
  $("attachment").replaceChildren();
  promptBox.placeholder = "Message Justo...";
}

function showAttachment(name, preview) {
  const box = $("attachment");
  box.replaceChildren();
  const label = document.createElement("span");
  label.textContent = "Attached: " + name;
  box.append(label);
  if (preview) {
    const img = document.createElement("img");
    img.src = preview;
    img.className = "attachment-preview";
    box.append(img);
  }
  box.classList.remove("hidden");
}

async function speakText(text) {
  try {
    const p = ensurePuter();
    const audio = await p.ai.txt2speech(String(text).slice(0, 2800), { language: "en-GB" });
    await audio.play();
  } catch (error) {
    if ("speechSynthesis" in window) {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "en-GB";
      window.speechSynthesis.speak(utterance);
    } else {
      showError(error.message || "Text-to-speech is unavailable.");
    }
  }
}

$("send").addEventListener("click", send);
promptBox.addEventListener("keydown", event => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    send();
  }
});
promptBox.addEventListener("input", () => {
  promptBox.style.height = "auto";
  promptBox.style.height = Math.min(promptBox.scrollHeight, 180) + "px";
});

$("newChat").addEventListener("click", () => {
  messages = [];
  save();
  render();
  clearAttachment();
});
$("clearChat").addEventListener("click", () => {
  if (confirm("Clear this conversation and its saved browser history?")) {
    messages = [];
    save();
    render();
    clearAttachment();
  }
});
document.querySelectorAll("[data-prompt]").forEach(button => {
  button.addEventListener("click", () => {
    promptBox.value = button.dataset.prompt;
    promptBox.focus();
  });
});
$("imageMode").addEventListener("click", () => {
  imageMode = !imageMode;
  $("imageMode").classList.toggle("recording", imageMode);
  promptBox.placeholder = imageMode ? "Describe an image for Justo to create…" : attachedImage ? "Describe what you want changed…" : "Message Justo…";
  promptBox.focus();
});
$("activateAI")?.addEventListener("click", activateAI);
$("voiceReply")?.addEventListener("change", event => { voiceReply = event.target.checked; });

$("fileInput").addEventListener("change", async event => {
  const file = event.target.files?.[0];
  if (!file) return;

  try {
    if (file.type.startsWith("image/")) {
      if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) throw new Error("Use a PNG, JPG or WEBP image.");
      if (file.size > 15 * 1024 * 1024) throw new Error("Images must be smaller than 15 MB.");
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      attachedImage = { dataUrl, type: file.type, name: file.name };
      attachedPdf = null;
      pdfText = "";
      attachedText = "";
      showAttachment(file.name, dataUrl);
      promptBox.placeholder = "Describe what you want changed in this image…";
    } else if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) {
      if (file.size > 35 * 1024 * 1024) throw new Error("PDF must be smaller than 35 MB.");
      const parsed = await extractPdf(file);
      attachedPdf = { name: file.name, bytes: parsed.bytes, pages: parsed.pages };
      pdfText = parsed.text;
      attachedImage = null;
      attachedText = "PDF " + file.name + "\n" + parsed.pages + " pages\n" + pdfText.slice(0, 90000);
      showAttachment(file.name + " · " + parsed.pages + " pages · text extracted / OCR");
      promptBox.placeholder = "Ask about this PDF or request a supported edit…";
    } else {
      attachedPdf = null;
      pdfText = "";
      attachedImage = null;
      attachedText = (await file.text()).slice(0, 60000);
      showAttachment(file.name);
      promptBox.placeholder = "Ask Justo about the attached file…";
    }
  } catch (error) {
    showError(error.message);
  } finally {
    event.target.value = "";
  }
});

$("voice").addEventListener("click", async () => {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    showError("Voice recording is not supported in this browser.");
    return;
  }
  if (recorder?.state === "recording") {
    recorder.stop();
    $("voice").classList.remove("recording");
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    recorder = new MediaRecorder(stream);
    chunks = [];
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    recorder.onstop = async () => {
      stream.getTracks().forEach(track => track.stop());
      try {
        const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
        const transcript = await ensurePuter().ai.speech2txt(blob, { language: "en" });
        promptBox.value = transcript?.text || String(transcript || "");
        promptBox.focus();
        if (promptBox.value.trim()) await send();
      } catch (error) {
        showError(error.message || "Voice transcription failed.");
      }
    };
    recorder.start();
    $("voice").classList.add("recording");
  } catch {
    showError("Microphone permission was denied or unavailable.");
  }
});

render();
