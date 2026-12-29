// Original 11-pixel suit stencils and geometric court emblems.
const sprites={
  hearts:['.###...###.','#####.#####','###########','###########','.#########.','..#######..','...#####...','....###....','.....#.....'],
  spades:['.....#.....','....###....','...#####...','..#######..','.#########.','###########','###########','.###.#.###.','....###....','...#####...'],
  clubs:['....###....','...#####...','...#####...','....###....','.#########.','###########','###########','.###.#.###.','....###....','...#####...'],
  diamonds:['.....#.....','....###....','...#####...','..#######..','.#########.','###########','.#########.','..#######..','...#####...','....###....','.....#.....'],
  JK:['.#...#...#.','###.###.###','.#.#.#.#.#.','..#######..','...#####...','..#######..','...#...#...','....###....','.....#.....']
};
const cache={};
function sprite(id){
  if(cache[id])return cache[id];
  let shapes='';
  (sprites[id]||sprites.JK).forEach((line,y)=>[...line].forEach((v,x)=>{
    if(v!=='.')shapes+='<rect x="'+x+'" y="'+y+'" width="1" height="1" fill="'+(v==='g'?'#efa23a':v==='w'?'#ffdfaa':'currentColor')+'"/>';
  }));
  return cache[id]='<svg aria-hidden="true" viewBox="0 0 11 11" shape-rendering="crispEdges">'+shapes+'</svg>';
}

// Normalized positions keep the same pip spacing at every table size.
const positions={
 2:[[50,14],[50,86]],3:[[50,14],[50,50],[50,86]]
};
for(const n of [4,5,6,7,8,9,10]){
 const rows=n<=5?[14,86]:n<=8?[14,50,86]:[9,36,64,91];
 const dots=rows.flatMap(y=>[[24,y],[76,y]]);
 for(const y of ({5:[50],7:[32],8:[32,68],9:[50],10:[23,77]}[n]||[]))dots.push([50,y]);
 positions[n]=dots;
}
const court={
 K:'M1 4h2v2h2v2h2V6h1V3h2v3h1v2h2V6h2V4h2l-2 9H3zM3 14h12v2H3z',
 Q:'M1 5h2v2h2V4h2v3h1V2h2v5h1V4h2v3h2V5h2l-3 8H4zM4 14h10v2H4z',
 J:'M2 6h3V4h3V2h5v2h2v7H3V9H2zM3 12h13v2H3zM6 15h7v1H6z',
 JK:'M0 6h2V4h4v2h2V2h2v4h2V4h4v2h2v3h-2V7h-2v5H4V7H2v2H0zM4 13h10v2H4z'
};
const faces=new Map();
export function faceArt(rank,suit,single=false){
 if(!/^(?:[2-9]|10|[AJQK]|JK)$/.test(rank)||!['spades','clubs','diamonds','hearts','JK'].includes(suit))return '';
 const key=[rank,suit,single].join('/');
 if(faces.has(key))return faces.get(key);
 const mark=sprite(suit);
 const corner='<b>'+rank+'</b><i>'+mark+'</i>';
 const center=single&&positions[rank]?mark:positions[rank]?positions[rank].map(([x,y])=>'<i style="left:'+x+'%;top:'+y+'%;--r:'+(y>50?180:0)+'deg">'+mark+'</i>').join(''):court[rank]?
 '<svg class="crown" viewBox="0 0 18 18" aria-hidden="true"><path fill="currentColor" d="'+court[rank]+'"/><path fill="#fffaf0" d="M8 9h2v2H8z"/></svg><strong>'+rank+'</strong>':mark;
 const html='<span class="corner" data-suit="'+suit+'">'+corner+'</span><span class="pip '+(court[rank]?'court':rank==='A'||single?'ace':'spots')+'">'+center+'</span>'+(single?'':'<span class="corner flip">'+corner+'</span>');
 faces.set(key,html);
 return html;
}
export function fan(){
 const trio=document.body.classList.contains('teams')?[['J','spades'],['Q','hearts'],['K','clubs']]:document.body.classList.contains('bank')?[['Q','hearts'],['A','spades']]:[['K','spades'],['A','hearts']];
 return '<div class="fan" aria-hidden="true">'+trio.map(([r,s])=>'<div class="card '+(s==='hearts'?'red':'')+'">'+faceArt(r,s)+'</div>').join('')+'</div>';
}
