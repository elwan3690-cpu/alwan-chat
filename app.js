import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import { getAuth, setPersistence, browserLocalPersistence, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut, updatePassword, reauthenticateWithCredential, EmailAuthProvider } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import { initializeFirestore, persistentLocalCache, getFirestore, doc, getDoc, setDoc, updateDoc, collection, query, where, orderBy, limitToLast, onSnapshot, serverTimestamp, arrayUnion, increment, writeBatch } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

const firebaseConfig = {
  apiKey: "AIzaSyCANQNnronq1_YBzr3Z5zHhfrVpIDVJeis",
  authDomain: "zad-chat-elwan.firebaseapp.com",
  projectId: "zad-chat-elwan",
  storageBucket: "zad-chat-elwan.firebasestorage.app",
  messagingSenderId: "446260860045",
  appId: "1:446260860045:web:cbb70daf753d5425683ec4"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
let db;
try { db = initializeFirestore(app, { localCache: persistentLocalCache() }); }
catch(e) { db = getFirestore(app); }

const $ = s => document.querySelector(s);
const root = document.getElementById('app');
const esc = s => (s||'').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const EMAIL_DOMAIN = '@alwan.chat';

let me = null;          // my user doc {id, name, username, admin, photo...}
let allUsers = {};      // uid -> user doc
let convs = [];         // my conversations
let unsubs = [];
let openChat = null;    // {cid, otherUid}

function toast(t){ const d=document.createElement('div'); d.className='toast'; d.textContent=t; document.body.appendChild(d); setTimeout(()=>d.remove(),2200); }
function fmtTime(ts){ if(!ts) return ''; const d=ts.toDate?ts.toDate():new Date(ts); let h=d.getHours(), m=('0'+d.getMinutes()).slice(-2); const am=h<12?'ص':'م'; h=h%12||12; return h+':'+m+' '+am; }
function fmtDay(ts){ const d=ts.toDate(); const now=new Date(); const sameDay=d.toDateString()===now.toDateString(); if(sameDay) return fmtTime(ts); const y=new Date(now); y.setDate(y.getDate()-1); if(d.toDateString()===y.toDateString()) return 'أمس'; return d.getDate()+'/'+(d.getMonth()+1); }
function fmtLastSeen(ts){ if(!ts) return ''; const ms = ts.toMillis ? ts.toMillis() : ts; if(Date.now()-ms < 75*1000) return 'متصل الآن'; return 'آخر ظهور '+fmtDay({toDate:()=>new Date(ms)})+(fmtDay({toDate:()=>new Date(ms)}).match(/^\d/) ? ' '+fmtTime({toDate:()=>new Date(ms)}):''); }
function isOnline(u){ return u && u.lastSeen && (Date.now()-u.lastSeen.toMillis() < 75*1000); }
function avatarHtml(u, cls){ const n=(u&&u.name)||'؟'; if(u&&u.photo) return '<div class="avatar '+(cls||'')+'"><img src="'+u.photo+'" alt=""></div>'; return '<div class="avatar '+(cls||'')+'">'+esc(n.trim().charAt(0))+'</div>'; }
function clearListeners(){ unsubs.forEach(u=>u()); unsubs=[]; }

/* ================= AUTH ================= */
function normPhone(v){
  let d=(v||'').replace(/[^0-9]/g,'');
  if(d.startsWith('0020')) d=d.slice(2);
  if(d.startsWith('20')&&d.length===12) return '+'+d;
  if(d.startsWith('0')&&d.length===11) return '+2'+d;
  if(d.length===10&&d.startsWith('1')) return '+20'+d;
  return null;
}
function loginEmail(id){
  const ph=normPhone(id);
  if(ph) return 'p'+ph.slice(1)+EMAIL_DOMAIN;
  return id.toLowerCase()+EMAIL_DOMAIN;
}
let signingUp=false;
function showAuth(mode){
  clearListeners();
  const isNew = mode==='new';
  root.innerHTML = `
  <div class="auth"><div class="auth-card">
    <div class="auth-logo"><img src="icon-192.png" alt="علوان"><h1>علوان</h1><p>رسايل خاصة بينك وبين ناسك</p></div>
    <div class="tabs">
      <button id="tabIn" class="${isNew?'':'on'}">دخول</button>
      <button id="tabNew" class="${isNew?'on':''}">حساب جديد</button>
    </div>
    <div class="err" id="err"></div>
    <div class="field ${isNew?'':'hidden'}" id="fName"><label>اسمك (اللي هيبان للناس)</label><input id="name" maxlength="30" placeholder="مثال: محمد علوان"></div>
    <div class="field"><label id="idLabel">${isNew?'رقم موبايلك':'رقم الموبايل أو اسم المستخدم'}</label><input id="username" dir="ltr" style="text-align:left" maxlength="20" placeholder="010XXXXXXXX" inputmode="tel" autocomplete="username"><div class="hint" id="idHint">${isNew?'رقمك المصري، زي واتساب بالظبط':''}</div></div>
    <div class="field"><label>الرقم السري</label><input id="pin" dir="ltr" style="text-align:left" inputmode="numeric" maxlength="6" type="password" placeholder="6 أرقام"><div class="hint">٦ أرقام تفتكرهم - زي رمز الـ ATM</div></div>
    <div class="field ${isNew?'':'hidden'}" id="fCode"><label>كود الدعوة</label><input id="code" dir="ltr" style="text-align:left" maxlength="20" placeholder="ALWAN-XXXXXX"><div class="hint">الكود اللي صاحبك بعتهولك</div></div>
    <button class="btn" id="go">${isNew?'إنشاء الحساب':'دخول'}</button>
  </div></div>`;
  $('#tabIn').onclick=()=>showAuth('in');
  $('#tabNew').onclick=()=>showAuth('new');
  const preCode=new URLSearchParams(location.search).get('invite');
  if(preCode && isNew){ const c=$('#code'); if(c && !c.value) c.value=preCode.toUpperCase(); }
  const err=m=>{const e=$('#err'); e.textContent=m; e.classList.add('show');};
  $('#go').onclick=async()=>{
    const btn=$('#go'); btn.disabled=true;
    try{
      signingUp=true;
      const rawId=($('#username').value||'').trim();
      const phone=normPhone(rawId);
      const pin=($('#pin').value||'').trim();
      if(isNew && !phone) throw {msg:'اكتب رقم موبايل مصري صح (11 رقم يبدأ بـ 01)'};
      if(!isNew && !phone && !/^[a-z0-9_.]{3,20}$/.test(rawId.toLowerCase())) throw {msg:'اكتب رقم موبايلك أو اسم المستخدم'};
      if(!/^\d{6}$/.test(pin)) throw {msg:'الرقم السري لازم يكون ٦ أرقام بالظبط'};
      const idKey=phone?phone.slice(1):rawId.toLowerCase();
      const email=loginEmail(rawId);
      if(isNew){
        const name=($('#name').value||'').trim();
        const code=($('#code').value||'').trim().toUpperCase();
        if(name.length<2) throw {msg:'اكتب اسمك الأول'};
        if(!code) throw {msg:'اكتب كود الدعوة'};
        let cred;
        try{ cred=await createUserWithEmailAndPassword(auth,email,pin); }
        catch(e){
          if(e.code==='auth/email-already-in-use'){ cred=await signInWithEmailAndPassword(auth,email,pin); }
          else throw e;
        }
        const uid=cred.user.uid;
        const uref=doc(db,'users',uid);
        const exists=await getDoc(uref);
        if(!exists.exists()){
          const iref=doc(db,'invites',code);
          const inv=await getDoc(iref);
          if(!inv.exists()||inv.data().used) throw {msg:'كود الدعوة ده مش صحيح أو اتستخدم قبل كده'};
          const b=writeBatch(db);
          b.set(uref,{name,username:idKey,phone:phone||'',admin:inv.data().admin===true,blocked:false,inviteCode:code,createdAt:serverTimestamp(),lastSeen:serverTimestamp(),photo:''});
          b.update(iref,{used:true,usedBy:uid,usedAt:serverTimestamp()});
          await b.commit();
        }
        const meSnap=await getDoc(doc(db,'users',cred.user.uid));
        if(meSnap.exists()){ signingUp=false; me={id:cred.user.uid,...meSnap.data()}; startPresence(); showHome(); }
      } else {
        let cred2;
        try{ cred2=await signInWithEmailAndPassword(auth,email,pin); }
        catch(e){ throw {msg:'اسم المستخدم أو الرقم السري غلط'}; }
        const meSnap=await getDoc(doc(db,'users',cred2.user.uid));
        signingUp=false;
        if(meSnap.exists()){ me={id:cred2.user.uid,...meSnap.data()}; startPresence(); showHome(); }
        else showAuth('new');
      }
    }catch(e){
      signingUp=false;
      btn.disabled=false;
      err(e.msg || (e.code==='auth/wrong-password'||e.code==='auth/invalid-credential'?'الرقم السري غلط':e.code==='auth/network-request-failed'?'مفيش نت، جرب تاني':'حصلت مشكلة، جرب تاني'));
    }
  };
}

/* ================= PRESENCE ================= */
let presenceTimer=null;
function startPresence(){
  if(presenceTimer) clearInterval(presenceTimer);
  const beat=()=>{ if(me && document.visibilityState==='visible') updateDoc(doc(db,'users',me.id),{lastSeen:serverTimestamp()}).catch(()=>{}); };
  beat(); presenceTimer=setInterval(beat,25000);
  document.addEventListener('visibilitychange',()=>{ if(document.visibilityState==='visible') beat(); });
}

/* ================= HOME ================= */
function showChangePin(){
  const ov=document.createElement('div'); ov.className='viewer'; ov.style.flexDirection='column'; ov.style.gap='12px'; ov.style.padding='20px';
  ov.innerHTML=`<div class="auth-card" style="max-width:340px;width:100%">
    <h2 style="margin:0 0 10px">تغيير الرقم السري</h2>
    <div class="err" id="cpErr"></div>
    <div class="field"><label>الرقم السري الحالي</label><input id="cpOld" dir="ltr" style="text-align:left" inputmode="numeric" maxlength="6" type="password" placeholder="6 أرقام"></div>
    <div class="field"><label>الرقم السري الجديد</label><input id="cpNew" dir="ltr" style="text-align:left" inputmode="numeric" maxlength="6" type="password" placeholder="6 أرقام"></div>
    <div class="field"><label>تأكيد الجديد</label><input id="cpNew2" dir="ltr" style="text-align:left" inputmode="numeric" maxlength="6" type="password" placeholder="6 أرقام"></div>
    <button class="btn" id="cpGo">حفظ</button>
    <button class="btn" id="cpCancel" style="background:#666;margin-top:8px">إلغاء</button>
  </div>`;
  document.body.appendChild(ov);
  const cerr=m=>{const e=ov.querySelector('#cpErr'); e.textContent=m; e.classList.add('show');};
  ov.querySelector('#cpCancel').onclick=()=>ov.remove();
  ov.querySelector('#cpGo').onclick=async()=>{
    const oldP=ov.querySelector('#cpOld').value.trim(), n1=ov.querySelector('#cpNew').value.trim(), n2=ov.querySelector('#cpNew2').value.trim();
    if(!/^\d{6}$/.test(n1)) return cerr('الرقم الجديد لازم يكون ٦ أرقام');
    if(n1!==n2) return cerr('التأكيد مش مطابق للجديد');
    try{
      const cred=EmailAuthProvider.credential(auth.currentUser.email, oldP);
      await reauthenticateWithCredential(auth.currentUser, cred);
      await updatePassword(auth.currentUser, n1);
      ov.remove(); toast('اتغير الرقم السري ✓');
    }catch(e){ cerr(e.code==='auth/wrong-password'||e.code==='auth/invalid-credential'?'الرقم الحالي غلط':e.code==='auth/too-many-requests'?'محاولات كتير، استنى شوية':'حصلت مشكلة، جرب تاني'); }
  };
}
let deferredInstall=null;
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferredInstall=e;const b=document.getElementById('instBtn');if(b)b.style.display='';});
window.addEventListener('appinstalled',()=>{deferredInstall=null;const b=document.getElementById('instBtn');if(b)b.remove();});
const isStandalone=()=>window.matchMedia('(display-mode: standalone)').matches||navigator.standalone;
function showHome(){
  clearListeners();
  root.innerHTML=`
  <div class="topbar">
    <div class="me" id="meBtn" style="cursor:pointer">${avatarHtml(me)}<div><div class="nm">${esc(me.name)}</div><div class="st" dir="ltr" style="text-align:right">@${esc(me.username)}${me.admin?' • أدمن':''}</div></div></div>
    ${me.admin?'<button class="iconbtn" id="invBtn" title="دعوة جديدة">＋</button>':''}
    <button class="iconbtn" id="pinBtn" title="تغيير الرقم السري">🔑</button>
    ${isStandalone()?'':'<button class="iconbtn" id="instBtn" title="تثبيت التطبيق" style="font-size:13px;width:auto;padding:0 10px">⤓ تثبيت</button>'}
    <button class="iconbtn" id="outBtn" title="خروج">⎋</button>
  </div>
  <div class="list" id="list"><div class="empty">جاري التحميل…</div></div>`;
  $('#outBtn').onclick=async()=>{ if(!confirm('متأكد إنك عايز تعمل خروج؟\nلو عملت خروج هتحتاج رقمك والرقم السري عشان ترجع.')) return; await signOut(auth); };
  $('#meBtn').onclick=()=>pickPhoto(async dataUrl=>{
    await updateDoc(doc(db,'users',me.id),{photo:dataUrl});
    toast('اتغيرت صورتك ✓');
  });
  $('#pinBtn').onclick=showChangePin;
  const instBtn=$('#instBtn'); if(instBtn) instBtn.onclick=async()=>{
    if(deferredInstall){ deferredInstall.prompt(); await deferredInstall.userChoice; deferredInstall=null; }
    else alert('عشان تثبّت علوان:\nاضغط على النقط التلاتة ⋮ فوق في كروم\nوبعدين "تثبيت التطبيق" أو "إضافة إلى الشاشة الرئيسية"');
  };
  const invBtn=$('#invBtn'); if(invBtn) invBtn.onclick=makeInvite;

  unsubs.push(onSnapshot(collection(db,'users'), s=>{
    allUsers={}; s.forEach(d=>{ allUsers[d.id]={id:d.id,...d.data()}; });
    renderList();
  },()=>{}));
  unsubs.push(onSnapshot(query(collection(db,'conversations'),where('participants','array-contains',me.id)), s=>{
    convs=[]; s.forEach(d=>convs.push({id:d.id,...d.data()}));
    convs.sort((a,b)=>((b.lastAt&&b.lastAt.toMillis())||0)-((a.lastAt&&a.lastAt.toMillis())||0));
    // mark last messages delivered
    convs.forEach(c=>{
      const lm=c.lastMessage;
      if(c.type==='direct' && lm && lm.from!==me.id && !(lm.delivered||[]).includes(me.id)){
        updateDoc(doc(db,'conversations',c.id,'messages',lm.id),{deliveredTo:arrayUnion(me.id)}).catch(()=>{});
      }
    });
    renderList();
  },()=>{}));
}

