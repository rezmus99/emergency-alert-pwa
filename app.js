import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore, doc, setDoc, getDoc, getDocs, collection, query, where, onSnapshot,
  serverTimestamp, addDoc, orderBy, limit, updateDoc
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { getMessaging, getToken, isSupported } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging.js";
import { firebaseConfig, vapidKey } from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app), db = getFirestore(app);
const $ = id => document.getElementById(id);
let currentUser = null, currentProfile = null, contactsUnsub = null, alertsUnsub = null;
let holdTimer = null, holdTriggered = false, audioContext = null, sirenTimer = null;

const toast = message => { const el=$("toast"); el.textContent=message; el.classList.add("show"); setTimeout(()=>el.classList.remove("show"),3200); };
const msg = (id, text) => { $(id).textContent=text; };
const safe = value => String(value ?? "").replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const WORKER_URL = "https://emergency-alert-api.rez99bit.workers.dev";

async function callFunction(name, data) {
  if (!currentUser) throw new Error("Please sign in first.");

  const token = await currentUser.getIdToken();

  const response = await fetch(`${WORKER_URL}/${name}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${token}`
    },
    body: JSON.stringify(data)
  });

  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(
      result.error || result.message || `Request failed (${response.status})`
    );
  }

  return result;
}

async function loadProfile() {
  const snap = await getDoc(doc(db,"users",currentUser.uid));
  currentProfile = snap.exists() ? snap.data() : {};
  $("displayName").textContent = currentProfile.displayName || currentUser.email.split("@")[0];
  $("previewSoundBtn").disabled = false;
  $("removeSoundBtn").disabled = true;
}

async function createProfile(user, username, displayName) {
  const normalized = username.toLowerCase().replace(/[^a-z0-9_]/g,"");
  if (normalized.length < 3) throw new Error("Username must be at least 3 letters or numbers.");
  await callFunction("createProfile", {username:normalized, displayName:displayName || username});
}

$("registerBtn").onclick = async () => {
  try {
    const email=$("email").value.trim(), password=$("password").value;
    if (!email || password.length<6) throw new Error("Enter an email and password of at least 6 characters.");
    const credential=await createUserWithEmailAndPassword(auth,email,password);
    const username=prompt("Choose a username (letters, numbers and underscore):");
    if (!username) { await signOut(auth); throw new Error("Registration cancelled. Please register again with a username."); }
    await createProfile(credential.user,username,username);
    toast("Account created. Welcome!");
  } catch(e) { msg("authMessage",e.message); }
};
$("signInBtn").onclick = async () => {
  try { await signInWithEmailAndPassword(auth,$("email").value.trim(),$("password").value); }
  catch(e){msg("authMessage",e.message);}
};
$("signOutBtn").onclick = () => signOut(auth);

onAuthStateChanged(auth, async user => {
  currentUser=user;
  $("authPanel").hidden=!!user; $("appPanel").hidden=!user;
  $("connectionState").textContent=user?"Signed in":"Not signed in";
  if (!user) { if(contactsUnsub)contactsUnsub(); if(alertsUnsub)alertsUnsub(); return; }
  try {
    await loadProfile();
    subscribeContacts();
    subscribeAlerts();
    // Handle an action selected from a background notification.
    const params = new URLSearchParams(window.location.search);
    const alertId = params.get("alertId");
    const response = params.get("response");
    if (alertId && ["coming","call"].includes(response)) {
      await callFunction("respondToAlert", {alertId, response});
      toast(response === "coming" ? "Your contact has been told you're coming." : "Your contact has been asked to call.");
      params.delete("alertId"); params.delete("response");
      const cleanUrl = window.location.pathname + (params.toString() ? "?" + params.toString() : "") + window.location.hash;
      history.replaceState({}, "", cleanUrl);
    }
  } catch(e){toast(e.message);}
});

async function subscribeContacts() {
  if(contactsUnsub)contactsUnsub();
  contactsUnsub=onSnapshot(collection(db,"users",currentUser.uid,"contacts"), async snap=>{
    const incoming=[], approved=[];
    for(const item of snap.docs) {
      const data=item.data();
      const userSnap = await getDoc(doc(db,"publicProfiles",item.id));
      const profile = userSnap.exists() ? userSnap.data() : {};
      const row={uid:item.id,...data,...profile};
      if(data.status==="pending" && data.direction==="incoming") incoming.push(row);
      if(data.status==="accepted") approved.push(row);
    }
    $("incomingRequests").innerHTML=incoming.length?incoming.map(c=>`<div class="list-item"><div><strong>${safe(c.displayName||c.username||"User")}</strong><small>@${safe(c.username||"")}</small></div><div class="mini-actions"><button class="button primary" data-accept="${safe(c.uid)}">Accept</button></div></div>`).join(""):'<p class="muted">No incoming requests.</p>';
    $("approvedContacts").innerHTML=approved.length?approved.map(c=>`<div class="list-item"><div><strong>${safe(c.displayName||c.username||"User")}</strong><small>@${safe(c.username||"")}</small></div><span class="status-pill">Approved</span></div>`).join(""):'<p class="muted">No approved contacts yet.</p>';
    document.querySelectorAll("[data-accept]").forEach(b=>b.onclick=async()=>{try{await callFunction("acceptContact",{contactUid:b.dataset.accept});toast("Contact approved.");}catch(e){toast(e.message);}});
  });
}

$("requestContactBtn").onclick=async()=>{
  try{const username=$("contactUsername").value.trim().toLowerCase();if(!username)throw new Error("Enter a username.");await callFunction("requestContact",{username});$("contactUsername").value="";msg("contactMessage","Request sent. The other user must accept.");}
  catch(e){msg("contactMessage",e.message);}
};

