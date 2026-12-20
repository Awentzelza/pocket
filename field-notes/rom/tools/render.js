// Export every tile and sprite frame from the web game's art code
const { chromium } = require('/opt/npm-tools/node_modules/playwright'); const fs=require('fs');
(async()=>{ const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox','--allow-file-access-from-files']});
const p=await b.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
await p.goto('file:///home/claude/fnrom/assets/render.html'); await p.waitForTimeout(200);
const out = await p.evaluate(()=>{
  const url=c=>c.toDataURL('image/png');
  const res={tiles:{},sprites:{},objs:{},meta:{}};
  // tiles per region
  for (const R of REGIONS) {
    const L=[];
    for (let t=0;t<=16;t++){ if(t===11||t===12||t===15) continue;
      const frames = (t===4||t===16)?4:(t===1?2:1);
      for(let v=0;v<4;v++) for(let f=0;f<frames;f++) L.push({t,v,f,img:url(tileImg(t,v,f,R))}); }
    res.tiles[R.id]=L;
  }
  const quadPose={graze:'graze',browse:'graze',forage:'graze',dig:'dig',hay:'hay',alert:'alert',whistle:'upright',stand:'stand',howl:'howl',bugle:'bugle',call:'call',mooses:'alert',hiss:'alert',clash:'alert',stot:'stot',sprint:'sprint'};
  const birdPose={forage:'forage',dance:'dance',strut:'strut',bob:'bob',hover:'hover',soar:'soar',stoop:'stoop'};
  for (const sp of SPECIES) {
    const k=sp.shape.k; let poses;
    if(k==='quad'){ poses=new Set(['idle','walk','run','alert']); sp.beh.forEach(b=>{ if(quadPose[b.id]) poses.add(quadPose[b.id]); }); }
    else if(k==='bird'){ poses=new Set(['perch','fly']); sp.beh.forEach(b=>{ if(birdPose[b.id]) poses.add(birdPose[b.id]); }); }
    else poses=new Set(['swim','spawn']);
    res.sprites[sp.id]=[...poses].map(po=>({pose:po,frames:[0,1].map(f=>url(animalSprite(sp,po,f)))}));
  }
  for (const d of ['moose','rue']) res.sprites['dog_'+d]=['idle','walk','dig','alert'].map(po=>({pose:po,frames:[0,1].map(f=>url(dogSprite(d,po,f)))}));
  res.sprites.player=[0,1,2,3].map(dir=>({pose:'d'+dir,frames:[0,1].map(f=>url(playerSprite(dir,f,false)))})).concat([0,1,2,3].map(dir=>({pose:'c'+dir,frames:[0,1].map(f=>url(playerSprite(dir,f,true)))})));
  res.objs={camp:url(campImg()),sign:url(signImg()),office:url(officeImg()),paw:url(pawImg())};
  for(let i=0;i<8;i++) for(let f=0;f<2;f++) res.objs['flag'+i+'_'+f]=url(flagImg(i*Math.PI/4,f));
  res.pal=PAL;
  return res;
});
const dir='/home/claude/fnrom/assets/png'; fs.mkdirSync(dir,{recursive:true});
const save=(name,d)=>fs.writeFileSync(dir+'/'+name+'.png',Buffer.from(d.split(',')[1],'base64'));
const index={tiles:{},sprites:{},objs:[]};
for(const [r,L] of Object.entries(out.tiles)){ index.tiles[r]=L.map((x,i)=>{ const n=`t_${r}_${x.t}_${x.v}_${x.f}`; save(n,x.img); return {t:x.t,v:x.v,f:x.f,file:n}; }); }
for(const [s,L] of Object.entries(out.sprites)){ index.sprites[s]=L.map(x=>({pose:x.pose,files:x.frames.map((d,f)=>{ const n=`s_${s}_${x.pose}_${f}`; save(n,d); return n; })})); }
for(const [o,d] of Object.entries(out.objs)){ save('o_'+o,d); index.objs.push(o); }
fs.writeFileSync('/home/claude/fnrom/assets/index.json',JSON.stringify(index,null,0));
// title screen straight from the web game
const t=await b.newPage({viewport:{width:466,height:678}}); await t.goto('file:///home/claude/fieldnotes/index.html'); await t.waitForTimeout(1500);
const title=await t.evaluate(()=>document.getElementById('cv').toDataURL('image/png')); save('title',title);
console.log('tiles',Object.values(index.tiles).reduce((n,l)=>n+l.length,0),'sprite sets',Object.keys(index.sprites).length,'objs',index.objs.length, errs.length?errs:'ok');
await b.close(); })();
