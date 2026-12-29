const mode=['solo','bank','teams'].findIndex(m=>document.body.classList.contains(m));

const top=document.querySelector('header.top');
const nav=document.createElement('nav');
nav.setAttribute('aria-label','Games');
nav.innerHTML=['Trainer','Home game','Guandan'].map((name,i)=>
  '<a href="'+['trainer.html','play.html','guandan.html'][i]+'" '+(mode===i?'aria-current="page"':'')+'>'+name+'</a>').join('');
top.querySelector('h1').innerHTML='<a href="./" class="home"><svg aria-hidden="true" viewBox="0 0 36 36"><path fill="currentColor" d="M18 0l8 9-8 7-8-7zM0 18l9-8 7 8-7 8zM18 36l-8-9 8-7 8 7zM36 18l-9 8-7-8 7-8z"/></svg> True Count</a>';
if(mode>=0)top.querySelector('h1').after(nav);
const save=(key,value)=>{try{localStorage.setItem(key,value)}catch{}};
const get=key=>{try{return localStorage.getItem(key)}catch{return null}};
const palettes={jade:'Jade Green',gold:'Antique Gold',ink:'Ink Blue',wood:'Red Sandalwood'};
const mixer=document.createElement('div');
mixer.className='mixer';
mixer.innerHTML=`
  <button id="music" class="ghost" aria-label="Music" aria-pressed="false"></button>
  <button class="ghost" id="mix" aria-label="Music and display settings" aria-controls="preferences" aria-expanded="false">⚙</button>
  <section id="preferences" hidden aria-label="Music and display settings">
    <fieldset><legend>Background</legend>
    ${Object.entries(palettes).map(([id,label])=>'<label><input type="radio" name="palette" value="'+id+'">'+label+'</label>').join('')}
    </fieldset>
    <label><input id="suits" type="checkbox"> Four-color suits <span class="suit-demo" aria-hidden="true"><i>♠</i><i>♥</i><i>♦</i><i>♣</i></span></label>
    ${mode===2?'<label><input type="checkbox" id="reactions"> Show table emotes</label><label><input type="checkbox" id="chime"> Emote sounds</label>':''}
    <div id="tracks"></div>
    <progress id="elapsed" max="1" value="0" aria-label="Track progress"></progress>
    <div class="listening"><button id="prev" class="ghost" aria-label="Previous track">← Prev</button><output id="timing"></output><button id="skip" class="ghost" aria-label="Next track">Next →</button></div>


    <label><input type="checkbox" id="enabled"> Music</label>
    <label class="volume">Volume <input type="range" min="0" max="100"></label>
    <small role="status"></small>
  </section>`;
top.append(mixer);
const find=selector=>mixer.querySelector(selector);
const music=find('#music'),toggle=find('#mix'),panel=find('section');
const volume=find('[type=range]'),colors=find('#suits'),enabled=find('#enabled');
function applyPalette(id){
  const theme=Object.hasOwn(palettes,id)?id:'jade';
  document.body.dataset.theme=theme;
  find('[value="'+theme+'"]').checked=true;
  document.querySelector('meta[name=theme-color]').content=getComputedStyle(document.body).getPropertyValue('--bg').trim();
}
applyPalette(get('tc-palette'));
find('fieldset').onchange=e=>{
  applyPalette(e.target.value);
  save('tc-palette',e.target.value);
};
colors.checked=get('tc-clean-colors')==='on';
colors.onchange=()=>{document.body.classList.toggle('colors',colors.checked);save('tc-clean-colors',colors.checked?'on':'off')};
colors.onchange();
function show(open){
  panel.hidden=!open;
  toggle.setAttribute('aria-expanded',String(open));
}
toggle.onclick=()=>show(panel.hidden);
document.addEventListener('pointerdown',e=>{if(!mixer.contains(e.target))show(false)});
mixer.addEventListener('keydown',e=>{
  e.stopPropagation();
  if(e.key==='Escape'&&!panel.hidden){show(false);toggle.focus()}
});

