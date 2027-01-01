// Transient effects never hold up a navigation, a transaction, or a dialog.
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const easeOut = 'cubic-bezier(.18,.76,.2,1)';
const spring = 'cubic-bezier(.22,1.22,.35,1)';
const running = new Set();
const current = new WeakMap();
let rows, grove;

function play(element, frames, duration, delay=0, easing=easeOut) {
  if(!element?.animate || reduce.matches || document.hidden)return;
  current.get(element)?.cancel();
  const animation=element.animate(frames,{duration,delay,easing,fill:'backwards'});
  running.add(animation);
  current.set(element,animation);
  animation.oncancel=animation.onfinish=()=>running.delete(animation);
  return animation;
}

// Keep the final text and accessible values in the DOM throughout the reveal.
export function reveal(elements,direction=0,delay=0) {
  let i=0;
  for(const element of elements){
    if(i===16 || reduce.matches)return;
    const start=direction ? `translate3d(${direction*22}px,6px,0)` : 'translate3d(0,16px,0)';
    play(element,[{opacity:0,transform:start},{opacity:1,transform:'none'}],
      380,delay+Math.min(7,i++)*34);
  }
}

// Observe only the current grid. Cards further down enter when scrolled into view.
export function list(grid,direction=0) {
  rows?.disconnect();
  if(!grid || reduce.matches)return;
  if(!window.IntersectionObserver)return reveal(grid.children,direction);
  rows=new IntersectionObserver((entries,observer)=>{
    const fresh=[];
    for(const entry of entries){
      if(!entry.isIntersecting || !entry.target.isConnected)continue;
      observer.unobserve(entry.target);
      fresh.push(entry.target);
    }
    reveal(fresh,direction);
  });
  for(const item of grid.children)rows.observe(item);
}

// Recover the visible selection position, even mid-flight on the previous tab.
export function slide(from,marker) {
  if(reduce.matches || !from.width)return;
  current.get(marker)?.cancel();
  const to=marker.getBoundingClientRect();
  if(!to.width)return;
  play(marker,[
    {transform:`translate(${from.left-to.left}px,${from.top-to.top}px) scaleX(${from.width/to.width})`},
    {transform:'none'}
  ],330,0,spring);
}

const visibility=window.IntersectionObserver && new IntersectionObserver(entries=>{
  for(const entry of entries)entry.target.classList.toggle('in-view',entry.isIntersecting);
});
function forest(element) {
  grove=element;
  if(!grove.querySelector('.breeze')){
    const air=document.createElement('span');
    air.className='breeze';
    air.setAttribute('aria-hidden','true');
    for(let i=0;i<12;i++)air.append(document.createElement(i<6?'i':'b'));
    grove.append(air);
  }
  if(visibility)visibility.observe(grove);
  else grove.classList.add('in-view');
}

export function reset(leaving) {
  if(leaving)for(const animation of running){
    if(leaving.contains(animation.effect?.target))animation.cancel();
  }
  rows?.disconnect();
  visibility?.disconnect();
  grove=null;
}

function measures(root,previous) {
  for(const [i,bar] of root.querySelectorAll('progress').entries()){
    const key=bar.parentElement.className;
    const before=previous?.[key];
    if(before===bar.value)continue;
    // Only animate the painted fill. Never write intermediate server values.
    const ratio=Math.min(1,(before||0)/bar.max);
    play(bar,[{clipPath:`inset(0 ${100-ratio*100}% 0 0 round 12px)`},
              {clipPath:'inset(0 0% 0 0 round 12px)'}],620,previous?0:170+i*55);
  }
  if(previous){
    for(const [key,selector] of Object.entries({health:'.health strong',satiety:'.satiety strong',
      vitality:'.vitality strong',favor:'.affection b',coin:'.wallet b, .market .money'})){
      const number=root.querySelector(selector);
      if(number && number.textContent.replace(/,/g,'').trim()!==String(previous[key])){
        play(number,[{transform:'translateY(7px)',opacity:.4},{transform:'translateY(-2px)',opacity:1},
                     {transform:'none'}],420);
      }
    }
  }
  for(const [i,bar] of root.querySelectorAll('.chart g rect:last-child').entries()){
    if(bar.getAttribute('height')!=='0')play(bar,[{transform:'scaleY(0)'},{transform:'scaleY(1)'}],460,120+i*16);
  }
}

// Switching tabs moves a single surface. Keep the longer, staggered entrance
// for the initial visit and never replay it on a restored subtree.
export function resume(root,direction) {
  reset();
  const scene=root.querySelector('.grove');
  if(scene)forest(scene);
  const frame=root.querySelector('.mount.unveiled');
  if(frame && visibility)visibility.observe(frame);
  const card=root.querySelector('.mount .art');
  if(card?.complete && card.naturalWidth)unveil(card);
  if(direction)play(root,[
    {opacity:.58,transform:`translate3d(${direction*12}px,0,0)`},
    {opacity:1,transform:'none'}
  ],230);
}

export function view(root,previous,direction=0) {
  resume(root,previous?0:direction);
  if(reduce.matches)return;
  if(!previous && !direction){
    reveal(root.querySelectorAll('.profile-picker,.grove,.wallet,.market section,.extras section,.sheet,.showcase'));
    reveal(root.querySelectorAll('.hero-content > *'),0,65);
    reveal(root.querySelectorAll('.meters>div,.shortcuts button'),0,115);
    reveal(root.querySelectorAll('.section-title,.toolbar,.legend a'),0,155);
    list(root.querySelector('.grid,.tasks,.goods'));
  }
  measures(root,previous);
}