async function enablePush() {
  if(!("Notification" in window)||!("serviceWorker" in navigator))throw new Error("Push notifications are not supported in this browser.");
  const permission=await Notification.requestPermission();
  if(permission!=="granted")throw new Error("Notification permission was not granted.");
  const registration=await navigator.serviceWorker.ready;
  if(!(await isSupported()))throw new Error("Firebase Messaging is not supported in this browser.");
  const messaging=getMessaging(app);
  const token=await getToken(messaging,{vapidKey,serviceWorkerRegistration:registration});
  if(!token)throw new Error("Could not obtain a push token.");
  await callFunction("registerDevice",{token,platform:navigator.userAgent});
  msg("pushMessage","Notifications enabled on this device.");
}
$("enablePushBtn").onclick=async()=>{try{await enablePush();}catch(e){msg("pushMessage",e.message);}};

function stopSiren() {
  if (sirenTimer) clearInterval(sirenTimer);
  sirenTimer = null;
  if (audioContext) {
    audioContext.close().catch(()=>{});
    audioContext = null;
  }
}
async function playSiren() {
  stopSiren();
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) throw new Error("Audio playback is not supported by this browser.");
  audioContext = new AudioContextClass();
  await audioContext.resume();
  const oscillator = audioContext.createOscillator();
  const gain = audioContext.createGain();
  oscillator.type = "sawtooth";
  oscillator.frequency.value = 740;
  gain.gain.value = 0.055;
  oscillator.connect(gain);
  gain.connect(audioContext.destination);
  oscillator.start();
  let high = true;
  sirenTimer = setInterval(() => {
    if (!audioContext) return;
    oscillator.frequency.setTargetAtTime(high ? 1040 : 620, audioContext.currentTime, 0.08);
    high = !high;
  }, 520);
  setTimeout(() => {
    if (audioContext) {
      oscillator.stop();
      stopSiren();
    }
  }, 12000);
}
$("previewSoundBtn").onclick=async()=>{try{await playSiren();}catch(e){toast(e.message);}};
$("removeSoundBtn").disabled=true;
async function getLocation() {
  if(!navigator.geolocation)return null;
  return new Promise(resolve=>navigator.geolocation.getCurrentPosition(
    p=>resolve({latitude:p.coords.latitude,longitude:p.coords.longitude,accuracy:Math.round(p.coords.accuracy)}),
    ()=>resolve(null),{enableHighAccuracy:true,timeout:10000,maximumAge:30000}
  ));
}
async function sendSOS() {
  try {
    $("sosBtn").disabled=true;
    const location=await getLocation();
    const result=await callFunction("sendEmergencyAlert",{location,message:"I NEED HELP. Please contact me immediately."});
    toast(`Emergency alert sent to ${result.sentCount||0} contact(s).`);
    try { await playSiren(); } catch (soundError) { console.warn("Siren playback unavailable:", soundError); }
  } catch(e){toast(`Alert could not be sent: ${e.message}`);}
  finally{$("sosBtn").disabled=false;}
}
const sos=$("sosBtn");
sos.addEventListener("pointerdown",e=>{e.preventDefault();holdTriggered=false;sos.setPointerCapture?.(e.pointerId);holdTimer=setTimeout(()=>{holdTriggered=true;sendSOS();},1200);});
["pointerup","pointercancel","pointerleave"].forEach(ev=>sos.addEventListener(ev,()=>{clearTimeout(holdTimer);}));
sos.addEventListener("click",()=>{if(!holdTriggered)toast("Press and hold SOS for 1.2 seconds to send an alert.");});

async function respond(alertId, response) {
  try{await callFunction("respondToAlert",{alertId,response});toast(response==="coming"?"Your contact has been told you're coming.":"Your contact has been asked to call you.");}
  catch(e){toast(e.message);}
}
function subscribeAlerts(){
  if(alertsUnsub)alertsUnsub();
  const q=query(collection(db,"alerts"),where("recipientUids","array-contains",currentUser.uid),orderBy("createdAt","desc"),limit(20));
  alertsUnsub=onSnapshot(q,snap=>{
    const items=snap.docs.map(d=>({id:d.id,...d.data()}));
    $("alertsList").innerHTML=items.length?items.map(a=>{
      const date=a.createdAt?.toDate?a.createdAt.toDate().toLocaleString():"Just now";
      const map=a.location?`<a target="_blank" rel="noopener" href="https://maps.google.com/?q=${a.location.latitude},${a.location.longitude}">View location</a>`:"Location unavailable";
      return `<div class="list-item alert-item"><div><strong>Emergency alert</strong><small>${safe(date)} · ${safe(a.message||"I need help")}</small><div class="small-message">${map}</div><div class="alert-actions"><button class="button primary" data-coming="${safe(a.id)}">I'm coming</button><button class="button secondary" data-call="${safe(a.id)}">Call me</button></div></div><span class="status-pill">SOS</span></div>`;
    }).join(""):'<p class="muted">No alerts yet.</p>';
    document.querySelectorAll("[data-coming]").forEach(b=>b.onclick=()=>respond(b.dataset.coming,"coming"));
    document.querySelectorAll("[data-call]").forEach(b=>b.onclick=()=>respond(b.dataset.call,"call"));
  },err=>toast(err.message));
}

if("serviceWorker" in navigator) {
  window.addEventListener("load",()=>navigator.serviceWorker.register("./firebase-messaging-sw.js").catch(e=>console.warn("SW registration failed",e)));
}
