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



// --- Free local text-on-image editor (no API, no credits) ---
(function initLocalTextEditor() {
  const picker = document.createElement("input");
  picker.type = "file";
  picker.accept = "image/png,image/jpeg,image/webp";
  picker.hidden = true;
  picker.id = "textEditFile";
  document.body.append(picker);

  const openButton = document.createElement("button");
  openButton.type = "button";
  openButton.className = "tool-button";
  openButton.id = "textEditOpen";
  openButton.textContent = "✎ Edit text in image";
  const tools = document.querySelector(".left-tools");
  if (tools) tools.insertBefore(openButton, $("voice"));

  let sourceImage = null;
  let selected = null;
  let dragging = false;
  let start = null;
  let undoData = null;
  let modal, canvas, ctx, textInput, fontSelect, sizeInput, colorInput, fillInput, boldInput, status;

  function buildEditor() {
    if (modal) return;
    modal = document.createElement("div");
    modal.className = "text-editor-modal hidden";
    modal.innerHTML = `
      <section class="text-editor-panel" role="dialog" aria-modal="true" aria-label="Edit text in image">
        <header class="text-editor-head"><strong>Edit text in image</strong><button type="button" class="text-editor-close" aria-label="Close">×</button></header>
        <p class="text-editor-help">Drag over the existing text to select only that area. The rest of the image stays untouched. For best results, select a plain background area tightly around the text.</p>
        <div class="text-editor-canvas-wrap"><canvas></canvas></div>
        <div class="text-editor-controls">
          <label class="text-editor-field text-editor-wide">Replacement text<input class="te-text" type="text" placeholder="Type the new text"></label>
          <label class="text-editor-field">Font<select class="te-font"><option>Arial</option><option>Arial Narrow</option><option>Helvetica</option><option>Times New Roman</option><option>Georgia</option><option>Verdana</option><option>Tahoma</option><option>Courier New</option></select></label>
          <label class="text-editor-field">Size (px)<input class="te-size" type="number" min="6" max="500" value="24"></label>
          <label class="text-editor-field">Text colour<input class="te-color" type="color" value="#111111"></label>
          <label class="text-editor-field">Cover colour<input class="te-fill" type="color" value="#ffffff"></label>
          <label class="text-editor-check"><input class="te-bold" type="checkbox"> Bold</label>
        </div>
        <p class="text-editor-status">Select the old text by dragging on the image.</p>
        <footer class="text-editor-actions"><button type="button" class="te-reset">Reset selection</button><button type="button" class="te-save">Apply & add to chat</button></footer>
      </section>`;
    document.body.append(modal);
    canvas = modal.querySelector("canvas");
    ctx = canvas.getContext("2d", { willReadFrequently: true });
    textInput = modal.querySelector(".te-text");
    fontSelect = modal.querySelector(".te-font");
    sizeInput = modal.querySelector(".te-size");
    colorInput = modal.querySelector(".te-color");
    fillInput = modal.querySelector(".te-fill");
    boldInput = modal.querySelector(".te-bold");
    status = modal.querySelector(".text-editor-status");
    modal.querySelector(".text-editor-close").onclick = close;
    modal.addEventListener("click", e => { if (e.target === modal) close(); });
    modal.querySelector(".te-reset").onclick = () => { selected = null; if (sourceImage) drawBase(); status.textContent = "Selection cleared. Drag around the text again."; };
    modal.querySelector(".te-save").onclick = applyText;
    canvas.addEventListener("pointerdown", e => {
      const p = point(e); start = p; dragging = true; selected = { x:p.x, y:p.y, w:0, h:0 }; canvas.setPointerCapture(e.pointerId); drawBase();
    });
    canvas.addEventListener("pointermove", e => {
      if (!dragging) return;
      const p = point(e); selected = { x:Math.min(start.x,p.x), y:Math.min(start.y,p.y), w:Math.abs(p.x-start.x), h:Math.abs(p.y-start.y) }; drawBase();
    });
    canvas.addEventListener("pointerup", () => {
      if (!dragging) return; dragging = false;
      if (selected && selected.w > 3 && selected.h > 3) {
        const px = ctx.getImageData(Math.max(0,Math.round(selected.x+2)),Math.max(0,Math.round(selected.y+2)),1,1).data;
        fillInput.value = rgbHex(px[0],px[1],px[2]);
        sizeInput.value = Math.max(8,Math.round(selected.h*.62));
        status.textContent = "Area selected. Adjust text, font, size and colours, then apply.";
      } else { selected = null; status.textContent = "Selection too small. Drag around the text again."; }
      drawBase();
    });
  }
  function rgbHex(r,g,b){ return "#" + [r,g,b].map(v=>v.toString(16).padStart(2,"0")).join(""); }
  function point(e) {
    const r=canvas.getBoundingClientRect();
    return { x:(e.clientX-r.left)*(canvas.width/r.width), y:(e.clientY-r.top)*(canvas.height/r.height) };
  }
  function drawBase() {
    if (!sourceImage) return;
    ctx.clearRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(sourceImage,0,0,canvas.width,canvas.height);
    if (selected && selected.w>0 && selected.h>0) {
      ctx.save(); ctx.strokeStyle="#49e2a0"; ctx.lineWidth=Math.max(2,canvas.width/700); ctx.setLineDash([8,5]);
      ctx.strokeRect(selected.x,selected.y,selected.w,selected.h); ctx.restore();
    }
  }
  function close(){ modal?.classList.add("hidden"); }
  function open(file) {
    const url=URL.createObjectURL(file);
    const img=new Image();
    img.onload=()=>{
      sourceImage=img; selected=null; undoData=null;
      canvas.width=img.naturalWidth; canvas.height=img.naturalHeight;
      drawBase(); modal.classList.remove("hidden");
      textInput.value=""; status.textContent="Drag over the existing text to select the area to replace.";
      URL.revokeObjectURL(url);
    };
    img.onerror=()=>{ URL.revokeObjectURL(url); alert("This image could not be opened."); };
    img.src=url;
  }
  function applyText() {
    if (!selected || selected.w<4 || selected.h<4) { status.textContent="First select the existing text on the image."; return; }
    const value=textInput.value.trim();
    if (!value) { status.textContent="Enter the replacement text first."; return; }
    undoData=ctx.getImageData(0,0,canvas.width,canvas.height);
    const s=selected;
    ctx.save();
    ctx.fillStyle=fillInput.value;
    ctx.fillRect(s.x,s.y,s.w,s.h);
    const size=Math.max(6,Math.min(500,Number(sizeInput.value)||24));
    ctx.font=(boldInput.checked?"700 ":"400 ")+size+"px "+JSON.stringify(fontSelect.value);
    ctx.fillStyle=colorInput.value;
    ctx.textBaseline="middle";
    ctx.textAlign="left";
    const pad=Math.max(2,size*.08), maxW=Math.max(1,s.w-pad*2);
    const words=value.split(/\\s+/); const lines=[]; let line="";
    for(const word of words){ const test=line?line+" "+word:word; if(ctx.measureText(test).width>maxW && line){lines.push(line);line=word;}else line=test; }
    if(line) lines.push(line);
    const lineH=size*1.15, totalH=lines.length*lineH;
    let y=s.y+s.h/2-totalH/2+lineH/2;
    for(const ln of lines){ctx.fillText(ln,s.x+pad,y,maxW);y+=lineH;}
    ctx.restore();
    const data=canvas.toDataURL("image/png");
    add("assistant","Edited image. Only the selected rectangle was covered and redrawn; the original image is not overwritten.",data);
    status.textContent="Edited copy added to the conversation. You can save it to Photos.";
    selected=null;
  }
  openButton.addEventListener("click",()=>picker.click());
  picker.addEventListener("change",()=>{const file=picker.files?.[0];if(file)open(file);picker.value="";});
  buildEditor();
})();


