const $ = (id) => document.getElementById(id);
const promptBox = $("prompt");
const welcome = $("welcome");
const chat = $("chat");
const sendButton = $("send");

let messages = [];
let attachedText = "";
let attachedImage = null;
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
      body.append(img);

      const link = document.createElement("a");
      link.href = message.image;
      link.download = "justo-image.png";
      link.className = "image-download";
      link.textContent = "Save image";
      body.append(link);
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
  const content = response?.message?.content ?? response?.message ?? response;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map(part => part?.text || "").filter(Boolean).join("\n");
  }
  return String(content || "No answer returned.");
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

  if (imageMode) {
    if (!text) {
      showError("Describe the image you want Justo to create.");
      return;
    }
    return generateImage(text);
  }

  if (!text && !attachedText) return;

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
      { model: "gemini-3.1-flash-image-preview", image_config: { image_size: "1K" } }
    );
    const image = result?.message?.images?.[0]?.image_url?.url;
    if (!image) throw new Error(getTextFromResponse(result) || "The image model returned no edited image.");
    $("typing")?.remove();
    add("assistant", getTextFromResponse(result) || "Here is your edited image.", image);
    clearAttachment();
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
    add("assistant", getTextFromResponse(result) || "Here is the image I generated.", image);
  } catch (error) {
    $("typing")?.remove();
    showError(error.message || "Image generation failed.");
  } finally {
    sendButton.disabled = false;
  }
}

function clearAttachment() {
  attachedText = "";
  attachedImage = null;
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
      attachedText = "";
      showAttachment(file.name, dataUrl);
      promptBox.placeholder = "Describe what you want changed in this image…";
    } else {
      if (file.name.toLowerCase().endsWith(".pdf")) throw new Error("PDF reading is not enabled yet. Upload a TXT, DOCX-exported text, CSV, JSON or code file.");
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
