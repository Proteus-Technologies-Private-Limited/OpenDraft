/** The admin console page. Self-contained: no external scripts or styles. */
export const ADMIN_PAGE_HTML = String.raw`<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>OpenDraft Admin Console</title>
<style>
:root{--bg:#f6f7f9;--card:#fff;--text:#1b1f24;--mute:#6a737d;--line:#e3e6ea;--accent:#2f6fed;--ok:#1a7f37;--warn:#b7791f;--bad:#cf222e}
@media(prefers-color-scheme:dark){:root{--bg:#0f1318;--card:#171c23;--text:#e6e9ed;--mute:#8b949e;--line:#2a313a;--accent:#5b92ff;--ok:#3fb950;--warn:#d9a441;--bad:#f85149}}
*{box-sizing:border-box}[hidden]{display:none!important}body{margin:0;background:var(--bg);color:var(--text);font:14px/1.45 system-ui,sans-serif}
header{display:flex;align-items:center;gap:12px;padding:12px 20px;border-bottom:1px solid var(--line);background:var(--card);position:sticky;top:0;z-index:2}
header h1{font-size:16px;margin:0;flex:1}header small{color:var(--mute)}
main{padding:16px 20px;max-width:1300px;margin:0 auto}
.grid{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(200px,1fr))}
.card{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:12px 14px}
.card h3{margin:0 0 4px;font-size:12px;color:var(--mute);font-weight:600;text-transform:uppercase;letter-spacing:.04em}
.big{font-size:26px;font-weight:650}.sub{color:var(--mute);font-size:12px}
section{margin-top:20px}section>h2{font-size:14px;margin:0 0 8px}
table{width:100%;border-collapse:collapse;background:var(--card);border:1px solid var(--line);border-radius:8px;overflow:hidden}
th,td{text-align:left;padding:7px 10px;border-bottom:1px solid var(--line);vertical-align:top}
th{font-size:12px;color:var(--mute);font-weight:600;background:var(--bg)}tr:last-child td{border-bottom:0}
.wrap{overflow-x:auto}.pill{display:inline-block;padding:1px 8px;border-radius:10px;font-size:12px;border:1px solid var(--line)}
.connected{color:var(--ok);border-color:var(--ok)}.active{color:var(--accent);border-color:var(--accent)}.idle{color:var(--mute)}
.bad{color:var(--bad)}.warn{color:var(--warn)}.empty{color:var(--mute);padding:12px}
button{font:inherit;padding:5px 12px;border-radius:6px;border:1px solid var(--line);background:var(--card);color:var(--text);cursor:pointer}
button:disabled{opacity:.45;cursor:default}button.primary{background:var(--accent);border-color:var(--accent);color:#fff}button.danger{color:var(--bad)}
input{font:inherit;padding:8px;border:1px solid var(--line);border-radius:6px;background:var(--bg);color:var(--text);width:100%}
#login{max-width:340px;margin:12vh auto;display:grid;gap:10px}#err{color:var(--bad);min-height:1.2em}
svg.spark{width:100%;height:48px;display:block}.legend{display:flex;gap:14px;font-size:12px;color:var(--mute);margin-top:4px}
.g2{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(320px,1fr))}
.head{display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap}
.head b{font-size:20px}.bar{display:flex;height:20px;border-radius:5px;overflow:hidden;background:var(--line);margin:8px 0}
.bar i{display:block;height:100%}.leg{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:12px;color:var(--mute)}
.leg span b{color:var(--text);font-weight:600}.dot{display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:4px;vertical-align:baseline}
.link{text-decoration:none;color:inherit;display:block;cursor:pointer}.link:hover{border-color:var(--accent)}
.link h3:after{content:" \203A";color:var(--accent)}
.back{display:inline-block;margin:0 0 10px;color:var(--accent);text-decoration:none}.back:hover{text-decoration:underline}
.pager{display:flex;gap:10px;align-items:center;margin-top:10px}select{font:inherit;padding:5px 8px;border:1px solid var(--line);border-radius:6px;background:var(--card);color:var(--text)}
.tag{display:inline-block;padding:0 6px;border-radius:4px;font-size:11px;background:var(--bg);border:1px solid var(--line);color:var(--mute);margin-right:4px}
input[type=search]{max-width:260px;padding:5px 8px}.row{display:flex;gap:10px;align-items:center;margin-bottom:8px}
a.ulink{color:inherit;text-decoration:none;font-weight:600}a.ulink:hover{color:var(--accent);text-decoration:underline}
.ahead{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-bottom:12px}.ahead h2{margin:0;font-size:20px}.ahead .sp{flex:1}
details.proj{background:var(--card);border:1px solid var(--line);border-radius:8px;margin-bottom:8px}
details.proj>summary{cursor:pointer;padding:10px 14px;display:flex;flex-wrap:wrap;gap:6px 16px;align-items:baseline;list-style:none}
details.proj>summary::-webkit-details-marker{display:none}details.proj>summary:before{content:"\25B8";color:var(--mute);width:10px}details.proj[open]>summary:before{content:"\25BE"}
details.proj>summary b{flex:1;min-width:160px}details.proj .inner{padding:0 14px 12px}details.proj h4{margin:10px 0 6px;font-size:12px;color:var(--mute);text-transform:uppercase;letter-spacing:.04em}
svg.days{width:100%;height:76px;display:block}.note{border-left:3px solid var(--warn)}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px}.chips button{padding:2px 10px;border-radius:12px;font-size:12px}.chips button.on{background:var(--accent);border-color:var(--accent);color:#fff}
.facts{display:grid;gap:10px 22px;grid-template-columns:repeat(auto-fill,minmax(300px,1fr))}.facts div{padding:2px 0 8px;border-bottom:1px dashed var(--line)}.facts b{display:block;font-size:11px;color:var(--mute);font-weight:600;text-transform:uppercase;letter-spacing:.04em;margin-bottom:2px}
td.nowrap{white-space:nowrap}
</style></head><body>
<div id="login" hidden>
  <h1>OpenDraft Admin</h1>
  <input id="email" type="email" placeholder="Admin email" autocomplete="username">
  <input id="password" type="password" placeholder="Password" autocomplete="current-password">
  <button class="primary" id="signin">Sign in</button><div id="err" role="alert"></div>
</div>
<div id="app" hidden>
<header><h1>OpenDraft Admin Console</h1><small id="stamp"></small><small id="who"></small><button id="signout">Sign out</button></header>
<main>
<div id="v-overview">
  <a class="back" href="#/plugins">Add-ons</a>
  <div class="grid" id="tiles"></div>
  <section><h2>Resource usage: used vs free</h2><div class="g2" id="usage"></div>
    <div class="wrap" id="comps" style="margin-top:12px"></div><div class="grid" id="internals" style="margin-top:12px"></div></section>
  <section><h2>Database</h2><div class="g2" id="dbcard"></div></section>
  <section><h2 id="histtitle">History</h2><div class="grid" id="charts"></div></section>
  <section><h2>Why people get signed out</h2><div class="wrap" id="auth"></div></section>
  <section><h2>Signed-in users</h2>
    <div class="row"><input id="filter" type="search" placeholder="Filter by name or email"><span class="sub" id="usersum"></span></div>
    <div class="wrap" id="users"></div></section>
  <section><h2>Recent auth events</h2><div class="wrap" id="events"></div></section>
</div>
<div id="v-users" hidden>
  <a class="back" href="#/">&larr; Overview</a>
  <h2 style="margin:0 0 10px;font-size:18px">Registered users</h2>
  <div class="grid" id="usumm"></div>
  <div class="row" style="margin-top:14px"><input id="uq" type="search" placeholder="Search name or email" aria-label="Search users">
    <select id="usort" aria-label="Sort users"><option value="created">Newest first</option><option value="active">Recently active</option><option value="name">Name A-Z</option><option value="email">Email A-Z</option></select>
    <span class="sub" id="ucount"></span></div>
  <div class="wrap" id="utable"></div><div class="pager" id="upager"></div>
  <section><h2>Look up an email</h2>
    <div class="sub" style="margin-bottom:6px">For someone the list can't find: failed sign-ins, password-reset requests and account deletions logged under an email address in the last 90 days, whether or not an account has it now.</div>
    <form class="row" id="lform"><input id="lq" type="search" placeholder="name@example.com" aria-label="Email to look up"><button class="primary" type="submit">Look up</button></form>
    <div id="lresult"></div></section>
</div>
<div id="v-collab" hidden>
  <a class="back" href="#/">&larr; Overview</a>
  <h2 style="margin:0 0 10px;font-size:18px">Collaboration sessions</h2>
  <div class="grid" id="csumm"></div>
  <section><h2>Sessions</h2><div class="wrap" id="csessions"></div></section>
  <section><h2>Live connections</h2><div class="wrap" id="conns"></div></section>
</div>
<div id="v-account" hidden>
  <a class="back" href="#/users">&larr; Registered users</a>
  <div id="acct"><div class="card empty">Loading account…</div></div>
</div>
<div id="v-plugins" hidden>
  <a class="back" href="#/">&larr; Overview</a>
  <h2>Add-ons</h2>
  <p class="sub">Choose the default for each deployed web add-on: Enabled, Disabled, or the add-on&rsquo;s own default (what its plugin.json sets, or, if it sets nothing, what the add-on itself decides). A writer&rsquo;s own choice in Settings → Add-ons always wins. Changes take effect when writers next load OpenDraft.</p>
  <div class="card note" style="margin-bottom:8px">A default of Enabled never switches on an add-on that sends data off the writer&rsquo;s device or needs settings filled in. Writers see it as <b>Recommended</b> in Settings → Add-ons and turn it on themselves.</div>
  <div class="wrap" id="plugins"></div>
  <p id="plugins-status" role="status"></p>
</div>
</main></div>
<script>
(function(){
var KEY='opendraft:admin',$=function(i){return document.getElementById(i)};
var auth=null,data=null,hist=null,timer=null,refreshing=null;
try{auth=JSON.parse(sessionStorage.getItem(KEY)||'null')}catch(e){}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function save(){try{auth?sessionStorage.setItem(KEY,JSON.stringify(auth)):sessionStorage.removeItem(KEY)}catch(e){}}
function ago(t){if(!t)return'—';var s=Math.max(0,Math.round((Date.now()-t)/1000));if(s<60)return s+'s ago';if(s<3600)return Math.round(s/60)+'m ago';if(s<86400)return Math.round(s/3600)+'h ago';return Math.round(s/86400)+'d ago'}
function dur(s){var d=Math.floor(s/86400),h=Math.floor(s%86400/3600),m=Math.floor(s%3600/60);return(d?d+'d ':'')+(h||d?h+'h ':'')+m+'m'}
function show(login){$('login').hidden=!login;$('app').hidden=login}
function post(url,body,tok){return fetch(url,{method:'POST',headers:Object.assign({'Content-Type':'application/json'},tok?{Authorization:'Bearer '+tok}:{}),body:JSON.stringify(body||{})})}
function renew(){
  if(refreshing)return refreshing;
  refreshing=post('/auth/refresh',{refreshToken:auth&&auth.refreshToken}).then(function(r){
    if(!r.ok)throw new Error('refresh refused');return r.json()}).then(function(j){
    auth.accessToken=j.accessToken;auth.refreshToken=j.refreshToken;save();return true})
    .catch(function(){return false}).then(function(ok){refreshing=null;return ok});
  return refreshing;
}
async function api(path,opts){
  opts=opts||{};
  for(var attempt=0;attempt<2;attempt++){
    var headers={Authorization:'Bearer '+(auth&&auth.accessToken)};
    if(opts.body)headers['Content-Type']='application/json';
    var r=await fetch('/admin/api'+path,{method:opts.method||'GET',headers:headers,body:opts.body&&JSON.stringify(opts.body)});
    if(r.status===401&&attempt===0&&auth&&auth.refreshToken){if(await renew())continue}
    if(r.status===401||r.status===403){signout(r.status===403?'This account is not an administrator.':'Session ended. Sign in again.');throw new Error('auth')}
    if(!r.ok){var er=new Error('HTTP '+r.status);try{er.detail=(await r.json()).error}catch(x){}throw er}
    return r.json();
  }
}
function signout(msg){clearInterval(timer);if(auth&&auth.refreshToken)post('/auth/logout',{refreshToken:auth.refreshToken}).catch(function(){});auth=null;save();show(true);$('err').textContent=msg||''}
$('signout').onclick=function(){signout('')};
$('signin').onclick=async function(){
  $('err').textContent='';
  try{
    var r=await post('/auth/login',{email:$('email').value.trim(),password:$('password').value});
    var j=await r.json().catch(function(){return{}});
    if(!r.ok){$('err').textContent=j.error||('Sign-in failed ('+r.status+')');return}
    if(!j.accessToken){$('err').textContent=j.message||'Extra verification is required for this account; sign in to OpenDraft once from this browser first.';return}
    auth={accessToken:j.accessToken,refreshToken:j.refreshToken};save();$('password').value='';start();
  }catch(e){$('err').textContent='Could not reach the server.'}
};
$('password').addEventListener('keydown',function(e){if(e.key==='Enter')$('signin').click()});
$('filter').addEventListener('input',function(){renderUsers()});

function tile(t,v,s,cls,href){var inner='<h3>'+esc(t)+'</h3><div class="big '+(cls||'')+'">'+esc(v)+'</div><div class="sub">'+esc(s||'')+'</div>';return href?'<a class="card link" href="'+href+'">'+inner+'</a>':'<div class="card">'+inner+'</div>'}
function pctCls(p){return p>=90?'bad':p>=75?'warn':''}
function renderTiles(){
  var s=data.system,c=data.counts,h=data.http,a=data.actions24h;
  $('tiles').innerHTML=
   tile('Active users',c.activeUsers,c.signedInUsers+' signed in · '+c.signedInSessions+' devices')+
   tile('Collaboration sessions',c.liveCollabSessions,c.wsConnections+' people connected · '+c.openInvites+' open invites','','#/collab')+
   tile('Event-loop lag',s.loopLagMs+' ms','p99; above ~100 ms clients stall',s.loopLagMs>100?'bad':s.loopLagMs>40?'warn':'')+
   tile('HTTP since start',h.requests,h.errors5xx+' server errors · '+h.errors4xx+' client errors · avg '+h.avgLatencyMs+' ms')+
   tile('Registered users',c.registeredUsers,'+'+c.newUsers24h+' in 24 h · view all','','#/users')+
   tile('Uptime',dur(s.process.uptimeSec),s.hostname+' · node '+s.node);
  $('stamp').textContent='updated '+new Date(data.generatedAt).toLocaleTimeString();
}
var COLORS={collab:'#2f6fed',backend:'#8957e5',frontend:'#d9a441',postgres:'#1a7f37'};
function gb(mb){return mb>=1024?(Math.round(mb/102.4)/10)+' GB':Math.round(mb)+' MB'}
function stacked(title,usedPct,usedText,freeText,freeName,segs,loadNote){
  var other=Math.max(0,usedPct-segs.reduce(function(a,x){return a+x.pct},0)),freePct=Math.max(0,100-usedPct);
  var all=segs.concat([{label:(data.system.scope==='container'?'Other processes in container':'Other apps / system'),pct:other,color:'#8b949e',text:''}]);
  var bar=all.map(function(x){return x.pct>0?'<i style="width:'+x.pct+'%;background:'+x.color+'" title="'+esc(x.label)+' '+(Math.round(x.pct*10)/10)+'%"></i>':''}).join('');
  var leg=all.map(function(x){return'<span><span class="dot" style="background:'+x.color+'"></span>'+esc(x.label)+' <b>'+(Math.round(x.pct*10)/10)+'%</b>'+(x.text?' ('+esc(x.text)+')':'')+'</span>'}).join('')+
    '<span><span class="dot" style="background:var(--line);border:1px solid var(--mute)"></span>'+esc(freeName)+' <b>'+(Math.round(freePct*10)/10)+'%</b></span>';
  return'<div class="card"><h3>'+esc(title)+'</h3><div class="head"><b class="'+pctCls(usedPct)+'">Used '+(Math.round(usedPct*10)/10)+'%</b><span><b class="ok" style="font-size:20px;color:var(--ok)">'+esc(freeName)+' '+(Math.round(freePct*10)/10)+'%</b></span></div>'+
   '<div class="bar" role="img" aria-label="'+esc(title)+' used '+usedPct+' percent">'+bar+'</div><div class="sub">'+esc(usedText)+' · '+esc(freeText)+(loadNote?' · '+esc(loadNote):'')+'</div><div class="leg" style="margin-top:6px">'+leg+'</div></div>';
}
function renderUsage(){
  var s=data.system,comps=data.components||[];
  var ramSegs=comps.filter(function(c){return c.found}).map(function(c){return{label:c.label,pct:c.rssMb/s.memTotalMb*100,color:COLORS[c.key]||'#999',text:gb(c.rssMb)}});
  var cpuSegs=comps.filter(function(c){return c.found}).map(function(c){return{label:c.label,pct:c.cpuPct,color:COLORS[c.key]||'#999',text:''}});
  var ctr=s.scope==='container';
  var out=stacked(ctr?'Memory (container limit)':'Memory (RAM)',s.memPct,gb(s.memUsedMb)+' used of '+gb(s.memTotalMb)+(ctr?' limit (host has '+gb(s.hostMemMb)+')':''),gb(s.memTotalMb-s.memUsedMb)+' free','Free',ramSegs,'')+
          stacked(ctr?'CPU (container quota)':'CPU',s.cpuPct,s.cpuCount+(ctr?' CPU quota (host has '+s.hostCores+' cores)':' cores, whole machine'),(Math.round((100-s.cpuPct)*10)/10)+'% idle','Idle',cpuSegs,ctr?'':'load '+s.loadAvg.join(' / '));
  var i=data.collabInternals;
  if(i&&i.diskTotalGb){var dp=(1-i.diskFreeGb/i.diskTotalGb)*100;
    out+=stacked('Disk (collab data volume)',dp,(Math.round((i.diskTotalGb-i.diskFreeGb)*10)/10)+' GB used of '+i.diskTotalGb+' GB',i.diskFreeGb+' GB free','Free',[
      {label:'Documents + database',pct:((i.documentsMb+(i.databaseMb||0))/1024)/i.diskTotalGb*100,color:COLORS.collab,text:gb(i.documentsMb+(i.databaseMb||0))}],'')}
  $('usage').innerHTML=out;
}
function renderComps(){
  var rows=(data.components||[]).map(function(c){
   return'<tr><td><span class="dot" style="background:'+(COLORS[c.key]||'#999')+'"></span>'+esc(c.label)+'</td><td>'+(c.found?'<span class="pill connected">running</span>':'<span class="pill idle">not found</span>')+'</td><td>'+c.processes+'</td><td>'+(c.found?c.cpuPct+(data.system.scope==='container'?'% of container':'% of machine'):'—')+'</td><td>'+(c.found?gb(c.rssMb):'—')+'</td><td class="sub">'+esc(c.note)+'</td></tr>'});
  $('comps').innerHTML=table(['OpenDraft component','Status','Processes','CPU','RAM','Detail'],rows,'No component data.');
  var i=data.collabInternals;if(!i){$('internals').innerHTML='';return}
  $('internals').innerHTML=
   tile('Collab heap',i.heapUsedMb+' MB','of '+i.heapTotalMb+' MB allocated')+
   tile('Buffers (Yjs data)',i.arrayBuffersMb+' MB','external '+i.externalMb+' MB')+
   tile('Documents in memory',i.loadedDocuments,i.documentFiles+' saved on disk')+
   tile('Documents on disk',i.documentsMb+' MB',i.documentFiles+' files')+
   '';
}
function renderDb(){
  var d=data.database;if(!d){$('dbcard').innerHTML='';return}
  var i=data.collabInternals||{},label=d.type==='postgresql'?'PostgreSQL':'SQLite';
  var big=d.totalMb>=1024?(Math.round(d.totalMb/102.4)/10)+' GB':d.totalMb+' MB';
  var head='<div class="card"><h3>'+esc(label)+' · '+esc(d.name)+(d.host?' @ '+esc(d.host):'')+'</h3><div class="head"><b>'+esc(big)+' used</b>';
  if(d.type!=='postgresql'&&i.diskTotalGb){head+='<b style="font-size:20px;color:var(--ok)">Disk free '+i.diskFreeGb+' GB</b>'}
  head+='</div><div class="sub">'+(d.type==='postgresql'?'whole database incl. indexes (pg_database_size). Free space belongs to the database server\'s disk and is not visible from here.':'database file incl. WAL, on the collab data volume.')+'</div>';
  var max=Math.max.apply(null,[0.001].concat(d.tables.map(function(t){return t.sizeMb||0})));
  head+=(d.notes||[]).map(function(n){return'<div class="sub warn">'+esc(n)+'</div>'}).join('')+'</div>';
  var rows=d.tables.map(function(t){
   var w=t.sizeMb==null?0:Math.max(1,t.sizeMb/max*100);
   return'<tr><td>'+esc(t.name)+'</td><td>'+(t.rows==null?'—':t.rows.toLocaleString())+'</td><td>'+(t.sizeMb==null?'—':t.sizeMb+' MB')+'</td><td style="width:35%"><div class="bar" style="height:8px;margin:2px 0"><i style="width:'+w+'%;background:'+COLORS.collab+'"></i></div></td></tr>'});
  $('dbcard').innerHTML=head+'<div class="wrap">'+table(['Table','Rows','Size (incl. indexes)',''],rows,'No tables.')+'</div>';
}
function spark(title,keys,colors,unit,max){
  var W=300,H=48,s=hist.samples;if(s.length<2)return'<div class="card"><h3>'+esc(title)+'</h3><div class="sub">collecting…</div></div>';
  var m=max||Math.max.apply(null,[1].concat(s.map(function(x){return Math.max.apply(null,keys.map(function(k){return x[k]}))})));
  var paths=keys.map(function(k,i){
    var pts=s.map(function(x,j){return(j/(s.length-1)*W).toFixed(1)+','+(H-2-(x[k]/m)*(H-4)).toFixed(1)});
    return'<polyline fill="none" stroke="'+colors[i]+'" stroke-width="1.6" points="'+pts.join(' ')+'"/>'}).join('');
  var last=hist.latest||s[s.length-1];
  return'<div class="card"><h3>'+esc(title)+'</h3><svg class="spark" viewBox="0 0 '+W+' '+H+'" preserveAspectRatio="none" role="img" aria-label="'+esc(title)+' over time">'+paths+'</svg>'+
   '<div class="legend">'+keys.map(function(k,i){return'<span><span style="color:'+colors[i]+'">●</span> '+esc(k)+' '+last[k]+unit+'</span>'}).join('')+'<span>max '+Math.round(m*10)/10+unit+'</span></div></div>';
}
function renderCharts(){
  var s=hist.samples,secs=s.length?(s[s.length-1].t-s[0].t)/1000:0,full=hist.hours*3600,name=hist.hours===1?'hour':hist.hours+' hours';
  // Until the history has filled up, say how much there is: it starts again with the server.
  $('histtitle').textContent=secs>=full*.98?'Last '+name:'Last '+dur(Math.max(60,secs))+' (since the server started; keeps up to '+(hist.hours===1?'1 hour':name)+')';
  $('charts').innerHTML=spark('CPU',['cpu','procCpu'],['#2f6fed','#d9a441'],'%',100)+spark('RAM',['memPct'],['#8957e5'],'%',100)+
   spark('Server RSS',['rssMb'],['#1a7f37'],' MB')+spark('Event-loop lag',['loopLagMs'],['#cf222e'],' ms')+
   spark('WebSocket connections',['ws'],['#2f6fed'],'')+spark('Requests / s',['rps'],['#d9a441'],'');
}
var REASONS={already_used_or_revoked:'Token already used or revoked — a refresh whose reply was lost, two devices sharing one token, or an admin/logout revoke',unknown_token:'Token not in the database — database reset/restored or session pruned',expired:'Refresh token older than the refresh lifetime',malformed_token:'Not a valid token — corrupted client storage',rate_limited:'Refresh blocked by the rate limit (many users behind one IP)',user_missing:'Account no longer exists',diagnosis_failed:'Could not be determined'};
function table(head,rows,empty){if(!rows.length)return'<div class="card empty">'+esc(empty)+'</div>';
  return'<table><thead><tr>'+head.map(function(h){return'<th>'+esc(h)+'</th>'}).join('')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table>'}
function renderAuth(){
  var a=data.actions24h,l=data.limits,n=function(k){return a[k]||0};
  var by={};data.refreshFailuresSinceStart.forEach(function(f){by[f.reason]=(by[f.reason]||0)+1});
  var rows=Object.keys(by).sort(function(x,y){return by[y]-by[x]}).map(function(r){return'<tr><td><b>'+esc(r)+'</b></td><td>'+by[r]+'</td><td>'+esc(REASONS[r]||'')+'</td></tr>'});
  $('auth').innerHTML='<div class="card" style="margin-bottom:10px">Last 24 h: <b>'+n('login')+'</b> logins · <b>'+n('google_login')+'</b> Google logins · <b>'+n('token_refresh')+'</b> refreshes · <b class="'+(n('token_refresh_failed')?'bad':'')+'">'+n('token_refresh_failed')+'</b> refused refreshes · <b class="'+(n('refresh_rate_limited')?'bad':'')+'">'+n('refresh_rate_limited')+'</b> rate-limited · <b>'+n('logout')+'</b> logouts · '+n('login_failed')+' failed logins.<br><span class="sub">Access token '+esc(l.accessTokenExpiry)+', refresh token '+esc(l.refreshTokenExpiry)+', refresh limit '+l.refreshRateLimitPer15Min+' per IP per 15 min. A refused refresh signs the user out.</span></div>'+
   table(['Refusal reason (since server start)','Count','Meaning'],rows,'No refused refreshes since the server started.');
}
function renderUsers(){
  var q=($('filter').value||'').toLowerCase(),list=data.users.filter(function(u){return!q||(u.name+' '+u.email).toLowerCase().indexOf(q)>=0});
  $('usersum').textContent=list.length+' of '+data.users.length;
  $('users').innerHTML=table(['User','Status','Last active','Devices','',''],list.map(function(u){
   var dev=u.sessions.map(function(s){return esc(s.device)+(s.platform?' ('+esc(s.platform)+')':'')+(s.ip?' · '+esc(s.ip):'')+' · '+ago(s.lastRefresh)}).join('<br>');
   return'<tr><td>'+ulink(u.userId,u.name)+'<div class="sub">'+esc(u.email)+'</div></td><td><span class="pill '+u.status+'">'+u.status+'</span></td><td>'+ago(u.lastActive)+'</td><td class="sub">'+dev+'</td><td></td><td><button class="danger" data-id="'+esc(u.userId)+'" data-email="'+esc(u.email)+'">Sign out</button></td></tr>'}),'No signed-in users.');
}
document.addEventListener('click',async function(e){
  var b=e.target.closest&&e.target.closest('button[data-id]');if(!b)return;
  if(!confirm('Sign '+b.dataset.email+' out of all devices?'))return;
  try{await api('/users/'+encodeURIComponent(b.dataset.id)+'/revoke-sessions',{method:'POST'});refresh();if(view==='users')fetchUsers();if(view==='account')fetchAccount()}catch(err){if(err.message!=='auth')alert('Failed: '+err.message)}
});
function renderConns(){
  $('conns').innerHTML=table(['Name','Role','Document','IP','Connected'],data.connections.map(function(c){
   return'<tr><td>'+esc(c.name)+(c.email?'<div class="sub">'+esc(c.email)+'</div>':'')+'</td><td>'+esc(c.role)+'</td><td class="sub">'+esc(c.document)+'</td><td>'+esc(c.ip)+'</td><td>'+ago(c.since)+'</td></tr>'}),'Nobody is in a live collaboration session.');
}
function renderEvents(){
  $('events').innerHTML=table(['When','Event','Detail','IP'],data.recentEvents.map(function(e){
   var d='';try{var j=JSON.parse(e.detail||'null');d=j?Object.keys(j).map(function(k){return k+': '+j[k]}).join(', '):''}catch(x){d=e.detail||''}
   var bad=e.action.indexOf('failed')>=0||e.action.indexOf('limited')>=0;
   return'<tr><td>'+ago(Date.parse(e.created_at))+'</td><td class="'+(bad?'bad':'')+'">'+esc(e.action)+'</td><td class="sub">'+esc(d)+'</td><td>'+esc(e.ip_address||'')+'</td></tr>'}),'No events yet.');
}
function fmtDate(t){return t?new Date(t).toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'}):'—'}
var uState={q:'',page:1,sort:'created'},uData=null,view='overview',uTimer=null;
function renderUsersPage(){
  var d=uData;if(!d)return;var sm=d.summary;
  $('usumm').innerHTML=tile('Registered',sm.total,'+'+sm.new24h+' in 24 h · +'+sm.new7d+' in 7 days')+tile('Email verified',sm.verified,(sm.total-sm.verified)+' not verified')+tile('Google sign-in',sm.google,'linked to a Google account')+tile('Two-factor on',sm.twoFactor,'new-device verification');
  var pages=Math.max(1,Math.ceil(d.matched/d.pageSize));
  $('ucount').textContent=d.matched+(uState.q?' matching':' users')+' · page '+d.page+' of '+pages;
  $('utable').innerHTML=table(['User','Verified','Sign-in','Registered','Last active','Sessions','Status',''],d.users.map(function(u){
   return'<tr><td>'+ulink(u.id,u.name)+(u.isAdmin?' <span class="tag">admin</span>':'')+'<div class="sub">'+esc(u.email)+'</div></td>'+
    '<td>'+(u.verified?'<span class="pill connected">yes</span>':'<span class="pill idle">no</span>')+'</td>'+
    '<td>'+(u.password?'<span class="tag">password</span>':'')+(u.google?'<span class="tag">Google</span>':'')+(u.twoFactor?'<span class="tag">2FA</span>':'')+'</td>'+
    '<td>'+fmtDate(u.createdAt)+'</td><td>'+(u.lastActive?ago(u.lastActive):'never')+'</td>'+
    '<td>'+u.sessions+' signed in<div class="sub">'+u.devices+' known devices</div></td>'+
    '<td>'+(u.online?'<span class="pill active">active</span>':'<span class="pill idle">offline</span>')+'</td>'+
    '<td>'+(u.sessions?'<button class="danger" data-id="'+esc(u.id)+'" data-email="'+esc(u.email)+'">Sign out</button>':'')+'</td></tr>'}),uState.q?'No users match that search.':'No registered users.');
  $('upager').innerHTML='<button id="uprev"'+(d.page<=1?' disabled':'')+'>&larr; Previous</button><button id="unext"'+(d.page>=pages?' disabled':'')+'>Next &rarr;</button>';
  $('uprev').onclick=function(){uState.page--;fetchUsers()};$('unext').onclick=function(){uState.page++;fetchUsers()};
}
async function fetchUsers(){
  try{uData=await api('/users?q='+encodeURIComponent(uState.q)+'&page='+uState.page+'&sort='+uState.sort);renderUsersPage()}
  catch(e){if(e.message!=='auth')$('ucount').textContent='could not load users: '+e.message}
}
$('uq').addEventListener('input',function(){clearTimeout(uTimer);uTimer=setTimeout(function(){uState.q=$('uq').value.trim();uState.page=1;fetchUsers()},300)});
$('usort').addEventListener('change',function(){uState.sort=$('usort').value;uState.page=1;fetchUsers()});
function renderCollabPage(){
  var cs=data.collabSessions||[],c=data.counts,live=cs.filter(function(x){return x.live});
  $('csumm').innerHTML=tile('Live sessions',c.liveCollabSessions,live.length?'scripts being edited right now':'nobody collaborating now')+tile('People connected',c.wsConnections,c.wsUsers+' distinct users')+tile('Open invites',c.openInvites,'issued, not yet expired or revoked')+tile('Documents in memory',data.collabInternals?data.collabInternals.loadedDocuments:0,'held by the server');
  $('csessions').innerHTML=table(['Script','Status','Host','In the session now','Open invites','Started'],cs.map(function(x){
   var who=x.participants.map(function(p){return esc(p.name)+' <span class="tag">'+esc(p.role)+'</span>'}).join('<br>');
   var inv=Object.keys(x.invitedRoles).map(function(r){return x.invitedRoles[r]+' '+esc(r)}).join(', ');
   return'<tr><td class="sub">project '+esc(String(x.projectId).slice(0,8))+'<br>script '+esc(String(x.scriptId).slice(0,8))+'</td><td>'+(x.live?'<span class="pill connected">live · '+x.participants.length+'</span>':'<span class="pill idle">invites only</span>')+'</td><td>'+esc(x.host||'—')+'</td><td>'+(who||'<span class="sub">nobody</span>')+'</td><td>'+(x.openInvites?x.openInvites+'<div class="sub">'+inv+'</div>':'0')+'</td><td>'+ago(x.startedAt||x.firstInvite)+'</td></tr>'}),'No active collaboration sessions or open invites.');
  renderConns();
}

function ulink(id,name){return'<a class="ulink" href="#/account/'+encodeURIComponent(id)+'" title="Open account summary">'+esc(name||'(no name)')+'</a>'}
function fmtBytes(b){b=Number(b)||0;if(b<1024)return b+' B';if(b<1048576)return(Math.round(b/102.4)/10)+' KB';if(b<1073741824)return(Math.round(b/104857.6)/10)+' MB';return(Math.round(b/107374182.4)/10)+' GB'}
function fmtWhen(t){return t?new Date(t).toLocaleString(undefined,{year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}):'—'}
function isoMs(v){var t=v?Date.parse(v):NaN;return isNaN(t)?null:t}
var acctId='',aData=null,aFilter='',aSeq=0;
async function fetchAccount(){
  if(!acctId){$('acct').innerHTML='<div class="card empty">No account selected.</div>';return}
  var seq=++aSeq;
  try{var d=await api('/users/'+encodeURIComponent(acctId)+'/summary');if(seq!==aSeq)return;aData=d;renderAccount()}
  catch(e){if(seq!==aSeq||e.message==='auth')return;
    $('acct').innerHTML='<div class="card empty bad">Could not load this account: '+esc(e.message==='HTTP 404'?'it no longer exists.':e.message)+'</div>'}
}
var ACTION_LABELS={login:'Password sign-ins',google_login:'Google sign-ins',login_failed:'Failed sign-ins',logout:'Sign-outs',token_refresh:'Session renewals',token_refresh_failed:'Refused renewals',register:'Registered',email_verified:'Email verified',new_device_challenge:'New-device checks sent',new_device_verified:'New devices verified',password_changed:'Password changed',password_reset_requested:'Password reset requested',password_reset:'Password reset',device_revoked:'Device removed',connect:'Joined a collaboration',disconnect:'Left a collaboration',suggestion_refused:'Suggestions refused',admin_revoke_sessions:'Signed out by an admin',admin_view_account:'Viewed by an admin',
  password_reset_failed:'Reset link refused',new_device_challenge_resend:'New-device code resent',account_deleted:'Account deleted',token_refresh_failed:'Refused renewals',refresh_rate_limited:'Renewal rate-limited',
  project_created:'Project created',project_renamed:'Project renamed',project_deleted:'Project deleted',script_created:'Script created',script_renamed:'Script renamed',script_deleted:'Script deleted',
  asset_uploaded:'File uploaded',asset_deleted:'File deleted',version_saved:'Version saved',version_restored:'Version restored',version_deleted:'Version deleted',admin_restore:'Restored by an admin'};
var CATS=[['all','All'],['files','Projects and scripts'],['password','Password'],['account','Sign-in and devices'],['collab','Collaboration'],['admin','Admin actions']];
function catOf(a){if(/^(project|script|asset|version)_/.test(a))return'files';if(a.indexOf('password')===0)return'password';if(a.indexOf('admin_')===0)return'admin';if(a==='connect'||a==='disconnect'||a==='suggestion_refused')return'collab';return'account'}
function isBad(e){var a=e.action;if(a.indexOf('failed')>=0||a.indexOf('refused')>=0||a.indexOf('limited')>=0||/_deleted$/.test(a))return true;try{var j=JSON.parse(e.detail||'null');return!!(j&&j.email_sent===false)}catch(x){return false}}
function parseDetail(raw){try{var j=JSON.parse(raw||'null');return j&&typeof j==='object'?j:{}}catch(x){return{}}}
function describeEvent(e){
  var j=parseDetail(e.detail),a=e.action,out=[];
  if(catOf(a)==='files'){
    var what=j.project?esc(j.project):'';
    if(j.script)what+=(what?' &rsaquo; ':'')+esc(j.script);
    if(j.file)what+=(what?' &rsaquo; ':'')+esc(j.file);
    out.push(what||'<span class="sub">'+esc(j.projectId||'')+'</span>');
    if(j.renamedFrom)out.push('<span class="sub">was &ldquo;'+esc(j.renamedFrom)+'&rdquo;</span>');
    if(j.scripts!=null&&a==='project_deleted')out.push('<span class="sub">with '+esc(j.scripts)+(j.scripts===1?' script':' scripts')+'</span>');
    if(j.message)out.push('<span class="sub">&ldquo;'+esc(j.message)+'&rdquo;</span>');
    if(j.version)out.push('<span class="sub">version '+esc(j.version)+'</span>');
    if(j.duplicatedFrom)out.push('<span class="tag">copy</span>');
    if(j.via)out.push('<span class="tag">'+esc(j.via)+'</span>');
    if(j.trash)out.push('<span class="tag">in trash</span>');
    if(j.sizeBytes)out.push('<span class="sub">'+fmtBytes(j.sizeBytes)+'</span>');
    return out.join(' ');
  }
  if(a==='password_reset_requested'){
    out.push(esc(j.email||''));
    if(j.reason==='user_not_found')out.push('<span class="sub">no account has this email; nothing sent</span>');
    else if(j.email_sent===true)out.push('<span class="pill connected">email sent</span>');
    else if(j.email_sent===false)out.push('<span class="pill bad">email NOT sent</span> <span class="sub">'+esc(j.email_error||'')+'</span>');
    else out.push('<span class="sub">sending not recorded (before this was logged)</span>');
    return out.join(' ');
  }
  if(a==='admin_restore')return'restored '+esc(j.kind||'')+' '+esc(j.script||j.project||'')+(j.restoredName?' as '+esc(j.restoredName):'')+' <span class="sub">by '+esc(j.by||'')+'</span>';
  if(a==='login_failed')return esc(j.email||'')+' <span class="sub">'+esc((j.reason||'').replace(/_/g,' '))+'</span>';
  if(a==='token_refresh_failed'&&j.reason)return esc(REASONS[j.reason]||j.reason);
  var rest={};Object.keys(j).forEach(function(k){if(k!=='device')rest[k]=j[k]});
  return esc(detailText(JSON.stringify(rest)));
}
function eventDevice(e){var j=parseDetail(e.detail);return j.device||''}
function eventRows(list){return list.map(function(e){
  return'<tr><td class="nowrap">'+esc(fmtWhen(e.at))+'<div class="sub">'+ago(e.at)+'</div></td><td class="'+(isBad(e)?'bad':'')+'">'+esc(ACTION_LABELS[e.action]||e.action)+'</td><td>'+describeEvent(e)+(e.document?'<div class="sub">'+esc(e.document)+'</div>':'')+'</td><td class="sub">'+esc(eventDevice(e))+'</td><td class="sub">'+esc(e.ip||'')+'</td></tr>'})}
var aCat='all',aQuery='';
function firstOf(list,actions){for(var i=0;i<list.length;i++)if(actions.indexOf(list[i].action)>=0)return list[i];return null}
function supportCard(d){
  var r=d.activity.recent,st=d.storage,rows=[];
  var when=function(e){return e?esc(fmtWhen(e.at))+' <span class="sub">('+ago(e.at)+')</span>':'<span class="sub">none recorded</span>'};
  var dev=function(e){var x=e&&eventDevice(e);return x?' <span class="sub">on '+esc(x)+'</span>':''};
  var reset=firstOf(r,['password_reset_requested']);
  var resetText=when(reset);
  if(reset){var j=parseDetail(reset.detail);resetText+=j.email_sent===true?' <span class="pill connected">email sent</span>':j.email_sent===false?' <span class="pill bad">email NOT sent</span> <span class="sub">'+esc(j.email_error||'')+'</span>':''}
  rows.push(['Last sign-in',when(firstOf(r,['login','google_login']))+dev(firstOf(r,['login','google_login']))]);
  rows.push(['Last failed sign-in',when(firstOf(r,['login_failed']))]);
  rows.push(['Last sign-out',when(firstOf(r,['logout']))+dev(firstOf(r,['logout']))]);
  rows.push(['Last refused renewal',when(firstOf(r,['token_refresh_failed']))]);
  rows.push(['Password reset requested',resetText]);
  rows.push(['Password reset completed',when(firstOf(r,['password_reset','password_changed']))]);
  var del=firstOf(r,['project_deleted','script_deleted']);
  rows.push(['Last deletion',del?when(del)+' &mdash; '+esc(ACTION_LABELS[del.action])+': '+describeEvent(del)+dev(del):when(null)]);
  var made=firstOf(r,['project_created','script_created']);
  rows.push(['Last created',made?when(made)+' &mdash; '+describeEvent(made):when(null)]);
  if(st.available)rows.push(['In the trash',(st.trash||[]).length?(st.trash.length+' item'+(st.trash.length===1?'':'s')+' <span class="sub">(restorable; see Projects and files)</span>'):'<span class="sub">nothing</span>']);
  return'<section><h2>Support summary</h2><div class="card facts">'+rows.map(function(x){return'<div><b>'+esc(x[0])+'</b> '+x[1]+'</div>'}).join('')+'</div></section>';
}
function renderAccountEvents(){
  var el=$('aevents');if(!el||!aData)return;
  var all=aData.activity.recent,q=aQuery.toLowerCase();
  var list=all.filter(function(e){return(aCat==='all'||catOf(e.action)===aCat)&&(!q||(String(ACTION_LABELS[e.action]||e.action)+' '+(e.detail||'')+' '+(e.ip||'')+' '+(e.document||'')).toLowerCase().indexOf(q)>=0)});
  var counts={};all.forEach(function(e){var c=catOf(e.action);counts[c]=(counts[c]||0)+1});
  $('achips').innerHTML=CATS.map(function(c){var n=c[0]==='all'?all.length:(counts[c[0]]||0);return'<button type="button" data-cat="'+c[0]+'" class="'+(aCat===c[0]?'on':'')+'">'+esc(c[1])+' '+n+'</button>'}).join('');
  el.innerHTML=table(['When','Event','What','Device','IP'],eventRows(list),all.length?'No events match.':'No events recorded.');
}
function dayChart(days){
  var W=600,H=76,n=days.length,max=Math.max.apply(null,[1].concat(days.map(function(d){return d.count}))),bw=W/n;
  var bars=days.map(function(d,i){var h=d.count?Math.max(2,d.count/max*(H-4)):0;
    return'<rect x="'+(i*bw+1).toFixed(1)+'" y="'+(H-h).toFixed(1)+'" width="'+(bw-2).toFixed(1)+'" height="'+h.toFixed(1)+'" rx="1.5" fill="var(--accent)"><title>'+esc(d.day)+': '+d.count+' events</title></rect>'}).join('');
  return'<svg class="days" viewBox="0 0 '+W+' '+H+'" preserveAspectRatio="none" role="img" aria-label="Account events per day over the last 30 days">'+bars+'</svg>'+
    '<div class="leg" style="justify-content:space-between"><span>'+esc(days[0].day)+'</span><span>busiest day '+max+' events</span><span>today</span></div>';
}
function detailText(raw){try{var j=JSON.parse(raw||'null');return j?Object.keys(j).map(function(k){return k+': '+j[k]}).join(', '):''}catch(x){return raw||''}}
function renderAccount(){
  var d=aData,u=d.user,a=d.activity,st=d.storage,co=d.collaboration,l30=a.last30Days,all=a.allTime;
  var n=function(o,k){return o[k]||0};
  var head='<div class="ahead"><div><h2>'+esc(u.name||'(no name)')+'</h2><div class="sub">'+esc(u.email)+' · id '+esc(u.id)+'</div></div><span class="pill '+u.status+'">'+esc(u.status)+'</span>'+
    (u.isAdmin?'<span class="tag">admin</span>':'')+(u.verified?'<span class="tag">verified</span>':'<span class="tag bad">not verified</span>')+(u.password?'<span class="tag">password</span>':'')+(u.google?'<span class="tag">Google</span>':'')+(u.twoFactor?'<span class="tag">2FA</span>':'')+
    '<span class="sp"></span><span class="sub">loaded '+new Date(d.generatedAt).toLocaleTimeString()+'</span><button id="arefresh">Refresh</button>'+
    (d.sessions.live?'<button class="danger" data-id="'+esc(u.id)+'" data-email="'+esc(u.email)+'">Sign out everywhere</button>':'')+'</div>';
  var signedInDevices=d.devices.filter(function(x){return x.signedIn}).length;
  var tiles='<div class="grid">'+
    tile('Registered',fmtDate(u.createdAt),u.createdAt?ago(u.createdAt).replace(' ago','')+' ago':'')+
    tile('Last active',a.lastEventAt?ago(a.lastEventAt):'never','last sign-in '+(a.lastLoginAt?ago(a.lastLoginAt):'—'))+
    tile('Sign-ins (30 days)',n(l30,'login')+n(l30,'google_login'),n(l30,'login_failed')+' failed · '+n(l30,'token_refresh')+' renewals',n(l30,'login_failed')>10?'warn':'')+
    tile('Devices',d.devices.length,signedInDevices+' signed in now · '+d.sessions.live+' live sessions')+
    (st.available?tile('Projects',st.totals.projects,st.totals.scripts+' scripts · '+st.totals.assets+' uploaded files')+
       tile('Storage',fmtBytes(st.totals.sizeBytes),st.totals.versions+' saved versions · '+st.totals.diskFiles+' files on disk')
      :tile('Projects','?','file storage unavailable','warn'))+
    tile('Projects and scripts (30 days)',n(l30,'project_created')+n(l30,'script_created')+' created',n(l30,'project_deleted')+n(l30,'script_deleted')+' deleted · '+(n(l30,'project_renamed')+n(l30,'script_renamed'))+' renamed · '+n(l30,'asset_uploaded')+(n(l30,'asset_uploaded')===1?' file':' files')+' uploaded')+
    tile('Collaboration',co.liveConnections.length?co.liveConnections.length+' live':co.sharedScripts.length,co.sharedScripts.length+' scripts shared · '+co.openInvites+' open invites · last joined '+(a.lastCollabAt?ago(a.lastCollabAt):'never'))+
    '</div>';
  var acts=Object.keys(Object.assign({},all,l30)).sort(function(x,y){return(n(all,y)+n(l30,y))-(n(all,x)+n(l30,x))});
  var activity='<section><h2>Activity, last 30 days</h2><div class="card">'+dayChart(a.daily)+'<div class="sub">Sign-ins, collaboration and account changes per day (session renewals left out). First recorded event '+fmtWhen(a.firstEventAt)+'.</div></div>'+
    '<div class="wrap" style="margin-top:10px">'+table(['Event','Last 30 days','All time'],acts.map(function(k){
      var bad=k.indexOf('failed')>=0||k.indexOf('refused')>=0;
      return'<tr><td class="'+(bad?'bad':'')+'">'+esc(ACTION_LABELS[k]||k)+' <span class="sub">'+esc(k)+'</span></td><td>'+n(l30,k)+'</td><td>'+(k==='login_failed'&&!all[k]?'<span class="sub">30-day only</span>':n(all,k))+'</td></tr>'}),'No recorded activity.')+'</div></section>';
  $('acct').innerHTML=head+supportCard(d)+tiles+activity+'<section><h2>Projects and files</h2><div id="astorage"></div></section>'+
    '<section><h2>Devices</h2><div class="wrap">'+table(['Device','Platform','Last IP','First seen','Last seen','Status'],d.devices.map(function(x){
      return'<tr><td>'+esc(x.name)+(x.trusted?' <span class="tag">trusted</span>':'')+'</td><td>'+esc(x.platform||'—')+'</td><td>'+esc(x.ip||'—')+'</td><td>'+fmtDate(x.firstSeen)+'</td><td>'+ago(x.lastSeen)+'</td><td>'+(x.signedIn?'<span class="pill connected">signed in</span>':'<span class="pill idle">signed out</span>')+'</td></tr>'}),'No devices recorded for this account.')+'</div></section>'+
    '<section><h2>Collaboration</h2><div id="acollab"></div></section>'+
    '<section><h2>Activity log</h2><div class="chips" id="achips"></div><div class="row"><input id="aq" type="search" placeholder="Search events (name, title, IP…)" aria-label="Search events" value="'+esc(aQuery)+'"></div><div class="wrap" id="aevents"></div>'+
    '<div class="sub" style="margin-top:4px">Latest 500 events, newest first. Session renewals and collaboration disconnects are counted above but not listed. Times are in your browser\'s time zone.</div></section>';
  $('arefresh').onclick=function(){fetchAccount()};
  var aq=$('aq');aq.oninput=function(){aQuery=aq.value;renderAccountEvents()};
  renderAccountStorage();renderAccountCollab();renderAccountEvents();
}
function scriptIndex(){var m={};var st=aData&&aData.storage;if(st&&st.available)st.projects.forEach(function(p){p.scripts.forEach(function(s){m[p.id+'|'+s.id]={project:p.name,script:s.title}});m[p.id+'|']={project:p.name}});return m}
function renderAccountCollab(){
  var co=aData.collaboration,idx=scriptIndex();
  var name=function(pid,sid){var k=idx[pid+'|'+sid],p=idx[pid+'|'];
    return k?esc(k.script)+'<div class="sub">'+esc(k.project)+'</div>':p?'<span class="sub">script '+esc(String(sid).slice(0,8))+'</span><div class="sub">'+esc(p.project)+'</div>':'<span class="sub">project '+esc(String(pid).slice(0,8))+' · script '+esc(String(sid).slice(0,8))+'</span>'};
  var live=co.liveConnections.length?'<div class="wrap" style="margin-bottom:10px">'+table(['In a session now','Role','IP','Since'],co.liveConnections.map(function(c){
    return'<tr><td>'+name(c.projectId,c.scriptId)+'</td><td>'+esc(c.role)+'</td><td>'+esc(c.ip)+'</td><td>'+ago(c.since)+'</td></tr>'}),'')+'</div>':'';
  var shared=table(['Script shared by this account','Invites','Roles','People invited','Last invite'],co.sharedScripts.map(function(x){
    var roles=Object.keys(x.roles).map(function(r){return x.roles[r]+' '+esc(r)}).join(', ');
    return'<tr><td>'+name(x.projectId,x.scriptId)+'</td><td>'+x.invites+(x.openInvites?'<div class="sub">'+x.openInvites+' still open</div>':'<div class="sub">none open</div>')+'</td><td>'+roles+'</td><td class="sub">'+x.people.map(esc).join(', ')+'</td><td>'+ago(x.lastAt)+'</td></tr>'}),'This account has not invited anyone.');
  var joined=co.documentsJoined.length?'<div class="wrap" style="margin-top:10px">'+table(['Documents joined','Times','Last joined'],co.documentsJoined.map(function(x){
    return'<tr><td class="sub">'+esc(x.document)+'</td><td>'+x.connections+'</td><td>'+ago(x.lastAt)+'</td></tr>'}),'')+'</div>':'';
  $('acollab').innerHTML=live+'<div class="wrap">'+shared+'</div>'+joined;
}
function trashHtml(st){
  var t=st.trash||[];
  if(!t.length)return st.trashRetentionDays===0?'<div class="sub" style="margin-bottom:8px">Trash is turned off on this server (TRASH_RETENTION_DAYS=0): deletions are permanent.</div>':'';
  return'<h4 style="margin:0 0 6px;font-size:12px;color:var(--mute);text-transform:uppercase;letter-spacing:.04em">Recently deleted &mdash; kept '+esc(st.trashRetentionDays)+' days, then removed for good</h4><div class="wrap" style="margin-bottom:12px">'+
    table(['What','Name','In project','Deleted','Removed for good','Size',''],t.map(function(x){
      var name=x.kind==='script'?x.scriptTitle:x.projectName;
      return'<tr><td>'+esc(x.kind==='project'?'Project':x.kind==='script'?'Script':'?')+'</td><td><b>'+esc(name||'(unknown)')+'</b>'+(x.kind==='project'&&x.scriptCount!=null?'<div class="sub">'+esc(x.scriptCount)+(x.scriptCount===1?' script':' scripts')+'</div>':'')+(x.error?' <span class="tag bad">'+esc(x.error)+'</span>':'')+'</td><td class="sub">'+(x.kind==='script'?esc(x.projectName||x.projectId):'&mdash;')+'</td>'+
        '<td class="nowrap">'+esc(fmtWhen(isoMs(x.deletedAt)))+'<div class="sub">'+ago(isoMs(x.deletedAt))+'</div></td><td class="nowrap">'+fmtDate(isoMs(x.expiresAt))+'</td><td>'+fmtBytes(x.sizeBytes)+'</td>'+
        '<td>'+(x.error?'':'<button data-restore="'+esc(x.id)+'" data-name="'+esc(name||'')+'" data-kind="'+esc(x.kind)+'">Restore</button>')+'</td></tr>'}),'')+'</div>';
}
function renderAccountStorage(){
  var st=aData.storage,el=$('astorage');
  if(!st.available){el.innerHTML='<div class="card note"><b class="warn">File storage could not be reached.</b><div class="sub" style="margin-top:4px">'+esc(st.error)+'</div>'+
    '<div class="sub" style="margin-top:6px">The collab server asks the Python backend at BACKEND_URL (tried: '+esc((st.tried||[]).join(', ')||'none')+'). Both servers must share the same JWT secret. Accounts that only use the desktop or mobile apps keep their files on their own devices and have nothing stored here.</div></div>';return}
  if(!st.projects.length){el.innerHTML=trashHtml(st)+'<div class="card empty">'+(st.exists?'This account has no projects stored on the server.':'Nothing stored on the server for this account. Desktop and mobile apps keep files on the device; only the web app saves here.')+'</div>';return}
  var q=aFilter.toLowerCase(),match=function(t){return!q||String(t||'').toLowerCase().indexOf(q)>=0};
  var list=st.projects.map(function(p){
    var pm=match(p.name)||match(p.id),scripts=pm?p.scripts:p.scripts.filter(function(s){return match(s.title)||match(s.author)}),assets=pm?p.assets:p.assets.filter(function(x){return match(x.name)});
    return(pm||scripts.length||assets.length)?{p:p,scripts:scripts,assets:assets}:null}).filter(Boolean);
  var body=list.map(function(r){var p=r.p,open=!!q||st.projects.length===1;
    var v=p.versions||{count:0};
    return'<details class="proj"'+(open?' open':'')+'><summary><b>'+esc(p.name)+(p.deviceSync?' <span class="tag">device sync</span>':'')+(p.pinned?' <span class="tag">pinned</span>':'')+(p.metadataError?' <span class="tag bad">project.json unreadable</span>':'')+'</b>'+
      '<span class="sub">'+p.scripts.length+' scripts</span><span class="sub">'+p.assets.length+' files</span><span class="sub">'+p.notes+' notes</span><span class="sub">'+v.count+(v.capped?'+':'')+' versions</span><span class="sub">'+fmtBytes(p.sizeBytes)+'</span><span class="sub" title="'+esc(fmtWhen(isoMs(p.lastModified)))+'">changed '+ago(isoMs(p.lastModified))+'</span></summary><div class="inner">'+
      '<div class="sub">id '+esc(p.id)+' · created '+fmtDate(isoMs(p.createdAt))+' · last version '+(v.last?fmtWhen(isoMs(v.last)):'none')+(p.truncated?' · <span class="warn">list cut short (very large project)</span>':'')+'</div>'+
      '<h4>Scripts</h4><div class="wrap">'+table(['Title','Author','Pages','Size','Created','Last saved'],r.scripts.map(function(s){
        return'<tr><td>'+esc(s.title||'(unreadable)')+(s.error?' <span class="tag bad">'+esc(s.error)+'</span>':'')+'<div class="sub">'+esc(s.id)+'</div></td><td>'+esc(s.author||'—')+'</td><td>'+(s.pageCount||'—')+'</td><td>'+fmtBytes(s.sizeBytes)+'</td><td>'+fmtDate(isoMs(s.createdAt))+'</td><td title="'+esc(fmtWhen(isoMs(s.updatedAt)))+'">'+ago(isoMs(s.updatedAt))+'</td></tr>'}),'No scripts.')+'</div>'+
      (r.assets.length?'<h4>Uploaded files</h4><div class="wrap">'+table(['Name','Type','Size','Uploaded'],r.assets.map(function(x){
        return'<tr><td>'+esc(x.name)+'</td><td class="sub">'+esc(x.mimeType||'—')+'</td><td>'+fmtBytes(x.sizeBytes)+'</td><td>'+fmtDate(isoMs(x.createdAt))+'</td></tr>'}),'')+'</div>':'')+
      '</div></details>'}).join('');
  el.innerHTML=trashHtml(st)+'<div class="row"><input id="afilter" type="search" placeholder="Filter projects and files" aria-label="Filter projects and files" value="'+esc(aFilter)+'"><span class="sub">'+list.length+' of '+st.projects.length+' projects'+(st.truncated?' (first '+st.projects.length+' shown)':'')+' · titles, sizes and dates only; script text is never sent</span></div>'+
    (body||'<div class="card empty">Nothing matches that filter.</div>');
  var f=$('afilter');f.oninput=function(){aFilter=f.value;var pos=f.selectionStart;renderAccountStorage();var g=$('afilter');g.focus();try{g.setSelectionRange(pos,pos)}catch(e){}};
}
document.addEventListener('click',async function(e){
  var c=e.target.closest&&e.target.closest('button[data-cat]');
  if(c){aCat=c.dataset.cat;renderAccountEvents();return}
  var b=e.target.closest&&e.target.closest('button[data-restore]');if(!b)return;
  if(!confirm('Restore the '+b.dataset.kind+' "'+b.dataset.name+'" into this account? It reappears where it was deleted from'+(b.dataset.kind==='project'?'; if a project with the same id exists again, it comes back beside it, named "… (restored)".':'.')))return;
  b.disabled=true;b.textContent='Restoring…';
  try{var rr=await api('/users/'+encodeURIComponent(acctId)+'/trash/'+encodeURIComponent(b.dataset.restore)+'/restore',{method:'POST'});
    var rs=(rr&&rr.restored)||{};
    if(rs.renamed)alert('A project with the id "'+(rs.projectId||'')+'" exists again, so this one was restored beside it as "'+(rs.restoredProjectName||'')+'" (id '+(rs.restoredProjectId||'')+').');
    fetchAccount()}
  catch(err){b.disabled=false;b.textContent='Restore';if(err.message!=='auth')alert('Could not restore: '+(err.detail||err.message))}
});
async function lookup(ev){
  ev.preventDefault();var q=$('lq').value.trim(),el=$('lresult');if(!q)return;
  el.innerHTML='<div class="card empty">Looking up…</div>';
  try{var r=await api('/lookup?email='+encodeURIComponent(q));
    var head=r.account?'<div class="card" style="margin-bottom:8px">An account has this email: '+ulink(r.account.id,r.account.name)+' <span class="sub">registered '+fmtDate(r.account.createdAt)+'</span></div>'
      :'<div class="card note" style="margin-bottom:8px"><b>No account has this email now.</b> <span class="sub">If an account was deleted it shows below as &ldquo;Account deleted&rdquo;.</span></div>';
    el.innerHTML=head+'<div class="wrap">'+table(['When','Event','What','Device','IP'],eventRows(r.events),'Nothing logged for this email in the last 90 days.')+'</div>'}
  catch(e){if(e.message!=='auth')el.innerHTML='<div class="card empty bad">Lookup failed: '+esc(e.detail||e.message)+'</div>'}
}
function route(){
  var h=location.hash;view=h.indexOf('#/account/')===0?'account':h.indexOf('#/users')===0?'users':h.indexOf('#/collab')===0?'collab':h==='#/plugins'?'plugins':'overview';
  $('v-overview').hidden=view!=='overview';$('v-users').hidden=view!=='users';$('v-collab').hidden=view!=='collab';$('v-account').hidden=view!=='account';
  $('v-plugins').hidden=view!=='plugins';
  window.scrollTo(0,0);
  if(view==='account'){var id='';try{id=decodeURIComponent(h.slice('#/account/'.length))}catch(e){}acctId=id;aData=null;aFilter='';aCat='all';aQuery='';$('acct').innerHTML='<div class="card empty">Loading account…</div>';fetchAccount()}
  else if(view==='users')fetchUsers();else if(view==='plugins')fetchPlugins();else if(data&&view==='collab')renderCollabPage();
}
function pluginChoice(v){return v===true?'true':v===false?'false':'default'}
function pluginOwnDefault(p){
  return p.manifestDefault===true?'on':p.manifestDefault===false?'off':'none set';
}
function pluginInEffect(p){
  var v=p.defaultEnabled;
  return v===true?'On unless the writer turns it off':v===false?'Off unless the writer turns it on':'Left to the add-on: a plain add-on starts on, one that asks first starts off';
}
function pluginRow(p){
  var choice=pluginChoice('adminDefault' in p?p.adminDefault:p.defaultEnabled);
  function opt(v,label){return '<option value="'+v+'"'+(choice===v?' selected':'')+'>'+esc(label)+'</option>'}
  return '<tr><td><b>'+esc(p.name)+'</b><div class="sub">'+esc(p.id)+'</div></td><td>'+esc(p.version)+'</td><td>'+
    '<select aria-label="Default for '+esc(p.name)+'" data-plugin="'+esc(p.id)+'" data-current="'+choice+'">'+
    opt('true','Enabled')+opt('false','Disabled')+opt('default','Add-on\u2019s own default ('+pluginOwnDefault(p)+')')+'</select>'+
    '<div class="sub" data-effect="'+esc(p.id)+'">'+esc(pluginInEffect(p))+'</div></td></tr>';
}
async function fetchPlugins(){
  var el=$('plugins'),status=$('plugins-status');
  el.innerHTML='';status.textContent='Loading add-ons…';
  try {
    var plugins=await api('/plugins');
    if(!Array.isArray(plugins))throw new Error('the backend did not send a list of add-ons');
    el.innerHTML=table(['Add-on','Version','Default'],plugins.map(pluginRow),'No web add-ons are deployed.');
    status.textContent='';
  } catch(e){if(e.message!=='auth')status.textContent='Could not load add-ons. '+(e.detail||e.message)}
}
$('plugins').addEventListener('change',async function(e){
  var select=e.target, id=select.dataset&&select.dataset.plugin, status=$('plugins-status');
  if(!id)return;
  var value=select.value==='true'?true:select.value==='false'?false:null;
  select.disabled=true;status.textContent='';
  try {
    var saved=await api('/plugins/'+encodeURIComponent(id),{method:'POST',body:{defaultEnabled:value}});
    select.value=select.dataset.current=pluginChoice(saved&&saved.adminDefault!==undefined?saved.adminDefault:value);
    var effect=document.querySelector('[data-effect="'+CSS.escape(id)+'"]');
    if(effect&&saved&&'defaultEnabled' in saved)effect.textContent=pluginInEffect(saved);
    status.textContent=value===null?'Default cleared: the add-on\u2019s own default applies.':'Default saved.';
  } catch(e){
    select.value=select.dataset.current;
    if(e.message!=='auth')status.textContent='Could not save the default. '+(e.detail||e.message);
  } finally {select.disabled=false}
});
window.addEventListener('hashchange',route);
async function refresh(){
  try{var r=await Promise.all([api('/dashboard'),api('/history')]);data=r[0];hist=r[1];
    renderTiles();renderUsage();renderComps();renderDb();renderCharts();renderAuth();renderUsers();renderEvents();if(view==='collab')renderCollabPage();if(view==='users')fetchUsers()}
  catch(e){if(e.message!=='auth')$('stamp').textContent='update failed: '+e.message}
}
async function start(){
  show(false);
  try{var me=await api('/me');$('who').textContent=me.email}catch(e){return}
  route();await refresh();clearInterval(timer);timer=setInterval(function(){if(!document.hidden)refresh()},5000);
}
$('lform').onsubmit=lookup;
if(auth&&auth.accessToken)start();else show(true);
})();
</script></body></html>`;
