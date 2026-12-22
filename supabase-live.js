/* Supabase live mode — publishable key only. */
(async function(){
 const config=window.GANGCHECK_SUPABASE;
 if(!config?.publishableKey)return;
 const appShell=document.querySelector('.app');
 let screen=document.createElement('div');screen.className='login-screen';document.body.prepend(screen);
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const get=id=>document.getElementById(id);
 const label={present:'เข้า',late:'สาย',absent:'ไม่เข้า',leave:'ลา',pending:'ยังไม่เช็ก',review:'รอตรวจหลักฐาน',leave_requested:'รออนุมัติลา'};
 const localDate=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Bangkok',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const niceDate=d=>new Date(d+'T12:00:00+07:00').toLocaleDateString('th-TH',{day:'numeric',month:'long',year:'numeric',timeZone:'Asia/Bangkok'});
 let brandUrl='',brandName='GangCheck';
 const loginCard=(html)=>{screen.classList.remove('hidden');appShell.classList.add('hidden');screen.innerHTML='<div class="login-panel"><div class="logo gang-mark">'+GangProof.logoHTML()+'</div>'+html+'</div>';GangProof.applyBrand(brandUrl);window.applyGangName(brandName)};
 loginCard('<h1 data-gang-name>GangCheck</h1><p>กำลังเชื่อมต่อ Supabase</p><div class="spinner"></div>');
 try{
  if(!config.url||!config.publishableKey)throw Error('กรุณาตั้งค่า supabase-config.js ให้ครบ');
  const {createClient}=await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
  const client=createClient(config.url,config.publishableKey,{auth:{flowType:'pkce',detectSessionInUrl:true}});
  let me=null,profile=null,members={},days={},activeDate='',selectedDate=localDate(),mode='check',draft={},query='',stop=[],memberStop=null,personal=null,publicRows=null,publicError='',online=false,loading=false;
  const unsubscribe=()=>{stop.forEach(f=>f());stop=[];if(memberStop)memberStop();memberStop=null};
  const dbref=p=>p;
  const checked=async req=>{const {data,error}=await req;if(error)throw error;return data};
  const adaptRow=r=>r?{...r,proofHash:r.proof_hash,submittedAt:r.submitted_at?Date.parse(r.submitted_at):null,updatedAt:Date.parse(r.updated_at)}:null;
  async function getValue(p){
    if(p==='settings/gangName')return (await checked(client.from('gang_brand').select('gang_name').eq('id',1).single())).gang_name;
    if(p==='settings/logoUrl')return (await checked(client.from('gang_brand').select('logo_url').eq('id',1).single())).logo_url;
    if(p==='settings/activeDate')return (await checked(client.from('gang_settings').select('active_date').eq('id',1).single())).active_date;
    if(p==='publicRoster')return checked(client.rpc('gang_member_roster'));
    if(p==='members')return Object.fromEntries((await checked(client.from('members').select('*'))).map(r=>[r.uid,r]));
    if(p.startsWith('members/'))return await checked(client.from('members').select('*').eq('uid',p.split('/')[1]).maybeSingle());
    if(p==='attendance'){let out={};let start=0;while(true){let rows=await checked(client.from('attendance').select('*').order('date',{ascending:false}).order('uid').range(start,start+499));for(const r of rows)(out[r.date]??={})[r.uid]=adaptRow(r);if(rows.length<500)break;start+=500}return out}
    if(p.startsWith('attendance/')){let [,d,u]=p.split('/');return adaptRow(await checked(client.from('attendance').select('*').eq('date',d).eq('uid',u).maybeSingle()))}
    if(p.startsWith('proofs/')){let [,d,u]=p.split('/');let r=await checked(client.from('attendance').select('*').eq('date',d).eq('uid',u).maybeSingle());if(!r?.proof_path)return null;let {signedUrl}=await checked(client.storage.from('gang-proofs').createSignedUrl(r.proof_path,120));return{photo:signedUrl,hash:r.proof_hash,captureTime:r.capture_time,captureOffset:r.capture_offset,fileModified:r.file_modified,width:r.width,height:r.height,uploadedAt:Date.parse(r.submitted_at)}}
    return null
  }
  async function readValue(p){let value=await getValue(p);return {val:()=>value}}
  let seq=0;
  function onValue(p,cb,err=()=>{}){
   let dead=false,timer=null,request=0;const refresh=async()=>{let id=++request;try{let v=await getValue(p);if(!dead&&id===request)cb({val:()=>v})}catch(e){if(!dead&&id===request)err(e)}};
   const table=(p==='settings/logoUrl'||p==='settings/gangName')?'gang_brand':p==='settings/activeDate'?'gang_settings':(p==='publicRoster'||p.startsWith('members'))?'members':'attendance';
   const channel=client.channel('gc-'+(++seq)).on('postgres_changes',{event:'*',schema:'public',table},()=>{clearTimeout(timer);timer=setTimeout(refresh,100)}).subscribe();refresh();
   const poll=setInterval(refresh,30000);return()=>{dead=true;clearTimeout(timer);clearInterval(poll);client.removeChannel(channel)}
  }
  async function set(p,v){
   if(p==='settings/logoUrl')return checked(client.from('gang_brand').update({logo_url:v}).eq('id',1));
   if(p==='settings/activeDate')return checked(client.from('gang_settings').update({active_date:v}).eq('id',1));
   if(p.startsWith('members/')){let uid=p.split('/')[1];return checked(client.from('members').upsert({uid,...v}))}
  }
  async function remove(p){if(p==='settings/logoUrl')return set(p,'');if(p==='settings/activeDate')return set(p,null);if(p.startsWith('members/'))return checked(client.from('members').delete().eq('uid',p.split('/')[1]))}
  async function update(p,values){
   if(p===''){
    const key=Object.keys(values).find(k=>k.startsWith('attendance/'));let [,d,u]=key.split('/'),v=values[key],proof=values['proofs/'+d+'/'+u],path=null;
    if(proof){path=u+'/'+d+'/'+crypto.randomUUID()+'.jpg';const blob=await(await fetch(proof.photo)).blob();await checked(client.storage.from('gang-proofs').upload(path,blob,{contentType:'image/jpeg',upsert:false}))}
    try{return await checked(client.rpc('submit_gang_attendance',{p_date:d,p_status:v.status,p_note:v.note,p_path:path,p_hash:proof?.hash||null,p_capture_time:proof?.captureTime||'',p_capture_offset:proof?.captureOffset||'',p_file_modified:proof?.fileModified||0,p_width:proof?.width||0,p_height:proof?.height||0}))}catch(e){if(path)await client.storage.from('gang-proofs').remove([path]);throw e}
   }
   if(p.startsWith('attendance/')){let [,d,u]=p.split('/');if(u)return checked(client.rpc('manage_gang_attendance',{p_date:d,p_uid:u,p_status:values.status,p_note:values.note??null}));let by={};for(const [k,v] of Object.entries(values)){let [uid,f]=k.split('/');(by[uid]??={})[f]=v}for(const [uid,v] of Object.entries(by))await checked(client.rpc('manage_gang_attendance',{p_date:d,p_uid:uid,p_status:v.status,p_note:v.note??null}))}
  }
  const serverTimestamp=()=>null,auth=client.auth,signOut=()=>client.auth.signOut();
  onValue('settings/logoUrl',snap=>{brandUrl=snap.val()||'';GangProof.applyBrand(brandUrl)},()=>{});
  onValue('settings/gangName',snap=>{brandName=snap.val()||'GangCheck';window.applyGangName(brandName)},()=>{});
  const roleName=role=>({admin:'หัวหน้าแก๊ง',moderator:'ผู้ดูแลแก๊ง',member:'สมาชิก'})[role]||'ไม่ทราบยศ';
  const rankName=m=>m?.rank_name?.trim()||roleName(m?.role);
  const isOwner=()=>profile?.role==='admin';
  const isAdmin=()=>isOwner()||profile?.role==='moderator';
  const approved=()=>profile&&(['admin','moderator','member'].includes(profile.role));
  const greeting=()=>profile?.name||me?.user_metadata?.preferred_username||me?.user_metadata?.full_name||'สมาชิก';
  const notify=(msg)=>{const t=get('toast');t.textContent=msg;t.style.display='none';void t.offsetWidth;t.style.display='block';clearTimeout(window.gangToast);window.gangToast=setTimeout(()=>t.style.display='none',3500)};
  const errorMessage=er=>er?.code==='PERMISSION_DENIED'||er?.code==='permission-denied'?'ไม่มีสิทธิ์ดำเนินการ ตรวจสอบบัญชีและ RLS Policies':(er?.message||'เกิดข้อผิดพลาด');
  function showLogin(msg=''){
    loginCard('<h1 data-gang-name>GangCheck</h1><p>เข้าสู่ระบบสมาชิกแก๊ง</p><button class="primary discord-login" id="discordLogin">Login with Discord</button><div class="divider-login">หัวหน้าแก๊ง / ผู้ดูแล</div><form id="liveLogin"><label>Username<input type="text" name="username" required autocomplete="username" placeholder="admin" maxlength="40"></label><label>Password<input type="password" name="password" required autocomplete="current-password" placeholder="รหัสผ่าน"></label><button class="primary">เข้าสู่ระบบผู้ดูแล</button></form><div class="login-error" id="loginError">'+esc(msg)+'</div><small>สมาชิกต้องได้รับอนุมัติจากหัวหน้าแก๊ง</small>');
    get('discordLogin').onclick=async()=>{get('discordLogin').disabled=true;try{await checked(client.auth.signInWithOAuth({provider:'discord',options:{redirectTo:config.redirectUrl||location.origin+location.pathname,scopes:'identify'}}))}catch(e){get('loginError').textContent=e.message;get('discordLogin').disabled=false}};
    get('liveLogin').onsubmit=async ev=>{ev.preventDefault();let form=ev.target,b=form.querySelector('button'),v=new FormData(form),name=v.get('username').trim().toLowerCase();if(!/^[a-z0-9_-]{1,40}$/.test(name))return get('loginError').textContent='Username ใช้ a-z, 0-9, _ หรือ -';b.disabled=true;b.textContent='กำลังเข้าสู่ระบบ…';try{await checked(client.auth.signInWithPassword({email:name+(config.adminEmailSuffix||'@gangcheck.example.com'),password:v.get('password')}))}catch(e){get('loginError').textContent='ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง'}finally{b.disabled=false;b.textContent='เข้าสู่ระบบผู้ดูแล'}};
  }
  function shell(){
    screen.classList.add('hidden');appShell.classList.remove('hidden');
    document.querySelector('.sidebar').innerHTML='<div class="brand"><div class="logo gang-mark">'+GangProof.logoHTML()+'</div><div class="brand-copy"><strong class="gang-title" data-gang-name>GangCheck</strong><span>ระบบเช็กชื่อสมาชิกแก๊ง</span></div></div><div class="navlabel">เมนูหลัก</div><button class="nav" data-live-page="check"><i>▤</i> เช็กชื่อเข้าแก๊ง</button>'+(isOwner()?'<button class="nav" data-live-page="students"><i>♙</i> จัดการสมาชิก</button><button class="nav" data-live-page="settings"><i>⚙</i> ตั้งค่าแก๊ง</button>':'<button class="nav" data-live-page="roster"><i>♙</i> รายชื่อสมาชิก</button>')+(isAdmin()?'<button class="nav" data-live-page="history"><i>◷</i> ประวัติการเช็กชื่อ</button>':'')+'<button class="nav" id="liveLogout"><i>↪</i> ออกจากระบบ</button><footer><span class="live-badge" id="liveConnection">กำลังเชื่อมต่อ</span><br>Supabase Database</footer>';
    document.querySelector('.top').innerHTML='<div class="crumb">แก๊ง / <strong id="liveCrumb">เช็กชื่อเข้าแก๊ง</strong></div><div class="user"><div class="avatar">'+esc(greeting()[0]?.toUpperCase())+'</div><div><strong>'+esc(greeting())+'</strong><small>'+esc(rankName(profile))+'</small></div></div>';
    document.querySelectorAll('[data-live-page]').forEach(b=>b.onclick=()=>{mode=b.dataset.livePage;query='';renderLive();if(mode==='roster')refreshPublicRoster()});get('liveLogout').onclick=()=>signOut(auth);GangProof.applyBrand(brandUrl);window.applyGangName(brandName);
  }
  function watch(p,cb){let unsub=onValue(dbref(p),s=>cb(s.val()),e=>notify(errorMessage(e)));stop.push(unsub)}
  function connection(){const c=get('liveConnection');if(c){c.textContent=online?'เชื่อมต่อ Supabase':'กำลังเชื่อมต่อ';c.style.opacity=online?1:.65}}
  function subscribe(){
    online=true;connection();
    watch('settings/activeDate',v=>{
      activeDate=typeof v==='string'?v:'';if(mode==='roster')refreshPublicRoster();
      if(!isAdmin()){if(memberStop)memberStop();personal=null;if(activeDate)memberStop=onValue(dbref('attendance/'+activeDate+'/'+me.uid),s=>{personal=s.val();renderLive()},e=>notify(errorMessage(e)))}
      renderLive()
    });
    if(!isOwner()){stop.push(onValue('publicRoster',snap=>{publicRows=snap.val()||[];publicError='';if(mode==='roster')renderLive()},e=>{publicError=errorMessage(e);if(mode==='roster')renderLive()}))}
    if(isAdmin()){watch('members',v=>{members=v||{};renderLive()});watch('attendance',v=>{days=v||{};renderLive()})}
  }
  let authUid=null;
  client.auth.onAuthStateChange((event,session)=>setTimeout(()=>{let u=session?.user||null;if(u&&u.id===authUid&&me)return;authUid=u?.id||null;if(u)u={...u,uid:u.id};
    unsubscribe();me=u;profile=null;members={};days={};draft={};activeDate='';mode='check';query='';personal=null;publicRows=null;publicError='';
    if(!u)return showLogin();
    loginCard('<h1 data-gang-name>GangCheck</h1><p>กำลังตรวจสอบสิทธิ์สมาชิก</p><div class="spinner"></div>');
    let profileListener=onValue(dbref('members/'+u.uid),s=>{
      const next=s.val();
      if(!next||!['admin','moderator','member'].includes(next.role)){
        stop.filter(f=>f!==profileListener).forEach(f=>f());stop=[profileListener];if(memberStop)memberStop();memberStop=null;profile=null;loginCard('<h1>ยังไม่ได้รับอนุมัติ</h1><p>แจ้ง UID นี้ให้หัวหน้าแก๊งเพิ่มใน Supabase — หากใช้ Discord ให้แจ้งชื่อในเกมด้วย</p><label class="field">UID ของคุณ<input id="pendingUid" readonly value="'+esc(u.uid)+'"></label><button class="secondary" id="copyPendingUid" type="button">คัดลอก UID</button><p id="copyUidResult" class="copy-result" role="status"></p><button class="primary" id="notAllowedLogout" style="margin-top:12px">ออกจากระบบ</button>');get('notAllowedLogout').onclick=()=>signOut(auth);get('copyPendingUid').onclick=async()=>{const field=get('pendingUid'),msg=get('copyUidResult');try{await navigator.clipboard.writeText(field.value);msg.textContent='คัดลอก UID แล้ว';get('copyPendingUid').textContent='✓ คัดลอกแล้ว'}catch{field.focus();field.select();try{if(document.execCommand('copy')){msg.textContent='คัดลอก UID แล้ว';return}}catch{}msg.textContent='เลือก UID แล้ว กด Ctrl+C เพื่อคัดลอก'}};return
      }
      if(profile&&profile.role===next.role){profile=next;const user=document.querySelector('.top .user');if(user){user.querySelector('strong').textContent=greeting();user.querySelector('small').textContent=rankName(profile);user.querySelector('.avatar').textContent=greeting()[0]?.toUpperCase()||'?'}return}
      // If role changes mid-session, reload all listeners under the new rights.
      if(profile&&profile.role!==next.role){location.reload();return}
      profile=next;shell();subscribe();renderLive()
    },()=>{loginCard('<h1>ตรวจสอบสิทธิ์ไม่สำเร็จ</h1><p>ตรวจสอบ RLS Policies และการเชื่อมต่อ</p><button class="primary" id="authBack">ออกจากระบบ</button>');get('authBack').onclick=()=>signOut(auth)});
    stop.push(profileListener)
  },0));
  function activeRecords(){return {...(days[selectedDate]||{}),...(draft[selectedDate]||{})}}
  function roster(){return Object.entries(members).map(([uid,v])=>({...v,uid})).sort((a,b)=>a.name.localeCompare(b.name,'th')||a.uid.localeCompare(b.uid))}
  function renderLive(){
    if(!approved()||loading)return;
    document.querySelectorAll('[data-live-page]').forEach(b=>b.classList.toggle('active',b.dataset.livePage===mode));
    get('liveCrumb').textContent={check:'เช็กชื่อเข้าแก๊ง',students:'รายชื่อสมาชิก',roster:'รายชื่อสมาชิก',history:'ประวัติการเช็กชื่อ',settings:'ตั้งค่าแก๊ง'}[mode];
    if(mode==='roster'&&!isOwner())return renderPublicRoster();
    if(!isAdmin())return renderMember();
    if(mode==='settings'&&isOwner()){if(!get('settingsForm'))return renderSettings();return;}if(mode==='students'&&isOwner())return renderRoster();if(mode==='history')return renderHistoryLive();renderAdmin()
  }
  async function run(button,fn){if(loading)return;loading=true;if(button)button.disabled=true;try{await fn()}catch(e){notify(errorMessage(e))}finally{loading=false;if(button)button.disabled=false;renderLive()}}
  async function refreshPublicRoster(){
    const uid=me?.uid;
    try{const rows=await getValue('publicRoster');if(me?.uid!==uid)return;publicRows=rows||[];publicError=''}
    catch(e){if(me?.uid!==uid)return;publicError=errorMessage(e)}
    if(mode==='roster')renderLive()
  }
  function renderPublicRoster(){
    get('content').innerHTML='<div class="pagehead"><div><h1>รายชื่อสมาชิก</h1><p>'+(activeDate?'รอบปัจจุบัน · '+niceDate(activeDate):'ยังไม่เปิดรอบเช็กชื่อ')+'</p></div><button class="secondary" id="refreshPublic">↻ รีเฟรช</button></div><div class="panel"><div class="panelhead"><h2>สมาชิกแก๊ง</h2><p>ดูรายชื่อ ยศ และสถานะการเช็กชื่อได้อย่างเดียว</p></div><div class="filters"><label class="field search">ค้นหา<input id="publicSearch" value="'+esc(query)+'" placeholder="ชื่อหรือยศ"></label></div><div class="tablewrap"><table><thead><tr><th>ลำดับ</th><th>ชื่อในเกม</th><th>ยศ</th><th>สถานะรอบปัจจุบัน</th></tr></thead><tbody id="publicRosterRows"></tbody></table></div></div>';
    get('refreshPublic').onclick=()=>refreshPublicRoster();get('publicSearch').oninput=ev=>{query=ev.target.value;publicRosterRows()};publicRosterRows()
  }
  function publicRosterRows(){
    const target=get('publicRosterRows');if(!target)return;
    if(publicError){target.innerHTML='<tr><td colspan="4" class="empty">'+esc(publicError)+'</td></tr>';return}
    if(publicRows===null){target.innerHTML='<tr><td colspan="4" class="empty">กำลังโหลดรายชื่อ…</td></tr>';return}
    const rows=publicRows.filter(m=>(m.name+' '+rankName(m)).toLowerCase().includes(query.toLowerCase()));
    target.innerHTML=rows.map((m,i)=>{const status=activeDate&&m.session_date===activeDate?(label[m.status]||'ยังไม่เช็ก'):'—';return '<tr><td>'+String(i+1).padStart(2,'0')+'</td><td><div class="namecell"><div class="person">'+esc(m.name[0])+'</div><strong>'+esc(m.name)+'</strong></div></td><td>'+esc(rankName(m))+'</td><td><span class="roster-status '+esc(m.status||'pending')+'">'+esc(status)+'</span></td></tr>'}).join('')||'<tr><td colspan="4" class="empty">ไม่พบสมาชิก</td></tr>'
  }
  let selectedPhoto=null,photoRound='',photoLoading=false,memberNote='';
  function renderMember(){
    let status=personal?.status||'pending',canSend=activeDate&&(!personal||status==='pending');
    if(photoRound!==activeDate){photoRound=activeDate;selectedPhoto=null;memberNote='';photoLoading=false}
    get('content').innerHTML='<div class="pagehead"><div><h1>ส่งเช็กชื่อ</h1><p>สวัสดี '+esc(greeting())+'</p></div><span class="live-badge">บัญชีสมาชิก</span></div><div class="panel member-card"><div class="panelhead"><h2>รอบการเช็กชื่อ</h2><p>'+(activeDate?niceDate(activeDate):'ยังไม่เปิดรอบ')+'</p></div><div class="member-status">'+(activeDate?label[status]:'ยังไม่เปิด')+'</div>'+(personal?.submittedAt?'<p>เวลาส่งจริง (Supabase): '+esc(GangProof.format(personal.submittedAt))+'</p>':'')+(canSend?'<p>แนบภาพเกมที่เห็นวันและเวลาในภาพชัดเจน</p><div class="proof-upload"><input type="file" accept="image/jpeg,image/png,image/webp" id="proofFile"><div id="proofPreview"></div></div><label class="field">หมายเหตุ (ถ้ามี)<input id="personalNote" maxlength="200" value="'+esc(memberNote)+'"></label><div class="actionrow"><button class="primary" id="checkSelf" '+(!selectedPhoto||photoLoading?'disabled':'')+'>ส่งภาพเช็กชื่อ</button></div><div class="leave-section"><h3>ไม่สะดวกเข้าแก๊ง?</h3><p>กรอกเหตุผลและส่งคำขอลาให้หัวหน้าแก๊งตรวจ ไม่ต้องแนบรูป</p><button class="secondary" id="leaveSelf">ส่งคำขอลา</button></div>':'<p>'+(status==='review'?'ส่งหลักฐานแล้ว รอผู้ดูแลอนุมัติ':status==='leave_requested'?'ส่งคำขอลาแล้ว รอผู้ดูแลอนุมัติ':personal?'บันทึกสถานะแล้ว ติดต่อผู้ดูแลหากต้องการแก้ไข':'รอเปิดรอบเช็กชื่อ')+'</p>'+(personal?.proofHash?'<button class="secondary" id="ownProof" style="margin-top:14px">ดูภาพที่ส่ง</button>':''))+'</div>';
    if(personal?.note&&['leave_requested','leave'].includes(status)){let p=document.createElement('p');p.className='leave-reason';p.textContent='เหตุผลการลา: '+personal.note;get('content').querySelector('.member-card').append(p)}
    if(get('ownProof'))get('ownProof').onclick=()=>showProof(activeDate,me.uid,false);
    if(!canSend)return;
    function preview(){let el=get('proofPreview');if(el)el.innerHTML=photoLoading?'กำลังตรวจรูป…':selectedPhoto?'<img src="'+selectedPhoto.photo+'" class="proof-thumb" alt="ภาพก่อนส่ง"><p>EXIF: '+esc(selectedPhoto.captureTime||'ไม่พบเวลาถ่าย')+' '+esc(selectedPhoto.captureOffset||'')+'</p><p>แก้ไขไฟล์ล่าสุด: '+esc(GangProof.format(selectedPhoto.fileModified))+'</p>':''}
    preview();get('personalNote').oninput=ev=>memberNote=ev.target.value;
    get('proofFile').onchange=async ev=>{let rd=activeDate,file=ev.target.files[0];selectedPhoto=null;photoLoading=true;preview();if(get('checkSelf'))get('checkSelf').disabled=true;try{let v=await GangProof.prepare(file);if(rd!==activeDate)return;selectedPhoto=v;photoLoading=false;preview();if(get('checkSelf'))get('checkSelf').disabled=false}catch(e){photoLoading=false;if(get('proofPreview'))get('proofPreview').textContent=e.message}};
    const self=()=>run(get('checkSelf'),async()=>{
      if(!activeDate||(personal&&personal.status!=='pending'))return;
      const d=activeDate,uid=me.uid;
      if(!selectedPhoto)throw Error('ต้องแนบภาพก่อนส่ง');
      let payload={status:'review',note:memberNote.trim(),updatedAt:serverTimestamp(),submittedAt:serverTimestamp()};
      let updates={};payload.proofHash=selectedPhoto.hash;updates['proofs/'+d+'/'+uid]={...selectedPhoto,uploadedAt:serverTimestamp()}
      updates['attendance/'+d+'/'+uid]=payload;
      await update(dbref(''),updates);personal=await getValue('attendance/'+d+'/'+uid);selectedPhoto=null;memberNote='';notify('ส่งหลักฐานแล้ว รอผู้ดูแลตรวจ')
    });
    get('checkSelf').onclick=self;get('leaveSelf').onclick=()=>leaveDialog()
  }
  function leaveDialog(){
    if(!activeDate||personal&&personal.status!=='pending')return;
    const d=activeDate,uid=me.uid,modal=get('modal');
    modal.innerHTML='<div class="dialogback"><form class="dialog" id="leaveForm"><h2>ส่งคำขอลา</h2><p>'+niceDate(d)+'</p><label class="field">เหตุผลการลา<textarea id="leaveReason" required maxlength="200" rows="4" placeholder="ระบุเหตุผลการลา"></textarea></label><div class="actionrow"><button type="button" class="secondary" id="cancelLeave">ยกเลิก</button><button class="primary" type="submit">ส่งคำขอ</button></div></form></div>';
    get('cancelLeave').onclick=()=>modal.innerHTML='';
    get('leaveForm').onsubmit=ev=>{ev.preventDefault();const reason=get('leaveReason').value.trim();if(!reason)return notify('กรุณาระบุเหตุผลการลา');run(ev.target.querySelector('.primary'),async()=>{if(activeDate!==d||me.uid!==uid)throw Error('รอบเช็กชื่อเปลี่ยนแล้ว');await update(dbref(''),{['attendance/'+d+'/'+uid]:{status:'leave_requested',note:reason}});personal=await getValue('attendance/'+d+'/'+uid);selectedPhoto=null;memberNote='';modal.innerHTML='';notify('ส่งคำขอลาแล้ว รอผู้ดูแลอนุมัติ')})};
  }
  async function showProof(date,uid,review){
    const modal=get('modal');modal.innerHTML='<div class="dialogback"><div class="dialog proof-review"><h2>ตรวจหลักฐาน</h2><div class="spinner"></div><button class="secondary" id="closeProof">ปิด</button></div></div>';get('closeProof').onclick=()=>modal.innerHTML='';
    try{
      const p=(await readValue(dbref('proofs/'+date+'/'+uid))).val();if(!get('closeProof'))return;
      if(!p||!/^https:\/\//.test(p.photo))throw Error('ไม่พบภาพหลักฐาน');
      let record=isAdmin()?(days[date]||{})[uid]:personal,metadata='<div class="proof-meta"><div><strong>เวลาส่งจริง (Supabase):</strong> '+esc(GangProof.format(p.uploadedAt))+'</div><div><strong>เวลาถ่ายจาก EXIF:</strong> '+esc(p.captureTime||'ไม่พบข้อมูล')+' '+esc(p.captureOffset||'ไม่มีโซนเวลา')+'</div><div><strong>เวลาแก้ไขไฟล์ล่าสุด:</strong> '+esc(GangProof.format(p.fileModified))+'</div><div>ขนาดภาพ '+esc(p.width)+' × '+esc(p.height)+'</div></div>';
      let repeated=isAdmin()&&Object.entries(days).some(([d,rows])=>Object.entries(rows||{}).some(([u,r])=>(u!==uid||d!==date)&&r.proofHash===p.hash));
      modal.innerHTML='<div class="dialogback"><div class="dialog proof-review"><h2>หลักฐาน '+esc(members[uid]?.name||greeting())+'</h2><img class="proof-thumb" src="'+esc(p.photo)+'" alt="ภาพหลักฐานเช็กชื่อ">'+metadata+'<div class="proof-alert">'+esc(GangProof.compare(p,p.uploadedAt))+(repeated?'<br>พบ hash ซ้ำกับรายการอื่น — ควรตรวจเพิ่มเติม':'')+'</div><p>เวลา EXIF และเวลาแก้ไขไฟล์แก้ไขได้ ต้องตรวจวันเวลาในภาพร่วมด้วย</p><div class="actionrow">'+(review&&record?.status==='review'?'<button class="primary" id="approveProof">✓ อนุมัติเข้า</button><button class="secondary" id="lateProof">อนุมัติสาย</button><button class="danger" id="rejectProof">ให้ส่งใหม่</button>':'')+'<button class="secondary" id="closeProof">ปิด</button></div></div></div>';
      get('closeProof').onclick=()=>modal.innerHTML='';
      const resolve=status=>run(null,async()=>{if(!isAdmin())return;await update(dbref('attendance/'+date+'/'+uid),{status,updatedAt:serverTimestamp()});modal.innerHTML='';notify(status==='pending'?'ส่งกลับให้สมาชิกแนบภาพใหม่':'อนุมัติหลักฐานแล้ว')});
      if(get('approveProof')){get('approveProof').onclick=()=>resolve('present');get('lateProof').onclick=()=>resolve('late');get('rejectProof').onclick=()=>resolve('pending')}
    }catch(e){if(get('closeProof')){modal.innerHTML='<div class="dialogback"><div class="dialog"><h2>ไม่สามารถเปิดภาพ</h2><p>'+esc(errorMessage(e))+'</p><button class="secondary" id="closeProof">ปิด</button></div></div>';get('closeProof').onclick=()=>modal.innerHTML=''}}
  }
  function renderSettings(){
    get('content').innerHTML='<div class="pagehead"><div><h1>ตั้งค่าแก๊ง</h1><p>เปลี่ยนชื่อและโลโก้สำหรับสมาชิกทุกคน</p></div></div><div class="panel settings-panel"><div class="settings-preview">'+GangProof.logoHTML()+'</div><div class="brand-preview-name" id="brandNamePreview">'+esc(brandName)+'</div><form id="settingsForm"><label class="field">ชื่อแก๊ง<input id="brandName" type="text" required maxlength="60" value="'+esc(brandName)+'" placeholder="ชื่อแก๊งของคุณ"></label><label class="field">URL รูปโลโก้<input id="brandUrl" type="url" value="'+esc(brandUrl)+'" placeholder="https://example.com/logo.png"></label><div class="actionrow"><button class="primary">บันทึกการตั้งค่า</button><button type="button" class="secondary" id="resetBrand">ใช้โลโก้เดิม</button></div></form><p class="role-note">เฉพาะหัวหน้าแก๊งเท่านั้นที่เปลี่ยนชื่อ โลโก้ และกำหนดสิทธิ์สมาชิกได้</p></div>';
    GangProof.applyBrand(brandUrl);
    get('brandName').oninput=ev=>get('brandNamePreview').textContent=ev.target.value.trim()||'GangCheck';
    get('settingsForm').onsubmit=ev=>{ev.preventDefault();let name=get('brandName').value.trim(),url=get('brandUrl').value.trim();if(!name||name.length>60)return notify('กรุณากรอกชื่อแก๊ง 1–60 ตัวอักษร');if(url&&!GangProof.validURL(url))return notify('กรุณาใช้ลิงก์ HTTPS');run(ev.target.querySelector('.primary'),async()=>{if(!isOwner())return;await checked(client.from('gang_brand').update({gang_name:name,logo_url:url}).eq('id',1).select('gang_name').single());brandName=name;brandUrl=url;window.applyGangName(brandName);GangProof.applyBrand(brandUrl);notify('บันทึกชื่อและโลโก้แล้ว')})};
    get('resetBrand').onclick=()=>run(get('resetBrand'),async()=>{if(!isOwner())return;await checked(client.from('gang_brand').update({logo_url:''}).eq('id',1).select('logo_url').single());brandUrl='';GangProof.applyBrand('');get('brandUrl').value='';notify('ใช้โลโก้เดิมแล้ว')})
  }
  function counts(list,entries){let c={present:0,late:0,absent:0,leave:0,pending:0,review:0,leave_requested:0};list.forEach(m=>{const k=entries[m.uid]?.status||'pending';c[k]=(c[k]||0)+1});return c}
  function renderAdmin(){
    let all=roster(),entries=activeRecords(),c=counts(all,entries),n=all.length,done=n-c.pending,pct=n?Math.round(done/n*100):0;
    let tiles=[['ทั้งหมด',n,'♙','#e8effa','#4271ad'],['เข้าแก๊ง',c.present,'✓','#e2f5eb','#21885d'],['มาสาย',c.late,'◷','#fff1d7','#b4781c'],['ไม่เข้า',c.absent,'×','#fee9e9','#c54e4e'],['ลา',c.leave,'−','#e8edff','#5575c4'],['รอตรวจ',c.review+c.leave_requested,'▣','#fff1d7','#b4781c']];
    get('content').innerHTML='<div class="pagehead"><div><h1>เช็กชื่อเข้าแก๊ง</h1><p>'+niceDate(selectedDate)+' · จัดการสถานะสมาชิก</p></div><button class="primary" id="saveLive">✓ บันทึกการเช็กชื่อ</button></div><div class="panel session-box"><div><h2 style="font-size:17px;margin:0 0 5px">รอบที่เปิดอยู่</h2><p>'+ (activeDate?niceDate(activeDate):'ยังไม่เปิดรอบ')+'</p></div><div class="actionrow"><button class="primary" id="openSession">เปิดรอบวันที่เลือก</button><button class="secondary" id="closeSession" '+(!activeDate?'disabled':'')+'>ปิดรอบ</button></div></div><div class="cards">'+tiles.map(([t,v,i,bg,col])=>'<div class="stat"><div class="label">'+t+'<span class="symbol" style="background:'+bg+';color:'+col+'">'+i+'</span></div><b>'+v+'</b><small>คน</small></div>').join('')+'</div><div class="panel"><div class="panelhead overview"><div><h2>ความคืบหน้า</h2><p>ส่งแล้ว '+done+' จาก '+n+' คน · รอตรวจภาพ '+c.review+' · รออนุมัติลา '+c.leave_requested+' คน</p><div class="progress"><div style="width:'+pct+'%"></div></div></div><span class="percent">'+pct+'%</span></div></div><div class="panel"><div class="panelhead"><h2>รายชื่อสมาชิก</h2><p>สถานะจะอัปเดตเมื่อสมาชิกเช็กชื่อเอง</p></div><div class="filters"><label class="field">วันที่<input id="liveDate" type="date" value="'+selectedDate+'"></label><label class="field search">ค้นหา<input id="liveSearch" value="'+esc(query)+'" placeholder="ชื่อในเกม"></label></div><div class="tablewrap"><table><thead><tr><th>เลขที่</th><th>ชื่อในเกม</th><th>สถานะการเข้าแก๊ง</th><th>หมายเหตุ</th><th>หลักฐาน</th></tr></thead><tbody id="liveRows"></tbody></table></div><div class="panelfoot"><span>ข้อมูลจาก Supabase</span><div class="actionrow"><button class="secondary" id="liveAll">✓ เข้าทั้งแก๊ง</button><button class="secondary" id="liveCSV">ส่งออก CSV</button></div></div></div>';
    get('liveDate').onchange=ev=>{if(ev.target.value){selectedDate=ev.target.value;renderLive()}};get('liveSearch').oninput=ev=>{query=ev.target.value;adminRows()};
    get('openSession').onclick=()=>run(get('openSession'),async()=>{await set(dbref('settings/activeDate'),selectedDate);notify('เปิดรอบเช็กชื่อแล้ว')});get('closeSession').onclick=()=>run(get('closeSession'),async()=>{await remove(dbref('settings/activeDate'));notify('ปิดรอบแล้ว')});
    get('saveLive').onclick=()=>run(get('saveLive'),async()=>{let edits=draft[selectedDate]||{},patch={};Object.entries(edits).forEach(([uid,v])=>{patch[uid+'/status']=v.status||'pending';patch[uid+'/note']=v.note||'';patch[uid+'/updatedAt']=serverTimestamp()});if(Object.keys(patch).length)await update(dbref('attendance/'+selectedDate),patch);delete draft[selectedDate];notify('บันทึกข้อมูลเรียบร้อย')});
    get('liveAll').onclick=()=>{for(const m of all)if(!['leave_requested','leave'].includes(activeRecords()[m.uid]?.status))change(m.uid,'status','present');renderLive()};get('liveCSV').onclick=()=>csv(selectedDate,all,entries);adminRows()
  }
  function change(uid,k,v){draft[selectedDate]??={};draft[selectedDate][uid]={...activeRecords()[uid],[k]:v}}
  function adminRows(){let entries=activeRecords();get('liveRows').innerHTML=roster().filter(m=>m.name.toLowerCase().includes(query.toLowerCase())).map((m,i)=>{let v=entries[m.uid]||{};return '<tr><td>'+String(i+1).padStart(2,'0')+'</td><td><div class="namecell"><div class="person">'+esc(m.name[0])+'</div><div><strong>'+esc(m.name)+'</strong><div class="muted">'+esc(rankName(m))+'</div></div></div></td><td><div class="statusgroup">'+['present','late','absent','leave','pending'].map(k=>'<button aria-pressed="'+(k===(v.status||'pending'))+'" class="status '+k+(k===(v.status||'pending')?' on':'')+'" data-live-id="'+esc(m.uid)+'" data-live-status="'+k+'">'+label[k]+'</button>').join('')+'</div></td><td><input class="note" maxlength="200" data-live-note="'+esc(m.uid)+'" '+(v.status==='leave_requested'?'readonly':'')+' value="'+esc(v.note||'')+'" placeholder="หมายเหตุ"></td><td>'+(v.proofHash?'<button class="secondary" data-evidence="'+esc(m.uid)+'">ดูภาพ</button>':'<span class="muted">ไม่มีภาพ</span>')+(v.status==='review'?'<span class="review-badge">รอตรวจ</span>':v.status==='leave_requested'?'<div class="leave-review"><span class="review-badge">รออนุมัติลา</span><button class="secondary" data-leave-ok="'+esc(m.uid)+'">อนุมัติลา</button><button class="danger" data-leave-no="'+esc(m.uid)+'">ไม่อนุมัติ</button></div>':'')+'</td></tr>'}).join('')||'<tr><td colspan="4" class="empty">ไม่พบสมาชิก เพิ่ม UID จาก Supabase Authentication ในเมนูรายชื่อ</td></tr>';
     document.querySelectorAll('[data-leave-ok],[data-leave-no]').forEach(b=>b.onclick=()=>{const uid=b.dataset.leaveOk||b.dataset.leaveNo,d=selectedDate,status=b.dataset.leaveOk?'leave':'pending';run(b,async()=>{await update(dbref('attendance/'+d+'/'+uid),{status});const row=await getValue('attendance/'+d+'/'+uid);(days[d]??={})[uid]=row;if(draft[d])delete draft[d][uid];notify(status==='leave'?'อนุมัติลาแล้ว':'ไม่อนุมัติคำขอลาแล้ว')})});document.querySelectorAll('[data-evidence]').forEach(b=>b.onclick=()=>showProof(selectedDate,b.dataset.evidence,true));document.querySelectorAll('[data-live-status]').forEach(b=>b.onclick=()=>{change(b.dataset.liveId,'status',b.dataset.liveStatus);renderLive()});document.querySelectorAll('[data-live-note]').forEach(b=>b.oninput=()=>change(b.dataset.liveNote,'note',b.value))
  }
  function renderRoster(){get('content').innerHTML='<div class="pagehead"><div><h1>รายชื่อสมาชิก</h1><p>เพิ่มบัญชีที่สร้างใน Supabase Authentication แล้ว ด้วย UID</p></div><button class="primary" id="addLive">＋ เพิ่มสมาชิก</button></div><div class="panel"><div class="filters"><label class="field search">ค้นหา<input id="rosterSearch" value="'+esc(query)+'" placeholder="ชื่อในเกม"></label></div><div class="tablewrap"><table><thead><tr><th>ชื่อในเกม</th><th>ยศ</th><th>สิทธิ์ระบบ</th><th>UID</th><th>จัดการ</th></tr></thead><tbody id="rosterRows"></tbody></table></div></div>';get('addLive').onclick=()=>memberDialog();get('rosterSearch').oninput=ev=>{query=ev.target.value;rosterRows()};rosterRows()}
  function rosterRows(){get('rosterRows').innerHTML=roster().filter(m=>m.name.toLowerCase().includes(query.toLowerCase())).map(m=>'<tr><td>'+esc(m.name)+'</td><td><span class="live-badge" style="'+(m.role==='admin'?'color:#ffb6c0;border-color:#a25562;background:#a2556218':m.role==='moderator'?'color:#b7d4ff;border-color:#526d9b;background:#526d9b22':'color:#d2d5d3;border-color:#636965;background:#454a4533')+'">'+esc(rankName(m))+'</span></td><td>'+esc(roleName(m.role))+'</td><td style="max-width:230px;overflow-wrap:anywhere">'+esc(m.uid)+'</td><td><button class="secondary" data-edit-live="'+esc(m.uid)+'" '+(m.role==='admin'&&m.uid!==me.uid?'disabled':'')+'>แก้ไข</button> '+(m.role!=='admin'?'<button class="danger" data-remove-live="'+esc(m.uid)+'">ถอนสิทธิ์</button>':'')+'</td></tr>').join('')||'<tr><td colspan="5" class="empty">ยังไม่มีสมาชิก</td></tr>';document.querySelectorAll('[data-edit-live]').forEach(b=>b.onclick=()=>memberDialog(b.dataset.editLive));document.querySelectorAll('[data-remove-live]').forEach(b=>b.onclick=()=>{if(confirm('ถอนสิทธิ์สมาชิกคนนี้? ประวัติเดิมจะยังถูกเก็บใน Supabase'))run(b,()=>remove(dbref('members/'+b.dataset.removeLive)))})}
  function memberDialog(uid){let m=members[uid]||{};if(m.role==='admin'&&uid!==me.uid)return notify('แก้ไขได้เฉพาะชื่อหัวหน้าแก๊งของตัวเอง');get('modal').innerHTML='<div class="dialogback"><form class="dialog" id="memberForm"><h2>'+(uid?'แก้ไขข้อมูล':'เพิ่มสมาชิก')+'</h2><label>Supabase Auth UID<input name="uid" value="'+esc(uid||'')+'" required '+(uid?'readonly':'')+' maxlength="128"></label><label>ชื่อในเกม<input name="name" value="'+esc(m.name||'')+'" required maxlength="60" placeholder="ชื่อของคุณ"></label>'+'<label>ชื่อยศ (ตั้งเองได้)<input name="rank_name" maxlength="40" value="'+esc(m.rank_name||'')+'" placeholder="'+esc(roleName(m.role||'member'))+'"></label>'+(m.role==='admin'?'<label>สิทธิ์ระบบ<input value="หัวหน้าแก๊ง (Admin)" readonly></label>':'')+'<div class="actionrow"><button class="secondary" type="button" id="liveCancel">ยกเลิก</button><button class="primary">บันทึก</button></div></form></div>';if(m.role!=='admin'){let l=document.createElement('label');l.innerHTML='สิทธิ์ระบบ<select name="role" style="background:#0f1724;color:white;padding:10px;border:1px solid #334259;border-radius:8px"><option value="member">สมาชิก</option><option value="moderator">ผู้ดูแลแก๊ง</option></select>';get('memberForm').insertBefore(l,get('memberForm').querySelector('.actionrow'));l.querySelector('select').value=m.role||'member'}get('liveCancel').onclick=()=>get('modal').innerHTML='';get('memberForm').onsubmit=ev=>{ev.preventDefault();let f=Object.fromEntries(new FormData(ev.target));for(let k in f)f[k]=f[k].trim();if(!/^[^.#$\[\]/\x00-\x1f\x7f]{1,128}$/.test(f.uid)||!f.name)return notify('กรอก UID และข้อมูลให้ถูกต้อง');if(!uid&&members[f.uid])return notify('UID นี้มีอยู่แล้ว');run(ev.target.querySelector('.primary'),async()=>{if(m.role==='admin'){await checked(client.rpc('set_gang_admin_profile',{p_name:f.name,p_rank:f.rank_name||''}));profile={...profile,name:f.name,rank_name:f.rank_name||''};members[me.uid]={...members[me.uid],name:f.name,rank_name:f.rank_name||''};const user=document.querySelector('.top .user');if(user){user.querySelector('strong').textContent=f.name;user.querySelector('small').textContent=rankName(profile);user.querySelector('.avatar').textContent=f.name[0]?.toUpperCase()||'?'}}else await set(dbref('members/'+f.uid),{name:f.name,rank_name:f.rank_name||'',code:m.code||f.uid.replace(/-/g,'').slice(0,30),role:f.role==='moderator'?'moderator':'member'});get('modal').innerHTML='';notify('บันทึกสมาชิกแล้ว')})}}
  function renderHistoryLive(){let dates=Object.keys(days).sort().reverse();get('content').innerHTML='<div class="pagehead"><div><h1>ประวัติการเช็กชื่อ</h1><p>รายการที่บันทึกใน Supabase</p></div></div><div class="panel"><div class="panelhead"><h2>ประวัติทั้งหมด</h2><p>'+dates.length+' วัน</p></div><div class="historylist">'+(dates.map(d=>{let c=counts(roster(),days[d]);return '<div class="historyitem"><div><strong>'+niceDate(d)+'</strong><p>เข้า '+c.present+' · สาย '+c.late+' · ไม่เข้า '+c.absent+' · ลา '+c.leave+' · รอตรวจ '+c.review+' · รออนุมัติลา '+c.leave_requested+'</p></div><div class="actionrow"><button class="secondary" data-day="'+d+'">เปิด</button><button class="secondary" data-csv-day="'+d+'">CSV</button></div></div>'}).join('')||'<div class="empty">ยังไม่มีประวัติ</div>')+'</div></div>';document.querySelectorAll('[data-day]').forEach(b=>b.onclick=()=>{selectedDate=b.dataset.day;mode='check';renderLive()});document.querySelectorAll('[data-csv-day]').forEach(b=>b.onclick=()=>csv(b.dataset.csvDay,roster(),days[b.dataset.csvDay]))}
  function csv(d,list,entries){let known=new Set(list.map(m=>m.uid));let combined=[...list,...Object.keys(entries).filter(x=>!known.has(x)).map(uid=>({uid,name:'อดีตสมาชิก'}))];let quote=v=>'"'+String(v??'').replace(/^[=+\-@]/,"'$&").replace(/"/g,'""')+'"';let rows=[['วันที่','ชื่อในเกม','ยศ','สถานะ','หมายเหตุ','เวลา'],...combined.map(m=>[d,m.name,m.role?rankName(m):'',label[entries[m.uid]?.status||'pending'],entries[m.uid]?.note,entries[m.uid]?.updatedAt?new Date(entries[m.uid].updatedAt).toISOString():''])];let url=URL.createObjectURL(new Blob(['\uFEFF'+rows.map(r=>r.map(quote).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));let a=document.createElement('a');a.href=url;a.download='gangcheck-'+d+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
 }catch(e){loginCard('<h1>เชื่อมต่อไม่ได้</h1><p>ตรวจสอบ supabase-config.js และการเชื่อมต่ออินเทอร์เน็ต</p><div class="login-error">'+esc(e.message)+'</div><button class="primary" onclick="location.reload()">ลองใหม่</button>')}
})();
