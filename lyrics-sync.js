(() => {
  const SUPABASE_URL="https://bftgnubawqwvpbqkldpm.supabase.co";
  const SUPABASE_KEY="sb_publishable_Uoky_Y8iSnzCu0wOa5_y-w_McGOJcJ4";
  const db=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
  const $=s=>document.querySelector(s),esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const login=$("#login-view"),workspace=$("#workspace"),loginStatus=$("#login-status"),audio=$("#master-audio");
  let user=null,releases=[],tracks=[],activeTrack=null,activeRelease=null,lines=[],dirty=false;
  const say=(el,msg,bad=false)=>{el.textContent=msg;el.style.color=bad?"#9b3d32":"#666";};
  const fmt=t=>{const n=Math.max(0,Number(t)||0),m=Math.floor(n/60),s=(n%60).toFixed(2).padStart(5,"0");return m+":"+s;};
  const normalise=raw=>(Array.isArray(raw)?raw:Array.isArray(raw?.rules)?raw.rules:Array.isArray(raw?.lines)?raw.lines:[]).map(x=>typeof x==="string"?{time:null,text:x}:{time:x?.time!==null&&x?.time!==undefined&&Number.isFinite(Number(x.time))?Number(x.time):null,text:String(x?.text??x?.lyric??"")}).filter(x=>x.text.trim());
  function parseFile(file,raw){
    const ext=file.name.split(".").pop().toLowerCase(),out=[];
    if(ext==="lrc"){
      for(const row of raw.replace(/^\uFEFF/,"").split(/\r?\n/)){
        if(/^\[(ar|ti|al|by|re|ve|length|offset):/i.test(row.trim()))continue;
        const matches=[...row.matchAll(/\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g)];
        const text=row.replace(/(?:\[\d{1,2}:\d{2}(?:\.\d{1,3})?\])+\s*/g,"").trim();
        if(text)matches.length?matches.forEach(m=>out.push({time:Number(m[1])*60+Number(m[2])+Number(m[3]||0)/Math.pow(10,(m[3]||"").length||1),text})):out.push({time:null,text});
      }
    }else if(ext==="srt"){
      raw.replace(/\r/g,"").split(/\n\s*\n/).forEach(block=>{
        const m=block.match(/(\d{2}):(\d{2}):(\d{2})[,.](\d{3})\s*-->[^\n]*\n([\s\S]*)/);
        if(m){const text=m[5].replace(/<[^>]+>/g," ").replace(/\s*\n\s*/g," ").trim();if(text)out.push({time:Number(m[1])*3600+Number(m[2])*60+Number(m[3])+Number(m[4])/1000,text});}
      });
    }else raw.replace(/^\uFEFF/,"").split(/\r?\n/).map(x=>x.trim()).filter(Boolean).forEach(text=>out.push({time:null,text}));
    return out;
  }
  function nextUnsynced(){return lines.findIndex(x=>x.time===null||!Number.isFinite(x.time));}
  function renderLines(){
    const root=$("#lyrics-lines");
    if(!lines.length){root.innerHTML='<p class="muted">Import a lyrics file or add your first line.</p>';return;}
    root.innerHTML=lines.map((line,i)=>'<div class="lyric-row '+(i===nextUnsynced()?"next-line":"")+'" data-index="'+i+'"><span class="lyric-number">'+String(i+1).padStart(2,"0")+'</span><input class="lyric-text" aria-label="Lyric line '+(i+1)+'" value="'+esc(line.text)+'"><span class="lyric-time">'+(line.time===null?"Not synced":fmt(line.time))+'</span><button class="stamp-line" type="button" data-stamp="'+i+'">Stamp</button><button class="remove-line" type="button" data-remove="'+i+'" aria-label="Remove line">×</button></div>').join("");
    root.querySelectorAll(".lyric-text").forEach(input=>input.addEventListener("input",()=>{const i=Number(input.closest("[data-index]").dataset.index);lines[i].text=input.value;dirty=true;setDirtyState();}));
    root.querySelectorAll("[data-stamp]").forEach(button=>button.addEventListener("click",()=>stampLine(Number(button.dataset.stamp))));
    root.querySelectorAll("[data-remove]").forEach(button=>button.addEventListener("click",()=>{lines.splice(Number(button.dataset.remove),1);dirty=true;renderLines();setDirtyState();}));
  }
  function setDirtyState(){const state=$("#sync-state");if(!state)return;const draftAt=activeTrack?.lyrics_draft_updated_at?new Date(activeTrack.lyrics_draft_updated_at).getTime():0,syncedAt=activeTrack?.lyrics_synced_at?new Date(activeTrack.lyrics_synced_at).getTime():0;state.textContent=dirty?"Unsaved changes":draftAt>syncedAt?"Draft saved":syncedAt?"Synced to Clear":"Draft";}
  function stampLine(index){
    if(!activeTrack||index<0||index>=lines.length)return;
    const time=Number(audio.currentTime)||0;lines[index].time=time;dirty=true;
    const row=$("#lyrics-lines").querySelector('[data-index="'+index+'"]');
    if(row){row.querySelector(".lyric-time").textContent=fmt(time);row.classList.remove("next-line");}
    const next=nextUnsynced();if(next>=0)$("#lyrics-lines").querySelector('[data-index="'+next+'"]')?.classList.add("next-line");
    say($("#editor-status"),"Line "+(index+1)+" stamped at "+fmt(time)+". Press Spacebar for the next line.");
    setDirtyState();
  }
  function stampNext(){const i=nextUnsynced();if(i<0){say($("#editor-status"),"Every lyric line has a timestamp.");return;}stampLine(i);}
  async function checkSession(){
    const {data:{session}}=await db.auth.getSession();
    if(!session){login.hidden=false;workspace.hidden=true;return;}
    const {data:allowed,error}=await db.rpc("oco_is_employee");
    if(error||!allowed){await db.auth.signOut();login.hidden=false;workspace.hidden=true;say(loginStatus,"This account does not have active Hrmnx employee access.",true);return;}
    user=session.user;login.hidden=true;workspace.hidden=false;$("#signout").hidden=false;$("#user-label").textContent=user.email||"Hrmnx employee";
    await loadReleases();
  }
  async function loadReleases(){
    const select=$("#release-select");select.innerHTML='<option value="">Loading releases…</option>';
    const {data,error}=await db.from("oco_releases").select("id,title,release_type,artist_id,artist:artists!oco_releases_artist_id_fkey(name)").eq("status","distributed").order("distributed_at",{ascending:false});
    if(error){select.innerHTML='<option value="">Could not load releases</option>';say($("#editor-status"),error.message,true);return;}
    releases=data||[];
    select.innerHTML='<option value="">Choose a release</option>'+releases.map(r=>'<option value="'+r.id+'">'+esc(r.artist?.name||"Artist")+" · "+esc(r.title)+'</option>').join("");
    const wanted=new URLSearchParams(location.search).get("release");
    if(wanted&&releases.some(r=>r.id===wanted)){select.value=wanted;await loadTracks(wanted);if(tracks[0])await openTrack(tracks[0]);}
  }
  async function loadTracks(releaseId){
    if(dirty&&!confirm("Discard the unsaved lyric timing changes?")){$("#release-select").value=activeRelease?.id||"";return;}
    activeRelease=releases.find(r=>r.id===releaseId)||null;activeTrack=null;lines=[];dirty=false;audio.pause();audio.removeAttribute("src");audio.load();
    $("#editor").hidden=true;$("#editor-empty").hidden=false;
    const root=$("#track-list");root.innerHTML='<p class="muted">Loading tracks…</p>';
    const {data,error}=await db.from("oco_release_tracks").select("id,release_id,title,track_number,master_path,duration_seconds,lyrics_draft,synced_lyrics,lyrics_synced_at,lyrics_draft_updated_at").eq("release_id",releaseId).order("track_number");
    if(error){root.textContent="Could not load tracks: "+error.message;return;}
    tracks=data||[];
    if(!tracks.length){root.innerHTML='<p class="muted">This release has no tracks.</p>';return;}
    root.innerHTML=tracks.map(t=>'<button class="track-choice" type="button" data-track="'+t.id+'"><span><strong>'+String(t.track_number).padStart(2,"0")+' · '+esc(t.title)+'</strong><small>'+(t.lyrics_synced_at?"Synced to Clear":t.lyrics_draft_updated_at?"Draft saved":"No lyrics yet")+'</small></span><span>↗</span></button>').join("");
    root.querySelectorAll("[data-track]").forEach(button=>button.addEventListener("click",()=>openTrack(tracks.find(t=>t.id===button.dataset.track))));
  }
  async function openTrack(track){
    if(!track)return;
    if(dirty&&!confirm("Discard the unsaved lyric timing changes?"))return;
    activeTrack=track;lines=normalise(track.lyrics_draft?.length?track.lyrics_draft:track.synced_lyrics);dirty=false;
    $("#editor-empty").hidden=true;$("#editor").hidden=false;$("#track-title").textContent=track.title;$("#track-artist").textContent=activeRelease?.artist?.name||"Hrmnx Artist";$("#release-label").textContent=(activeRelease?.title||"Release").toUpperCase();setDirtyState();
    say($("#editor-status"),"Play the master, then press Spacebar at the start of each line.");
    renderLines();
    const {data,error}=await db.storage.from("oco-release-assets").createSignedUrl(track.master_path,3600);
    if(error){say($("#editor-status"),"Could not open master audio: "+error.message,true);return;}
    audio.src=data.signedUrl;audio.load();
    document.querySelectorAll(".track-choice").forEach(b=>b.classList.toggle("active",b.dataset.track===track.id));
  }
  async function saveDraft(showMessage=true){
    if(!activeTrack)return false;
    const payload=lines.filter(x=>x.text.trim()).map(x=>({time:Number.isFinite(x.time)?x.time:null,text:x.text.trim()}));
    const {error}=await db.from("oco_release_tracks").update({lyrics_draft:payload,lyrics_draft_updated_at:new Date().toISOString()}).eq("id",activeTrack.id);
    if(error){say($("#editor-status"),"Could not save draft: "+error.message,true);return false;}
    activeTrack.lyrics_draft=payload;activeTrack.lyrics_draft_updated_at=new Date().toISOString();lines=payload;dirty=false;renderLines();setDirtyState();
    if(showMessage)say($("#editor-status"),"Lyrics draft saved. It has not been published to Clear.");
    return true;
  }
  async function syncToClear(){
    if(!activeTrack)return;
    const payload=lines.filter(x=>x.text.trim()).map(x=>({time:Number.isFinite(x.time)?x.time:null,text:x.text.trim()}));
    if(!payload.length){say($("#editor-status"),"Import or enter lyrics before syncing.",true);return;}
    if(payload.some(x=>x.time===null)){say($("#editor-status"),"Some lines still need timestamps. Play the song and use Spacebar to sync each remaining line.",true);return;}
    const ordered=payload.slice().sort((a,b)=>a.time-b.time),now=new Date().toISOString();
    const {error}=await db.from("oco_release_tracks").update({lyrics_draft:ordered,lyrics_draft_updated_at:now,synced_lyrics:ordered,lyrics_source:"oco",lyrics_updated_at:now,lyrics_synced_at:now}).eq("id",activeTrack.id);
    if(error){say($("#editor-status"),"Could not sync lyrics to Clear: "+error.message,true);return;}
    activeTrack.lyrics_draft=ordered;activeTrack.synced_lyrics=ordered;activeTrack.lyrics_draft_updated_at=now;activeTrack.lyrics_synced_at=now;lines=ordered;dirty=false;renderLines();$("#sync-state").textContent="Synced to Clear";
    await db.from("oco_distribution_events").insert({release_id:activeTrack.release_id,event_type:"lyrics_updated",actor_id:user.id,details:{track_id:activeTrack.id,line_count:ordered.length,destination:"Clear"}});
    say($("#editor-status"),"Lyrics are synced to Clear. The Clear catalogue will now show these timed lines.");
    const choice=document.querySelector('[data-track="'+activeTrack.id+'"] small');if(choice)choice.textContent="Synced to Clear";
  }
  $("#release-select").addEventListener("change",e=>{if(e.target.value)loadTracks(e.target.value);else{activeRelease=null;tracks=[];$("#track-list").innerHTML="";$("#editor").hidden=true;$("#editor-empty").hidden=false;}});
  $("#lyrics-file").addEventListener("change",async e=>{const file=e.target.files?.[0];if(!file)return;try{if(!/\.(lrc|txt|srt)$/i.test(file.name))throw new Error("Choose an .LRC, .TXT or .SRT file.");lines=parseFile(file,await file.text());dirty=true;renderLines();setDirtyState();say($("#editor-status"),"Imported "+lines.length+" lines. Save the draft, then time each line with Spacebar.");}catch(error){say($("#editor-status"),error.message,true);}e.target.value="";});
  $("#add-line").addEventListener("click",()=>{lines.push({time:null,text:""});dirty=true;renderLines();setDirtyState();const inputs=$("#lyrics-lines").querySelectorAll(".lyric-text");inputs[inputs.length-1]?.focus();});
  $("#stamp-next").addEventListener("click",stampNext);
  $("#save-draft").addEventListener("click",()=>saveDraft());
  $("#sync-clear").addEventListener("click",syncToClear);
  audio.addEventListener("timeupdate",()=>$("#audio-time").textContent=fmt(audio.currentTime));
  audio.addEventListener("loadedmetadata",()=>$("#audio-time").textContent=fmt(audio.currentTime));
  document.addEventListener("keydown",event=>{
    if(event.code!=="Space"||!activeTrack)return;
    const target=event.target,tag=target?.tagName?.toLowerCase();
    if(["input","textarea","select","button"].includes(tag)||target?.isContentEditable)return;
    event.preventDefault();stampNext();
  });
  $("#login-form").addEventListener("submit",async e=>{e.preventDefault();say(loginStatus,"Signing in…");const {data,error}=await db.auth.signInWithPassword({email:$("#email").value.trim(),password:$("#password").value});if(error){say(loginStatus,error.message,true);return;}const {data:allowed,error:checkError}=await db.rpc("oco_is_employee");if(checkError||!allowed){await db.auth.signOut();say(loginStatus,"This account does not have active Hrmnx employee access.",true);return;}user=data.user;await checkSession();});
  $("#signout").addEventListener("click",async()=>{await db.auth.signOut();location.reload();});
  checkSession();
})();