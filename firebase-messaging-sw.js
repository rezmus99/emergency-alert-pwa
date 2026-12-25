// Firebase Messaging background service worker.
// Keep this config in sync with public/firebase-config.js.
// Background push uses the platform notification sound; arbitrary custom audio
// cannot be reliably played from a service worker notification.
importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js");

firebase.initializeApp({
  apiKey: "REPLACE_WITH_API_KEY",
  authDomain: "REPLACE_WITH_PROJECT.firebaseapp.com",
  projectId: "REPLACE_WITH_PROJECT_ID",
  messagingSenderId: "REPLACE_WITH_SENDER_ID",
  appId: "REPLACE_WITH_APP_ID"
});
const messaging=firebase.messaging();

messaging.onBackgroundMessage(payload=>{
  const data=payload.data||{};
  const title=data.title||"EMERGENCY ALERT";
  const options={
    body:data.body||"A trusted contact needs help. Open Emergency Alert to respond.",
    icon:"./icons/icon-192.png",
    badge:"./icons/icon-192.png",
    tag:data.alertId||"emergency-alert",
    renotify:true,
    requireInteraction:true,
    vibrate:[500,250,500,250,900],
    data:{url:data.url||"./",alertId:data.alertId||""},
    actions:[{action:"coming",title:"I'm coming"},{action:"call",title:"Call me"}]
  };
  return self.registration.showNotification(title,options);
});

self.addEventListener("notificationclick",event=>{
  event.notification.close();
  const data=event.notification.data||{};
  const action=event.action;
  const target=new URL(data.url||"./",self.location.href);
  if(data.alertId && (action==="coming"||action==="call")) {
    target.searchParams.set("alertId",data.alertId);
    target.searchParams.set("response",action);
  }
  event.waitUntil(clients.matchAll({type:"window",includeUncontrolled:true}).then(list=>{
    for(const client of list){if("focus" in client){client.navigate(target.href);return client.focus();}}
    return clients.openWindow(target.href);
  }));
});