function renderList(){
  const list=$('#list'); if(!list) return;
  let html='';
  const inConv=new Set();
  const direct=convs.filter(c=>c.type==='direct');
  if(direct.length){
    html+='<div class="sect">المحادثات</div>';
    direct.forEach(c=>{
      const otherUid=c.participants.find(p=>p!==me.id);
      const u=allUsers[otherUid]; if(!u) return;
      inConv.add(otherUid);
      const unread=(c.unread&&c.unread[me.id])||0;
      const lm=c.lastMessage||{};
      const pv = lm.type==='image' ? '📷 صورة' : (lm.from===me.id?'انت: ':'')+(lm.text||'');
      html+=`<div class="row" data-chat="${otherUid}">${avatarHtml(u)}
        <div class="txt"><div class="nm">${esc(u.name)} ${isOnline(u)?'<span class="dot on"></span>':''}</div><div class="pv">${esc(pv)}</div></div>
        <div style="text-align:left"><div class="tm">${c.lastAt?fmtDay(c.lastAt):''}</div>${unread?'<div class="badge" style="margin-top:4px">'+unread+'</div>':''}</div></div>`;
    });
  }
  const others=Object.values(allUsers).filter(u=>u.id!==me.id && !u.blocked);
  const rest=others.filter(u=>!inConv.has(u.id));
  if(rest.length){
    html+='<div class="sect">كل الناس</div>';
    rest.sort((a,b)=>(a.name||'').localeCompare(b.name||'','ar')).forEach(u=>{
      html+=`<div class="row" data-chat="${u.id}">${avatarHtml(u)}
        <div class="txt"><div class="nm">${esc(u.name)}</div><div class="pv" dir="ltr" style="text-align:right">@${esc(u.username)}</div></div>
        ${isOnline(u)?'<span class="dot on"></span>':''}</div>`;
    });
  }
  if(!html) html='<div class="empty"><img src="icon-192.png"><br>لسه مفيش حد هنا غيرك.<br>ابعت كود دعوة لصحابك عشان يدخلوا يكلموك.</div>';
  list.innerHTML=html;
  list.querySelectorAll('[data-chat]').forEach(r=>r.onclick=()=>showChat(r.dataset.chat));
}

