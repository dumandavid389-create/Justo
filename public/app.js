const $ = (id) => document.getElementById(id);
const promptBox = $("prompt");
const welcome = $("welcome");
const chat = $("chat");
const sendButton = $("send");
let messages = [];
let attachedText = "";
let attachedImage = null;
let imageMode = false;
let recorder;
let chunks = [];

try { messages = JSON.parse(localStorage.getItem("justo-history") || "[]"); } catch {}
if (!Array.isArray(messages)) messages = [];

function save() {
  try { localStorage.setItem("justo-history", JSON.stringify(messages.slice(-60).map(({role,content})=>({role,content})))); } catch {}
}
function render() {
  welcome.classList.toggle("hidden", messages.length > 0);
  chat.classList.toggle("hidden", messages.length === 0);
  chat.replaceChildren();
  for (const m of messages) {
    const row = document.createElement("div"); row.className = "message " + m.role;
    const avatar = document.createElement("div"); avatar.className = "avatar"; avatar.textContent = m.role === "user" ? "Y" : "J";
    const body = document.createElement("div"); body.className = "message-body"; body.textContent = m.content || "";
    if (m.image) { const img = document.createElement("img"); img.src = m.image; img.className = "message-image"; img.alt = "Generated image"; body.append(img); const a = document.createElement("a"); a.href=m.image; a.download="justo-image.png"; a.className="image-download"; a.textContent="Save image"; body.append(a); }
    row.append(avatar,body); chat.append(row);
  }
  chat.scrollTop = chat.scrollHeight;
}
function add(role,content,image) { messages.push({role,content,image}); save(); render(); }
function error(text) { add("assistant","Error: "+text); }
function typing(on) { $("typing")?.remove(); if(on){const d=document.createElement("div");d.id="typing";d.className="message assistant";d.textContent="Justo is working…";chat.append(d);} }
async function request(url,body) {
  const r=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  let data={}; try{data=await r.json();}catch{}
  if(!r.ok) throw new Error(data.error || "Request failed ("+r.status+")");
  return data;
}
function clearAttachment() { attachedText=""; attachedImage=null; $("attachment").classList.add("hidden"); $("attachment").replaceChildren(); }
function showAttachment(name,preview) { const box=$("attachment");box.replaceChildren();const label=document.createElement("span");label.textContent="Attached: "+name;box.append(label);if(preview){const img=document.createElement("img");img.src=preview;img.className="attachment-preview";box.append(img);}box.classList.remove("hidden"); }
async function send() {
  const text=promptBox.value.trim();
  if(attachedImage){ if(!text){error("Describe what you want changed in the uploaded image.");return;} return editImage(text); }
  if(imageMode){if(!text){error("Describe the image you want to create.");return;}return generateImage(text);}
  if(!text && !attachedText)return;
  const userText=text || "Please analyse the attached file.";
  add("user",userText); promptBox.value=""; sendButton.disabled=true; typing(true);
  try {
    const data=await request("/api/chat",{messages:messages.slice(-24).map(({role,content})=>({role,content})),webSearch:$("webSearch").checked,fileText:attachedText});
    $("typing")?.remove();add("assistant",data.answer || "No answer returned.");clearAttachment();
  } catch(e){$("typing")?.remove();error(e.message);}
  finally{sendButton.disabled=false;}
}
async function editImage(instruction) {
  const original=attachedImage; add("user","Please edit this image: "+instruction);promptBox.value="";sendButton.disabled=true;typing(true);
  try { const data=await request("/api/image/edit",{imageData:original.dataUrl,mimeType:original.type,prompt:instruction});$("typing")?.remove();add("assistant","Here is your edited image.",data.image);clearAttachment(); }
  catch(e){$("typing")?.remove();error(e.message);} finally{sendButton.disabled=false;}
}
async function generateImage(prompt) {
  add("user","Generate an image: "+prompt);promptBox.value="";imageMode=false;$("imageMode").classList.remove("recording");sendButton.disabled=true;typing(true);
  try {const data=await request("/api/image",{prompt});$("typing")?.remove();add("assistant","Here is the image I generated.",data.image);}
  catch(e){$("typing")?.remove();error(e.message);} finally{sendButton.disabled=false;}
}
$("send").addEventListener("click",send);
promptBox.addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();send();}});
promptBox.addEventListener("input",()=>{promptBox.style.height="auto";promptBox.style.height=Math.min(promptBox.scrollHeight,180)+"px";});
$("newChat").addEventListener("click",()=>{messages=[];save();render();clearAttachment();});
$("clearChat").addEventListener("click",()=>{if(confirm("Clear this conversation and its saved browser history?")){messages=[];save();render();clearAttachment();}});
document.querySelectorAll("[data-prompt]").forEach(b=>b.addEventListener("click",()=>{promptBox.value=b.dataset.prompt;promptBox.focus();}));
$("imageMode").addEventListener("click",()=>{imageMode=!imageMode;$("imageMode").classList.toggle("recording",imageMode);promptBox.placeholder=imageMode?"Describe an image for Justo to create…":attachedImage?"Describe what you want changed…":"Message Justo…";promptBox.focus();});
$("fileInput").addEventListener("change",async e=>{
 const f=e.target.files?.[0];if(!f)return;
 try {
  if(f.type.startsWith("image/")){
   if(!["image/png","image/jpeg","image/webp"].includes(f.type))throw new Error("Use a PNG, JPG or WEBP image.");
   if(f.size>25*1024*1024)throw new Error("Images must be smaller than 25 MB.");
   const dataUrl=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(f);});
   attachedImage={dataUrl,type:f.type,name:f.name};attachedText="";showAttachment(f.name,dataUrl);promptBox.placeholder="Describe what you want changed in this image…";
  } else {
   if(f.name.toLowerCase().endsWith(".pdf"))throw new Error("PDF reading is not enabled in this starter yet.");
   attachedImage=null;attachedText=(await f.text()).slice(0,60000);showAttachment(f.name);promptBox.placeholder="Ask Justo about the attached file…";
  }
 } catch(err){error(err.message);} finally{e.target.value="";}
});
$("voice").addEventListener("click",async()=>{
 if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){error("Voice recording is not supported in this browser.");return;}
 if(recorder?.state==="recording"){recorder.stop();$("voice").classList.remove("recording");return;}
 try {
  const stream=await navigator.mediaDevices.getUserMedia({audio:true});recorder=new MediaRecorder(stream);chunks=[];
  recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
  recorder.onstop=async()=>{
   stream.getTracks().forEach(t=>t.stop());
   try{const blob=new Blob(chunks,{type:recorder.mimeType||"audio/webm"});const audio=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(",")[1]);r.onerror=reject;r.readAsDataURL(blob);});const data=await request("/api/transcribe",{audio,mimeType:blob.type});promptBox.value=data.text||"";promptBox.focus();}
   catch(err){error(err.message);}
  };
  recorder.start();$("voice").classList.add("recording");
 }catch{error("Microphone permission was denied or unavailable.");}
});
render();
