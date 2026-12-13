(() => {
  const SUPABASE_URL = "https://bftgnubawqwvpbqkldpm.supabase.co";
  const SUPABASE_KEY = "sb_publishable_Uoky_Y8iSnzCu0wOa5_y-w_McGOJcJ4";
  const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
  const $ = (s,root=document) => root.querySelector(s);
  const loginView=$("#login-view"), workspace=$("#workspace"), loginStatus=$("#login-status"), createStatus=$("#create-status");
  const trackList=$("#track-list"), trackTemplate=$("#track-template");
  let currentUser=null, artists=[];
  const escapeHtml = v => String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const say=(el,msg,bad=false)=>{el.textContent=msg;el.style.color=bad?"#9b3d32":"#666";};
  function addTrack(){
    const node=trackTemplate.content.firstElementChild.cloneNode(true);
    node.querySelector(".remove-track").addEventListener("click",()=>{node.remove();renumberTracks();});
    trackList.append(node);renumberTracks();
  }
  function renumberTracks(){trackList.querySelectorAll(".track-card").forEach((el,i)=>el.querySelector(".track-index").textContent="TRACK "+String(i+1).padStart(2,"0"));}
  function showWorkspace(user){
    currentUser=user;loginView.hidden=true;workspace.hidden=false;$("#signout").hidden=false;
    $("#user-label").textContent=user.email||"Hrmnx employee";
    loadArtists();loadReleases();
  }
  async function checkSession(){
    const {data:{session}}=await db.auth.getSession();
    if(!session){loginView.hidden=false;workspace.hidden=true;return;}
    const {data:allowed,error}=await db.rpc("oco_is_employee");
    if(error||!allowed){await db.auth.signOut();loginView.hidden=false;workspace.hidden=true;say(loginStatus,"This account does not have active Hrmnx employee access.",true);return;}
    showWorkspace(session.user);
  }
  async function loadArtists(){
    const {data,error}=await db.from("artists").select("id,artist_name:name,slug").eq("is_in_home_artist",true).eq("in_home_is_active",true).order("artist_name");
    if(error){say(createStatus,error.message,true);return;}
    artists=data||[];
    $("#artist").innerHTML='<option value="">Choose artist</option>'+artists.map(a=>'<option value="'+a.id+'">'+escapeHtml(a.artist_name)+'</option>').join("");
  }
  async function loadReleases(){
    const box=$("#release-list");box.innerHTML='<p class="muted">Loading releases…</p>';
    const {data,error}=await db.from("oco_releases").select("id,title,release_type,release_date,status,created_at,artist:artists!oco_releases_artist_id_fkey(name)").order("created_at",{ascending:false});
    if(error){box.innerHTML='<p class="muted">Could not load releases: '+escapeHtml(error.message)+'</p>';return;}
    if(!data?.length){box.innerHTML='<p class="muted">No OCO releases yet. Your prepared releases will appear here.</p>';return;}
    box.innerHTML="";
    for(const release of data){
      const {data:tracks}=await db.from("oco_release_tracks").select("id,release_id,title,track_number,synced_lyrics,lyrics_draft,lyrics_source,lyrics_updated_at,lyrics_synced_at,lyrics_draft_updated_at").eq("release_id",release.id).order("track_number");
      const item=document.createElement("article");item.className="release-item";
      item.innerHTML='<div class="release-top"><div><h3>'+escapeHtml(release.title)+'</h3><div class="release-meta">'+escapeHtml(release.artist?.name||"In-Home Artist")+' · '+escapeHtml(release.release_type.toUpperCase())+' · '+(tracks?.length||0)+' track(s)<br>'+escapeHtml(release.release_date||"Date not set")+'</div></div><span class="status-pill">'+escapeHtml(release.status.toUpperCase())+'</span></div><div class="release-actions"></div><div class="track-editors"></div>';
      const actions=item.querySelector(".release-actions");
      if(release.status==="ready") {const b=document.createElement("button");b.className="publish";b.textContent="Distribute to Clear";b.addEventListener("click",()=>distribute(release));actions.append(b);}
      if(release.status==="distributed"){const b=document.createElement("button");b.textContent="Withdraw from Clear";b.addEventListener("click",()=>withdraw(release));actions.append(b);}
      const editors=item.querySelector(".track-editors");
      (tracks||[]).forEach(track=>{
        const details=document.createElement("details");details.className="track-editor";
        const draft=Array.isArray(track.lyrics_draft)?track.lyrics_draft:(track.synced_lyrics||[]);
        const lyricState=track.lyrics_synced_at?"Synced to Clear":(track.lyrics_draft_updated_at?"Draft saved":"No lyrics yet");
        details.innerHTML='<summary>Lyrics · '+escapeHtml(track.title)+' · '+escapeHtml(lyricState)+'</summary><textarea aria-label="Lyrics JSON draft">'+escapeHtml(JSON.stringify(draft,null,2))+'</textarea><div class="lyrics-actions"><button class="save-lyrics" type="button">Save lyrics draft</button><button class="sync-lyrics" type="button" '+(release.status==="distributed"?"":"disabled")+'>'+(release.status==="distributed"?"Sync to Clear":"Available after distribution")+'</button><span class="lyrics-status" role="status"></span></div>';
        details.querySelector(".save-lyrics").addEventListener("click",()=>saveLyrics(track,details));
        details.querySelector(".sync-lyrics").addEventListener("click",()=>syncLyrics(track,details,release));
        editors.append(details);
      });
      box.append(item);
    }
  }
  function parseLyrics(details){
    let lyrics;
    try{lyrics=JSON.parse(details.querySelector("textarea").value||"[]");if(!Array.isArray(lyrics))throw new Error("Lyrics must be a JSON array.");}
    catch(e){throw e;}
    return lyrics;
  }
  async function saveLyrics(track,details){
    const status=details.querySelector(".lyrics-status");
    let lyrics;try{lyrics=parseLyrics(details);}catch(e){say(status,"Please check the lyrics JSON: "+e.message,true);return;}
    const now=new Date().toISOString();
    const {error}=await db.from("oco_release_tracks").update({lyrics_draft:lyrics,lyrics_draft_updated_at:now}).eq("id",track.id);
    if(error){say(status,"Could not save lyrics draft: "+error.message,true);return;}
    track.lyrics_draft=lyrics;track.lyrics_draft_updated_at=now;
    await db.from("oco_distribution_events").insert({release_id:track.release_id,event_type:"lyrics_draft_saved",actor_id:currentUser.id,details:{track_id:track.id,line_count:lyrics.length}});
    say(status,"Draft saved. It has not been sent to Clear.");
    const summary=details.querySelector("summary");summary.textContent="Lyrics · "+track.title+" · Draft saved";
  }
  async function syncLyrics(track,details,release){
    const status=details.querySelector(".lyrics-status");
    if(release.status!=="distributed"){say(status,"Distribute this release before syncing lyrics.",true);return;}
    let current;try{current=parseLyrics(details);}catch(e){say(status,"Please check the lyrics JSON: "+e.message,true);return;}
    if(JSON.stringify(current)!==JSON.stringify(track.lyrics_draft||[])){say(status,"Save the lyrics draft first, then sync it to Clear.",true);return;}
    const now=new Date().toISOString();
    const {error}=await db.from("oco_release_tracks").update({synced_lyrics:track.lyrics_draft||[],lyrics_source:"oco",lyrics_updated_at:now,lyrics_synced_at:now}).eq("id",track.id);
    if(error){say(status,"Could not sync lyrics: "+error.message,true);return;}
    await db.from("oco_distribution_events").insert({release_id:track.release_id,event_type:"lyrics_synced_to_clear",actor_id:currentUser.id,details:{track_id:track.id,line_count:(track.lyrics_draft||[]).length}});
    say(status,"Lyrics synced to Clear.");
    details.querySelector("summary").textContent="Lyrics · "+track.title+" · Synced to Clear";
  }
  async function distribute(release){
    const {data:tracks,error}=await db.from("oco_release_tracks").select("id,master_path").eq("release_id",release.id);
    if(error||!tracks?.length||tracks.some(t=>!t.master_path)){alert("Every track needs a finished master before distribution.");return;}
    if(!confirm('Distribute "'+release.title+'" to Clear? It will become visible in the Clear catalogue.'))return;
    const {error:updateError}=await db.from("oco_releases").update({status:"distributed",distributed_at:new Date().toISOString()}).eq("id",release.id);
    if(updateError){alert("Distribution failed: "+updateError.message);return;}
    await db.from("oco_distribution_events").insert({release_id:release.id,event_type:"distributed",actor_id:currentUser.id,details:{destination:"Clear"}});
    loadReleases();
  }
  async function withdraw(release){
    if(!confirm('Withdraw "'+release.title+'" from Clear?'))return;
    const {error}=await db.from("oco_releases").update({status:"withdrawn"}).eq("id",release.id);
    if(error){alert(error.message);return;}
    await db.from("oco_distribution_events").insert({release_id:release.id,event_type:"withdrawn",actor_id:currentUser.id,details:{destination:"Clear"}});
    loadReleases();
  }
  $("#login-form").addEventListener("submit",async e=>{
    e.preventDefault();say(loginStatus,"Signing in…");
    const {data,error}=await db.auth.signInWithPassword({email:$("#email").value.trim(),password:$("#password").value});
    if(error){say(loginStatus,error.message,true);return;}
    const {data:allowed,error:checkError}=await db.rpc("oco_is_employee");
    if(checkError||!allowed){await db.auth.signOut();say(loginStatus,"This account does not have active Hrmnx employee access.",true);return;}
    showWorkspace(data.user);
  });
  $("#signout").addEventListener("click",async()=>{await db.auth.signOut();currentUser=null;workspace.hidden=true;loginView.hidden=false;$("#signout").hidden=true;});
  $("#add-track").addEventListener("click",addTrack);
  $("#refresh").addEventListener("click",loadReleases);
  $("#release-type").addEventListener("change",()=>{const single=$("#release-type").value==="single";if(single){const cards=trackList.querySelectorAll(".track-card");cards.forEach((card,i)=>{if(i>0)card.remove();});renumberTracks();}});
  $("#release-form").addEventListener("submit",async e=>{
    e.preventDefault();say(createStatus,"Preparing release and uploading assets…");
    const artistId=$("#artist").value,title=$("#release-title").value.trim(),cover=$("#cover-file").files[0],cards=[...trackList.querySelectorAll(".track-card")],type=$("#release-type").value;
    if(!artistId||!cover||!cards.length){say(createStatus,"Choose an artist, cover artwork and at least one track.",true);return;}
    if(type==="single"&&cards.length!==1){say(createStatus,"A single must contain exactly one track.",true);return;}
    if(cards.some(c=>!c.querySelector(".track-title").value.trim()||!c.querySelector(".track-audio").files[0])){say(createStatus,"Every track needs a title and a finished master file.",true);return;}
    const {data:release,error}=await db.from("oco_releases").insert({artist_id:artistId,title,release_type:type,release_date:$("#release-date").value||null,description:$("#description").value.trim(),created_by:currentUser.id,status:"draft"}).select().single();
    if(error){say(createStatus,error.message,true);return;}
    const ext=(file)=>file.name.split(".").pop().toLowerCase().replace(/[^a-z0-9]/g,"")||"bin";
    const coverPath="oco/"+release.id+"/cover."+ext(cover);
    let {error:uploadError}=await db.storage.from("in-music-artwork").upload(coverPath,cover,{upsert:true,contentType:cover.type});
    if(uploadError){say(createStatus,"Artwork upload failed: "+uploadError.message,true);return;}
    const {error:coverError}=await db.from("oco_releases").update({cover_path:coverPath}).eq("id",release.id);
    if(coverError){say(createStatus,coverError.message,true);return;}
    const trackRows=[];
    for(let i=0;i<cards.length;i++){
      const card=cards[i],file=card.querySelector(".track-audio").files[0],trackId=crypto.randomUUID(),path="masters/"+release.id+"/"+trackId+"."+ext(file);
      const {error:audioError}=await db.storage.from("oco-release-assets").upload(path,file,{upsert:false,contentType:file.type||"application/octet-stream"});
      if(audioError){say(createStatus,"Master upload failed for track "+(i+1)+": "+audioError.message,true);return;}
      let lyrics=[];const raw=card.querySelector(".track-lyrics").value.trim();
      if(raw){try{lyrics=JSON.parse(raw);if(!Array.isArray(lyrics))throw new Error("Lyrics must be an array.");}catch(err){say(createStatus,"Track "+(i+1)+" lyrics JSON: "+err.message,true);return;}}
      trackRows.push({id:trackId,release_id:release.id,track_number:i+1,title:card.querySelector(".track-title").value.trim(),master_path:path,synced_lyrics:[],lyrics_draft:lyrics,lyrics_draft_updated_at:lyrics.length?new Date().toISOString():null,lyrics_source:null,lyrics_updated_at:null,lyrics_synced_at:null});
    }
    const {error:tracksError}=await db.from("oco_release_tracks").insert(trackRows);
    if(tracksError){say(createStatus,"Track records could not be saved: "+tracksError.message,true);return;}
    const {error:statusError}=await db.from("oco_releases").update({status:"ready"}).eq("id",release.id);
    if(statusError){say(createStatus,statusError.message,true);return;}
    await db.from("oco_distribution_events").insert({release_id:release.id,event_type:"created",actor_id:currentUser.id,details:{track_count:trackRows.length}});
    say(createStatus,"Release saved. Review it in Distribution history, then choose Distribute to Clear.");
    e.target.reset();trackList.innerHTML="";addTrack();await loadReleases();
  });
  addTrack();checkSession();
})();