/* ================= INVITES (admin) ================= */
async function makeInvite(){
  const chars='ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let code='ALWAN-'; for(let i=0;i<6;i++) code+=chars[Math.floor(Math.random()*chars.length)];
  await setDoc(doc(db,'invites',code),{used:false,admin:false,createdBy:me.id,createdAt:serverTimestamp()});
  const msg='سلام! نزل تطبيق علوان وادخل بكود الدعوة ده: '+code;
  const bg=document.createElement('div'); bg.className='modal-bg';
  bg.innerHTML=`<div class="modal"><h2>كود دعوة جديد</h2><p>ابعت الكود ده للي عايز تضيفه. كل كود بيشتغل مرة واحدة بس.</p>
    <div class="codebox">${code}</div>
    <div class="row-btns">
      <button class="btn" id="cp">نسخ الكود</button>
      <button class="btn gold" id="wa">واتساب</button>
    </div>
    <div class="row-btns"><button class="btn" id="cl" style="background:var(--cream);color:var(--bg)">قفل</button></div></div>`;
  document.body.appendChild(bg);
  bg.querySelector('#cp').onclick=()=>{ navigator.clipboard.writeText(code).then(()=>toast('اتنسخ ✓')); };
  bg.querySelector('#wa').onclick=()=>{ window.open('https://wa.me/?text='+encodeURIComponent(msg),'_blank'); };
  bg.querySelector('#cl').onclick=()=>bg.remove();
  bg.onclick=e=>{ if(e.target===bg) bg.remove(); };
}