function unveil(card) {
  const frame=card.closest('.mount');
  if(!frame || frame.classList.contains('unveiled') || reduce.matches)return;
  if(visibility)visibility.observe(frame);
  else frame.classList.add('in-view');
  frame.classList.add('unveiled');
  play(frame,[
    {opacity:0,transform:'perspective(960px) rotateY(-68deg) rotateZ(8deg) translateY(24px) scale(.84)'},
    {opacity:1,transform:'perspective(960px) rotateY(7deg) rotateZ(-5deg) scale(1.025)',offset:.72},
    {opacity:1,transform:'perspective(960px) rotateY(0deg) rotateZ(-3deg)'}
  ],760,0,'cubic-bezier(.24,.65,.26,1)');
}
document.addEventListener('load',e=>{
  if(e.target.matches?.('.mount .art'))unveil(e.target);
},true);

// The spark origin is local to the existing panel. No pointer capture or timer.
function burst(host,x,y,hearts=false) {
  if(!host || reduce.matches || !host.animate || document.hidden)return;
  host.querySelector('.spark-burst')?.remove();
  const group=document.createElement('span');
  group.className='spark-burst';
  group.setAttribute('aria-hidden','true');
  host.append(group);
  const count=hearts?8:12;
  for(let i=0;i<count;i++){
    const dot=document.createElement('i');
    if(hearts && i%2===0)dot.className='love';
    group.append(dot);
    const a=(i+.24)*Math.PI*2/count;
    const r=(i%3===0?82:54)*(hearts?1:1.28);
    const dx=r*Math.cos(a),dy=r*.73*Math.sin(a);
    play(dot,[
      {transform:`translate(${x}px,${y}px) scale(.15)`,opacity:0},
      {transform:`translate(${x+dx*.65}px,${y+dy*.65-12}px) scale(1.1)`,opacity:1,offset:.28},
      {transform:`translate(${x+dx*.9}px,${y+dy*.9-20}px) scale(.96)`,opacity:.92,offset:.55},
      {transform:`translate(${x+dx}px,${y+dy-32}px) rotate(${i%2?55:-32}deg) scale(.4)`,opacity:0}
    ],660+i%3*75,i%3*26,'linear');
  }
  const life=play(group,[{opacity:1},{opacity:1}],900);
  if(life?.finished)life.finished.then(()=>group.remove(),()=>group.remove());
  else group.remove();
}

document.addEventListener('click',e=>{
  if(!grove || reduce.matches || !grove.contains(e.target) || e.target.closest('button,a'))return;
  const bounds=grove.getBoundingClientRect();
  burst(grove,e.clientX-bounds.left,e.clientY-bounds.top,true);
});

// Press feedback follows the actual point of contact, including on touch screens.
document.addEventListener('pointerdown',e=>{
  if(!e.isPrimary || e.button!==0 || reduce.matches || !Element.prototype.animate)return;
  const button=e.target.closest('.greetings button,.shortcuts button,.market button,.draw-now,.choices button,button.primary,.profile-row,.refresh,.item,.original,.current-profile,.extras button,.task');
  if(!button || button.disabled)return;
  const box=button.getBoundingClientRect();
  const at=`at ${e.clientX-box.left}px ${e.clientY-box.top}px`;
  button.querySelector('.tap-wave')?.remove();
  const wave=document.createElement('span');
  wave.className='tap-wave';
  wave.setAttribute('aria-hidden','true');
  button.append(wave);
  const ripple=play(wave,[
    {clipPath:`circle(3px ${at})`,opacity:.21},
    {clipPath:`circle(${Math.hypot(box.width,box.height)}px ${at})`,opacity:0}
  ],435);
  if(ripple?.finished)ripple.finished.then(()=>wave.remove(),()=>wave.remove());
  else wave.remove();
},{passive:true});

export function anchor(dialog) {
  const source=document.activeElement;
  const rect=source?.getBoundingClientRect();
  dialog.classList.toggle('from-top',Boolean(source!==document.body && rect && rect.top+rect.height/2<innerHeight*.38));
}

export function dialogContent(dialog,height,direction=0) {
  if(reduce.matches)return;
  // One sheet changes size as loading, results, and ranking tabs replace one another.
  current.get(dialog)?.cancel();
  const next=dialog.offsetHeight;
  if(height && height!==next){
    play(dialog,[{height:height+'px'},{height:next+'px'}],265);
  }
  reveal(dialog.querySelectorAll('.leaderboard:not([hidden]) > *,.effects span,.pool > *,.rank'),direction,35);
  const reward=dialog.querySelector('.feedback');
  if(reward)burst(reward,reward.offsetWidth/2,reward.offsetHeight*.55);
}

export function afterClose(dialog,cleanup) {
  current.get(dialog)?.cancel();
  const exit=dialog.getAnimations?.().filter(a=>a.transitionProperty==='opacity' && a.finished) || [];
  if(exit.length)Promise.all(exit.map(a=>a.finished)).then(cleanup,cleanup);
  else cleanup();
}

function stopMotion() {
  if(document.hidden || reduce.matches){
    for(const animation of running)animation.cancel();
    running.clear();
  }
  document.documentElement.classList.toggle('page-hidden',document.hidden);
}
document.addEventListener('visibilitychange',stopMotion);
if(reduce.addEventListener)reduce.addEventListener('change',stopMotion);
else reduce.addListener?.(stopMotion);