// --- Core app event wiring ---
let justoSending = false;
async function sendCurrentMessage() {
  if (justoSending) return;
  const text = String(promptBox.value || "").trim();
  if (!text && !attachedText && !attachedImage && !attachedPdf) return;
  if (imageMode && attachedImage) {
    await editImage(text || "Please improve this image.");
    return;
  }
  if (!text && attachedImage) {
    add("user", "Please describe this image.", attachedImage.dataUrl || attachedImage);
    promptBox.value = "";
    add("assistant", "Image understanding is not available in the current free text-only model route. Please add a text question and describe the image.");
    return;
  }
  if (!text && (attachedText || attachedPdf)) {
    add("user", "Please read and help me with the attached file.");
  } else {
    add("user", text);
  }
  promptBox.value = "";
  justoSending = true;
  sendButton.disabled = true;
  typing(true);
  try {
    const answer = await callChat(text || "Please read the attached file and summarise its contents.");
    typing(false);
    add("assistant", answer);
    if (voiceReply) speakText(answer);
  } catch (error) {
    typing(false);
    showError(error?.message || "Something went wrong. Please try again.");
  } finally {
    justoSending = false;
    sendButton.disabled = false;
  }
}
sendButton?.addEventListener("click", sendCurrentMessage);
promptBox?.addEventListener("keydown", event => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    sendCurrentMessage();
  }
});
$("activateAI")?.addEventListener("click", activateAI);
$("newChat")?.addEventListener("click", () => {
  messages = [];
  attachedText = ""; attachedImage = null; attachedPdf = null; pdfText = "";
  save(); render();
  $("attachment")?.classList.add("hidden");
});
$("clearChat")?.addEventListener("click", () => {
  if (!confirm("Clear this conversation?")) return;
  messages = []; save(); render();
});
document.querySelectorAll("[data-prompt]").forEach(button => {
  button.addEventListener("click", () => {
    promptBox.value = button.getAttribute("data-prompt") || "";
    promptBox.focus();
  });
});
$("imageMode")?.addEventListener("click", () => {
  imageMode = !imageMode;
  $("imageMode").classList.toggle("recording", imageMode);
  promptBox.placeholder = imageMode ? "Describe the image edit (AI image editing is currently unavailable)..." : "Message Justo...";
});
function speakText(text) {
  if (!("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(String(text || ""));
  utterance.rate = 1;
  window.speechSynthesis.speak(utterance);
}