/* ================= PHOTO PICKER ================= */
function pickPhoto(cb, maxDim){
  const inp=document.createElement('input'); inp.type='file'; inp.accept='image/*'; inp.className='hidden-file'; inp.style.display='none'; document.body.appendChild(inp); inp.addEventListener('change',()=>setTimeout(()=>inp.remove(),4000));
  inp.onchange=()=>{
    const f=inp.files[0]; if(!f) return;
    const img=new Image();
    img.onload=()=>{
      let w=img.width,h=img.height; const max=maxDim||1280;
      if(w>max||h>max){ const r=Math.min(max/w,max/h); w=Math.round(w*r); h=Math.round(h*r); }
      const cv=document.createElement('canvas'); cv.width=w; cv.height=h;
      cv.getContext('2d').drawImage(img,0,0,w,h);
      let q=0.7, out=cv.toDataURL('image/jpeg',q);
      while(out.length>900000 && q>0.3){ q-=0.15; out=cv.toDataURL('image/jpeg',q); }
      if(out.length>1100000){ toast('الصورة كبيرة أوي، جرب صورة تانية'); return; }
      cb(out);
    };
    img.src=URL.createObjectURL(f);
  };
  inp.click();
}

/* ================= CHAT ================= */
async function showChat(otherUid){
  clearListeners();
  const other=allUsers[otherUid]||{id:otherUid,name:'...'};
  const cid='d_'+[me.id,otherUid].sort().join('_');
  openChat={cid,otherUid};
  // ensure the conversation exists before attaching listeners (rules need it)
  await setDoc(doc(db,'conversations',cid),{type:'direct',participants:[me.id,otherUid].sort(),createdAt:serverTimestamp()},{merge:true}).catch(()=>{});
  root.innerHTML=`
  <div class="chat-head">
    <button class="iconbtn" id="back">→</button>
    ${avatarHtml(other)}
    <div style="flex:1;min-width:0"><div class="nm">${esc(other.name)}</div><div class="st" id="pst">...</div></div>
  </div>
  <div class="msgs" id="msgs"></div>
  <div class="composer">
    <button class="cbtn gold" id="phBtn" title="صورة">📷</button>
    <textarea id="tx" rows="1" placeholder="اكتب رسالة…"></textarea>
    <button class="cbtn" id="send" disabled>➤</button>
  </div>`;
  $('#back').onclick=()=>{ openChat=null; showHome(); };
  const tx=$('#tx'), sendBtn=$('#send');
  tx.oninput=()=>{ sendBtn.disabled=!tx.value.trim(); tx.style.height='auto'; tx.style.height=Math.min(tx.scrollHeight,110)+'px'; };
  tx.onkeydown=e=>{ if(e.key==='Enter'&&!e.shiftKey){ e.preventDefault(); if(tx.value.trim()) doSend(cid,otherUid); } };
  sendBtn.onclick=()=>doSend(cid,otherUid);
  $('#phBtn').onclick=()=>pickPhoto(dataUrl=>doSend(cid,otherUid,dataUrl));

  // presence of other
  unsubs.push(onSnapshot(doc(db,'users',otherUid),s=>{
    if(!s.exists()) return;
    const u=s.data(); allUsers[otherUid]={id:otherUid,...u};
    const p=$('#pst'); if(!p) return;
    if(isOnline(u)){ p.textContent='متصل الآن'; p.className='st'; }
    else { p.textContent=fmtLastSeen(u.lastSeen); p.className='st off'; }
  },()=>{}));

  // reset unread
  updateDoc(doc(db,'conversations',cid),{['unread.'+me.id]:0}).catch(()=>{});

  // messages
  const msgsEl=$('#msgs');
  unsubs.push(onSnapshot(query(collection(db,'conversations',cid,'messages'),orderBy('createdAt'),limitToLast(300)), s=>{
    const updates=[];
    let html='';
    s.forEach(d=>{
      const m=d.data(); const mine=m.from===me.id;
      const ticks = mine ? '<span class="ticks '+(((m.seenBy||[]).includes(otherUid))?'seen':'')+'">'+( ((m.deliveredTo||[]).includes(otherUid)) ? '✓✓' : '✓')+'</span>' : '';
      const body = m.deleted ? '<span class="deleted">🚫 الرسالة دي اتمسحت</span>'
        : (m.type==='image' ? '<img class="ph" src="'+m.image+'" data-full="1">' : esc(m.text));
      html+=`<div class="msg ${mine?'me':'them'}">${body}<div class="mt">${m.createdAt?fmtTime(m.createdAt):'…'} ${ticks}</div></div>`;
      if(!mine){
        if(!(m.deliveredTo||[]).includes(me.id)) updates.push(updateDoc(d.ref,{deliveredTo:arrayUnion(me.id)}));
        else if(document.visibilityState==='visible' && openChat && !(m.seenBy||[]).includes(me.id)) updates.push(updateDoc(d.ref,{seenBy:arrayUnion(me.id)}));
      }
    });
    if(!html) html='<div class="empty" style="margin:auto">ابدأ الكلام 👋</div>';
    const wasBottom = msgsEl.scrollHeight-msgsEl.scrollTop-msgsEl.clientHeight < 120;
    msgsEl.innerHTML=html;
    if(wasBottom) msgsEl.scrollTop=msgsEl.scrollHeight;
    msgsEl.querySelectorAll('img.ph').forEach(im=>im.onclick=()=>viewImage(im.src));
    Promise.all(updates).catch(()=>{});
    // seen pass after render (for messages we marked delivered just now, and visible)
    if(document.visibilityState==='visible'){
      const s2=[];
      s.forEach(d=>{ const m=d.data(); if(m.from!==me.id && !(m.seenBy||[]).includes(me.id)) s2.push(updateDoc(d.ref,{seenBy:arrayUnion(me.id)})); });
      Promise.all(s2).catch(()=>{});
    }
  },()=>{}));
}