// A complete shuffled cycle before any track returns. Prefer a fresh opener on each visit.
const tracks=[
  ['Jade Current','jade-current',.79],
  ['Lantern Circuit','lantern-circuit',1],
  ['Cloud Race','cloud-race',.68]
];
const history=[], forward=[];
const choices=tracks.map(([title],i)=>{
  const button=document.createElement('button');
  button.className='ghost';
  button.textContent='0'+(i+1)+'   '+title;
  button.onclick=()=>{if(current!==i) next(i);setEnabled(true)};
  find('#tracks').append(button);
  return button;
});
for(const id of ['reactions','chime']){
  const box=find('#'+id);
  if(!box)continue;
  box.checked=get('tc-'+id)!=='off';
  box.onchange=()=>save('tc-'+id,box.checked?'on':'off');
}
let queue=[],current=Number(get('tc-last-track')??-1);
const song=new Audio();
song.preload='none';
volume.value=get('tc-volume')??35;
enabled.checked=get('tc-music')!=='off';
let timer,request=0,blocked=false;
function next(target,back=false){
  if(song.getAttribute('src')&&!back){
    history.push(current);
    if(history.length>60)history.shift();
  }
  if(target!==undefined)forward.length=0;
  if(!back&&forward.length)target=forward.pop();
  if(target!==undefined){
    queue=queue.filter(i=>i!==target);
    queue.unshift(target);
  }
  if(!queue.length){
    queue=tracks.map((_,i)=>i);
    for(let i=queue.length-1;i>0;i--){
      const j=Math.floor(Math.random()*(i+1));
      [queue[i],queue[j]]=[queue[j],queue[i]];
    }
    if(queue[0]===current) [queue[0],queue[1]]=[queue[1],queue[0]];
  }
  current=queue.shift();
  choices.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===current)));
  song.src='music/'+tracks[current][1]+'.mp3';
  level();
  update();
}
function level(){
  const time=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');
  find('#elapsed').value=song.currentTime/(song.duration||96);
  find('#timing').textContent=time(song.currentTime)+' / '+time(song.duration||96);
  const remaining=Number.isFinite(song.duration)?song.duration-song.currentTime:1;
  // Start with audible volume so the browser evaluates the real playback request.
  const fade=Math.max(0,Math.min(1,.04+song.currentTime/.5,remaining/1.4));
  song.volume=Number(volume.value)/100*tracks[current][2]*fade;
}
function update(){
  const playing=!song.paused;
  music.setAttribute('aria-pressed',String(playing));
  music.title=playing?'Turn music off':'Play '+tracks[current][0];
  music.setAttribute('aria-label',music.title);
  music.textContent=playing?'Ⅱ':blocked?'▶':'♫';
}
async function play(){
  if(!enabled.checked)return;
  const id=++request;
  blocked=false;
  level();
  try{
    await song.play();
    if(id===request)find('small').textContent='';
  }catch(error){
    if(id!==request)return;
    blocked=error.name==='NotAllowedError';
    find('small').textContent=blocked?'Tap to start music.':'Could not load this track. Try Next.';
    update();
  }
}
function setEnabled(on){
  enabled.checked=on;
  save('tc-music',on?'on':'off');
  if(on){
    if(volume.value==='0'){volume.value=35;volume.oninput()}
    play();
  }else{
    request++;blocked=false;
    song.pause();
    find('small').textContent='';
    update();
  }
}
volume.oninput=()=>{level();save('tc-volume',volume.value)};
enabled.onchange=()=>setEnabled(enabled.checked);
music.onclick=()=>setEnabled(song.paused);
find('#prev').onclick=()=>{
  const old=history.pop()??(current+2)%3;
  const future=[...forward,current];
  next(old,true);
  forward.splice(0,forward.length,...future);
  setEnabled(true);
};
find('#skip').onclick=()=>{next();setEnabled(true)};
song.onplaying=()=>{
  save('tc-last-track',current);
  clearInterval(timer);timer=setInterval(level,60);
  update();
};
song.onpause=()=>{clearInterval(timer);update()};
song.onended=()=>{next();play()};
next();level();
// Browsers may require a gesture on any page, including the game picker.
function unlock(e){
  if(!blocked||!enabled.checked||e.target.closest?.('#music, #enabled, #tracks, #prev, #skip'))return;
  if(e.type==='pointerdown'&&e.pointerType!=='mouse')return;
  if(e.type==='keydown'&&(e.repeat||e.ctrlKey||e.metaKey||e.altKey))return;
  play();
}
document.addEventListener('pointerdown',unlock,true);
document.addEventListener('click',unlock,true);
document.addEventListener('keydown',unlock,true);
window.addEventListener('storage',e=>{
  if(e.key==='tc-palette')applyPalette(e.newValue);
  if(e.key==='tc-music'&&e.newValue==='off'&&enabled.checked)setEnabled(false);
});
play();