async function doSend(cid, otherUid, image){
  const tx=$('#tx');
  const text=image?'':tx.value.trim();
  if(!image && !text) return;
  const convRef=doc(db,'conversations',cid);
  await setDoc(convRef,{type:'direct',participants:[me.id,otherUid].sort(),createdAt:serverTimestamp()},{merge:true});
  const msgRef=doc(collection(convRef,'messages'));
  const b=writeBatch(db);
  b.set(msgRef,{from:me.id,type:image?'image':'text',text:text||'',image:image||'',createdAt:serverTimestamp(),deliveredTo:[me.id],seenBy:[me.id],deleted:false});
  b.set(convRef,{lastMessage:{id:msgRef.id,from:me.id,type:image?'image':'text',text:image?'':text.slice(0,80),at:serverTimestamp()},lastAt:serverTimestamp(),unread:{[otherUid]:increment(1)}},{merge:true});
  if(!image){ tx.value=''; tx.style.height='auto'; $('#send').disabled=true; }
  await b.commit();
  const msgsEl=$('#msgs'); if(msgsEl) msgsEl.scrollTop=msgsEl.scrollHeight;
}

function viewImage(src){
  const v=document.createElement('div'); v.className='viewer';
  v.innerHTML='<button class="x">✕</button><img src="'+src+'">';
  v.onclick=()=>v.remove();
  document.body.appendChild(v);
}

/* ================= BOOT ================= */
setPersistence(auth, browserLocalPersistence).catch(()=>{});
onAuthStateChanged(auth, async u=>{
  if(signingUp) return;
  if(!u){ me=null; showAuth(new URLSearchParams(location.search).get('invite')?'new':'in'); return; }
  const snap=await getDoc(doc(db,'users',u.uid));
  if(!snap.exists()){ showAuth('new'); return; }
  me={id:u.uid,...snap.data()};
  if(me.blocked){ await signOut(auth); return; }
  startPresence();
  if(openChat) showChat(openChat.otherUid); else showHome();
});
