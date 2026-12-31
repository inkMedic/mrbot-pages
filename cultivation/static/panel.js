// The standalone upload has an index page at the site root and needs no SPA rewrite.
const external = document.documentElement.hasAttribute('data-standalone') || location.origin === 'https://msbot.nappig.com';
const home = external ? '/' : new URL('../',import.meta.url).pathname;
const backend = external ? 'https://apis.pilitek.com/ytgame/cultivation/remote/' : home;
const sessionKey = 'cv-session';
const proofKey = 'cv-proof';
const titles = {album: '我的卡册', stats: '抽卡统计', profile: '养成', shop:'商店', more:'更多', draw: '抽卡详情'};
const notices = {
  cancelled: 'QQ 授权未完成，请重新登录。',
  failed: 'QQ 登录失败，请稍后重试。',
  logout: '已退出养成面板。',
  network: '无法确认网络地址，请检查网络后重试。',
};
const main = document.querySelector('main');
// Motion is optional. A stale WebView cache or a partial static upload must
// never prevent signing in, reading profiles or submitting an action.
let motion;
import('./motion.js?v=20261231-8').then(module=>{
  motion=module;
  if(main.getAttribute('aria-busy')==='false')motion.view(main);
}).catch(()=>{});
const nav = document.querySelector('nav');
const exit = document.querySelector('header form');
const params = new URLSearchParams(location.search);
const path = external ? params.get('pagePath') || '' : location.pathname.slice(home.length).replace(/\/$/, '');
const section = path.startsWith('draw/') ? 'draw' : path || 'album';
const query = new URLSearchParams();
let activeRoom = params.get('room') || '';
for (const key of ['month', 'level', 'page']) {
  if (params.has(key)) query.set(key, params.get(key));
}
if (activeRoom) query.set('room', activeRoom);

// Only markup from this module can be inserted as HTML. Server fields are text.
class Markup {
  constructor(value) { this.value = value; }
}
function escape(value) {
  if (value instanceof Markup) return value.value;
  if (Array.isArray(value)) return value.map(escape).join('');
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function html(parts, ...values) {
  return new Markup(parts.reduce((s, piece, i) => s + escape(values[i-1]) + piece));
}
const icon = name => html`<svg class="icon" aria-hidden="true"><use href="#${name}"/></svg>`;
function url(page, fields={}) {
  const args = new URLSearchParams(fields);
  if(activeRoom && !args.has('room')) args.set('room',activeRoom);
  if(!args.get('room')) args.delete('room');
  if(external && page) args.set('pagePath',page);
  // Older QQ WebViews implement URLSearchParams but not its size property.
  const search = args.toString();
  return home + (external?'':page) + (search?'?'+search:'');
}
const serial = c => 'No.' + c.number.padStart(4, '0');
const stars = c => c.stars>=0 && c.stars<=8
  ? html`<span class="stars" aria-label="${c.stars} 星"><span aria-hidden="true">${'★'.repeat(c.stars)}<i>${'★'.repeat(8-c.stars)}</i></span></span>`
  : html`<span class="stars">${c.stars} 星</span>`;
const art = (c, framed=false) => c.art
  ? html`<img class="art" loading="lazy" ${external?"data-art":"src"}="${backend}art/${c.level.toLowerCase()}${c.variant}.webp${framed?'?frame=1':''}" alt="${c.title || c.level} 卡面">`
  : html`<span class="missing">暂无卡面</span>`;
// Keep the original framed download separate. NY artwork already includes its own print.
function cardFace(c, size) {
  const framed=c.art && c.level!=='NY';
  const ur=framed && c.level==='UR';
  const grade=ur
    ? html`<svg class="ur-seal" viewBox="0 0 140 140" role="img" aria-label="UR"><use href="#ur-seal"/></svg>`
    : html`<b class="ribbon">${c.level}</b>`;
  return html`<span class="${size} ${c.level} ${framed?'framed':''}">
    <span class="card-print">
      ${art(c)}
      ${size==='illustration'?html`<span class="foil">${stars(c)}${!ur?icon('zoom'):''}</span>`:''}
      ${ur || (size!=='mini' && c.level!=='NY')?grade:''}
    </span>
    ${ur && size==='mount'?html`<span class="glints" aria-hidden="true"><i></i><i></i><i></i><i></i></span>`:''}
  </span>`;
}
// Match the low-stat warnings in the QQ status card. A need for care
// takes precedence even when the current activity caused the low stat.
function condition(p) {
  if (p.health<30) return 'sick';
  if (p.satiety<30) return 'hungry';
  if (p.vitality<30) return 'tired';
}
function pose(p) {
  if (!p) return 'idle-1';
  if (p.status==='dead') return 'down-1';
  if (p.status==='locked') return 'rest-1';
  const level = [1,2,3,4,5].includes(p.level) ? p.level : 1;
  const care = condition(p);
  if (care) return care+'-'+(level>=3?2:1);
  const activity = p.activity;
  if (activity==='date') return 'date-'+(level===5?2:1);
  if (activity==='work' || activity==='interact') return activity+'-'+Math.ceil(level/2);
  return 'idle-'+level;
}
const standee = p => new URL('stand-'+pose(p)+'.webp',import.meta.url).href;
const character = p => html`<img class="character" src="${standee(p)}" alt="">`;
// On a partial static deployment fall back to the original authenticated image.
main.addEventListener('error',e=>{
  const img=e.target;
  if(!img.matches?.('img.character') || img.dataset.art)return;
  img.dataset.art=backend+'art/c-image145.png';
  if(external)fetchArt(img);
  else img.src=img.dataset.art;
},true);
const context = document.querySelector('#context');
const account = document.querySelector('#viewer');
let viewer;
const selected = active => active ? 'page' : 'false';

function face(name,src,pending=false,mine=false) {
  const letter=name && name!=='未知成员'?Array.from(name)[0]:null;
  return html`<span class="member-face${mine?' viewer-face':''}${pending?' pending':''}" data-letter="${pending?'':letter || ''}" aria-hidden="true">
    ${!pending && !letter?icon('person'):''}${src?html`<img src="${src}" alt="">`:''}
  </span>`;
}
document.addEventListener('error',e=>{
  if(e.target instanceof HTMLImageElement && e.target.parentElement?.classList.contains('member-face'))e.target.remove();
},true);
function myFace() {
  return face(viewer.nickname,viewer.src,viewer.pending,true);
}
async function loadPortrait(person) {
  try {
    // The same authenticated JPEG is reused in the header and profile picker.
    const blob=await apiFetch('art/avatar.jpg',{},response=>{
      if(!response.ok || !response.headers.get('content-type')?.startsWith('image/jpeg'))throw new Error();
      return response.blob();
    });
    person.src=await new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result);
      reader.onerror=reject;
      reader.readAsDataURL(blob);
    });
  } catch {
    person.src=null;
  }
  if(person!==viewer)return;
  person.pending=false;
  document.querySelectorAll('.viewer-face').forEach(el=>{el.outerHTML=myFace().value;});
}
function showViewer(data) {
  const nickname=data?.nickname || '未知成员';
  const portrait=data?.avatar==='art/avatar.jpg';
  if(viewer?.nickname===nickname && viewer.portrait===portrait && (viewer.pending || viewer.src || !portrait))return;
  viewer={nickname,portrait,pending:portrait,src:null};
  account.hidden=false;
  account.setAttribute('aria-busy','false');
  account.removeAttribute('aria-label');
  account.innerHTML=html`${myFace()}<bdi>${nickname}</bdi>`.value;
  if(portrait)loadPortrait(viewer);
}

function navigation(month) {
  document.querySelector('.brand').href=url('');
  if(nav.childElementCount){
    for(const link of nav.children){
      const key=link.dataset.page;
      link.href=url(key==='album'?'':key,month && ['album','stats'].includes(key)?{month}:{});
    }
    return;
  }
  nav.innerHTML = ['profile','shop','album','stats','more'].map(key => {
    const active = key === section || (key === 'album' && section === 'draw');
    const href = url(key === 'album' ? '' : key, month && ['album','stats'].includes(key) ? {month} : {});
    return html`<a data-page="${key}" href="${href}" aria-current="${selected(active)}" aria-label="${titles[key]}">
      <i>${icon(key)}</i><span>${({album:"卡册",stats:"统计"})[key] || titles[key]}</span></a>`.value;
  }).join('');
}

const monthLabel = month => month.slice(0,4)+' 年 '+Number(month.slice(5))+' 月';
function header(data) {
  if (data.month) {
    const {month, level, previous, following, today} = data;
    const tab = section === 'stats' ? 'stats' : '';
    context.innerHTML = html`<div class="month">
      ${month > '2000-01' ? html`<a href="${url(tab,{month:previous,level})}" aria-label="上个月">${icon('prev')}</a>` : ''}
      <label>${icon('calendar')}${monthLabel(month)}
        <input type="month" aria-label="选择月份" min="2000-01" max="${today}" value="${month}">
      </label>
      ${month < today ? html`<a href="${url(tab,{month:following,level})}" aria-label="下个月">${icon('next')}</a>` : ''}
    </div>`.value;
    const picker = context.querySelector('input');
    picker.addEventListener('change', () => {
      if (picker.value && picker.validity.valid) location.assign(url(tab,{month:picker.value,level}));
    });
    picker.addEventListener('click', () => {
      try { picker.showPicker?.(); } catch { /* The native input still works. */ }
    });
  } else if (section === 'draw') {
    const fields = query.has('month') ? new URLSearchParams(query) : new URLSearchParams({month:data.day.slice(0,7)});
    if(!fields.has('room'))fields.set('room',activeRoom);
    const back = url('',fields);
    context.innerHTML = html`<a class="back" href="${back}">${icon('prev')}返回卡册</a>`.value;
  }
}

function progress(value, max, label='收集进度') {
  return html`<progress value="${value}" max="${max}" aria-label="${label}"></progress>`;
}

function hero({total, distinct, highest, size, companion}) {
  return html`<section class="grove">
    ${character(companion)}
    <div class="hero-content">
      <h2>${icon('book')}${titles[section]}</h2>
      <div class="score"><strong>${distinct}</strong><span>/ ${size}</span><b>本月收集</b></div>
      ${progress(distinct,size)}
      <div class="numbers">
        <span>${icon('cards')}抽卡 <b>${total}</b> 次</span>
        <span>${icon('star')}最高 <b>${highest ?? '—'}</b> 星</span>
      </div>
    </div>
  </section>`;
}

function distribution({counts,month,total,levels}) {
  const rows = [...levels].reverse();
  let offset = 0;
  const arcs = rows.map(key => {
    const ratio = total ? (counts[key] || 0) / total * 100 : 0;
    const start = offset;
    offset += ratio;
    return ratio ? html`<circle class="${key}" cx="60" cy="60" r="49" pathLength="100"
      stroke-dasharray="${ratio - (ratio === 100 ? 0 : Math.min(1.1,ratio/5))} 100" stroke-dashoffset="${-start}"/>` : '';
  });
  return html`<section class="sheet distribution">
    <h2>${icon('chart')}稀有度分布
      ${section === 'album' ? html`<a href="${url('stats',{month})}" aria-label="查看统计">${icon('next')}</a>` : ''}
    </h2>
    <div class="plot">
      <div class="ring">
        <svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="49"/>${arcs}</svg>
        <strong>${total}</strong><small>总抽数</small>
      </div>
      <div class="legend">${rows.map(level => {
        const n = counts[level] || 0;
        return html`<a href="${url('',{month,level})}" class="${level}">
          <i></i><b>${level}</b><span>${n} 张</span><small>${total ? (100*n/total).toFixed(1)+'%' : '—'}</small>
        </a>`;
      })}</div>
    </div>
  </section>`;
}

function cardGrid({cards,month,level,page}) {
  return html`<div class="grid">${cards.map(c => html`
    <a class="ticket ${c.level}" href="${url('draw/'+c.number, {month,level,page})}">
      ${cardFace(c,'illustration')}
      <div class="caption">
        <div><b>${c.title || '旧版卡片'}</b><small>${c.day.slice(5).replace('-', '/')}</small></div>
        <span class="serial">${serial(c)}</span>
        ${!activeRoom ? html`<span class="card-source"><span>${cardSource(c)}</span></span>` : ''}
      </div>
    </a>`)}</div>`;
}

function album(data) {
  const {cards, month, level, levels, page, pages, matches} = data;
  const filters = ['', ...levels].map(key => html`
    <a class="${key}" href="${url('', {month,level:key})}" aria-current="${selected(key===level)}">
      ${key ? html`<i></i>` : icon('album')}${key || '全部'}</a>`);
  const toolbar = html`<div class="toolbar">
    <h2>${icon('cards')}抽卡记录<small>${matches} 张</small></h2>
    <button class="draw-now" data-open="pick">${icon("spark")}今日抽卡</button>
    <form class="lookup">${icon('search')}
      <input type="search" name="number" aria-label="按卡片编号查询" placeholder="查找卡片编号" maxlength="24" required>
      <button aria-label="查找卡片">${icon('next')}</button>
    </form>
    <div class="chips" aria-label="稀有度">${filters}</div>
  </div>`;
  const grid = html`${cardGrid(data)}
    ${pages > 1 ? html`<footer>
      ${page>1 ? html`<a href="${url('',{month,level,page:page-1})}">${icon('prev')}上一页</a>` : ''}
      ${page} / ${pages}
      ${page<pages ? html`<a href="${url('',{month,level,page:page+1})}">下一页${icon('next')}</a>` : ''}
    </footer>` : ''}`;
  const empty = html`<div class="album-empty">${icon('album')}这个月还没有${level ? ' '+level+' 卡片' : '抽卡记录'}
    ${level?html`<a href="${url('',{month})}">清除筛选</a>`:''}</div>`;
  const earlier = month>'2000-01' ? html`<section class="earlier" aria-label="往期卡片">
    <div class="past-status" role="status"></div>
    <button class="past-more">${icon('clock')}往期卡片${icon('down')}</button>
  </section>` : '';
  return html`<div class="overview">${hero(data)}${distribution(data)}</div>${toolbar}${cards.length ? grid : empty}${earlier}`;
}

// Reuse the authorized monthly view. Leave the selected month's totals and filters intact.
function bindEarlier(data) {
  const section=main.querySelector('.earlier');
  if(!section)return;
  const status=section.querySelector('.past-status');
  const more=section.querySelector('.past-more');
  const room=activeRoom, level=data.level;
  let month=data.previous;
  async function earlier(limit) {
    if(more.disabled || month<'2000-01')return;
    more.disabled=true;
    status.setAttribute('aria-busy','true');
    status.innerHTML=html`<div class="past-loading" aria-label="正在读取往期卡片"><i></i><i></i><i></i></div>`.value;
    try {
      let found=false;
      // Auto-load at most one month. A button press may skip two empty months.
      for(let i=0;i<limit && month>='2000-01';i++) {
        const args=new URLSearchParams({month,level});
        if(room)args.set('room',room);
        const page=await request('album?'+args);
        if(!section.isConnected || activeRoom!==room)return;
        if(page.month!==month || page.level!==level || !(page.previous<month))throw new Error();
        const label=monthLabel(month);
        if(page.cards.length) {
          const block=document.createElement('section');
          block.className='past-month';
          block.innerHTML=html`<h2>${icon('calendar')}${label}
            <a href="${url('',{month,level})}">${page.pages>1?'全部 '+page.matches+' 张':'查看当月'}${icon('next')}</a>
          </h2>${cardGrid(page)}`.value;
          section.insertBefore(block,status);
          loadArt(block);
          fillGroupNames();
          motion?.reveal(block.querySelectorAll('.ticket'));
          found=true;
          month=page.previous;
          break;
        }
        month=page.previous;
      }
      more.hidden=month<'2000-01';
      status.textContent=more.hidden && !found ? '没有更早的卡片了' : '';
      const next=found ? '查看更早的卡片' : '查看 '+monthLabel(month)+'及更早卡片';
      more.innerHTML=html`${icon('clock')}${next}${icon('down')}`.value;
    } catch {
      status.textContent='暂时无法读取往期卡片';
      more.innerHTML=html`${icon('refresh')}重新加载`.value;
    } finally {
      status.removeAttribute('aria-busy');
      more.disabled=false;
    }
  }
  more.onclick=()=>earlier(3);
  if(!data.cards.length)earlier(1);
}

function stats(data) {
  const {daily,days} = data;
  const peak = Math.max(1, ...Object.values(daily));
  const columns = Array.from({length:days}, (_,i) => {
    const count = daily[i+1] || 0;
    const y = 100 - count / peak * 90;
    return html`<g><title>${i+1} 日抽卡 ${count} 张</title>
      <rect x="${i*20+3}" y="0" width="14" height="100" rx="7" fill="#ecf6eb"/>
      <rect x="${i*20+3}" y="${y}" width="14" height="${100-y}" rx="7" fill="url(#column)"/></g>`;
  });
  return html`<div class="overview stats">${hero(data)}${distribution(data)}</div>
    <section class="sheet activity">
      <h2>${icon('stats')}每日抽卡<small>共 ${Object.keys(daily).length} 天</small></h2>
      <div class="chart">
        <span>${peak}</span><span>0</span>
        <svg role="img" aria-label="按日统计抽卡次数" viewBox="0 0 ${days*20} 100" preserveAspectRatio="none">
          <defs><linearGradient id="column" x1="0" x2="0" y1="0" y2="1"><stop stop-color="#92d477"/><stop offset="1" stop-color="#278661"/></linearGradient></defs>
          ${columns}
        </svg>
      </div>
      <div class="axis">${columns.map((_,i)=>html`<span>${i%5===0 || i===days-1 && i%5>2 ? i+1 : ''}</span>`)}</div>
    </section>`;
}

const scopeIcon=type=>type==='group'?'people':type==='c2c'?'person':'cards';
// An optional name lookup must not delay the rest of a profile or card.
const knownNames=new Map();
let naming=false;
function groupLabel(c) {
  if(c.source!=='未知群聊' || !c.room)return c.source;
  return knownNames.get(c.room) || html`<span data-group-name="${c.room}" role="status" aria-busy="true" aria-label="正在读取群名"></span>`;
}
function pendingGroupRooms() {
  const fields=[...document.querySelectorAll('[data-group-name][aria-busy=true]')];
  return new Set(fields.filter(el=>!el.closest('dialog:not([open])')).map(el=>el.dataset.groupName));
}
async function lookupGroupNames(rooms) {
  for(let attempt=0;attempt<2;attempt++){
    const args=new URLSearchParams();
    for(const room of rooms)args.append('room',room);
    try {
      return await apiFetch('api/group-names?'+args,{},async response=>{
        if(response.status>=500)throw new Error('Group names temporarily unavailable');
        return response.ok?(await response.json()).names:null;
      });
    } catch {
      if(attempt)return null;
      await new Promise(resolve=>setTimeout(resolve,450));
      const pending=pendingGroupRooms();
      rooms=rooms.filter(room=>pending.has(room));
      if(!rooms.length)return null;
    }
  }
}
async function fillGroupNames() {
  if(naming)return;
  naming=true;
  try {
    while(true) {
      const rooms=[...pendingGroupRooms()].slice(0,6);
      if(!rooms.length)return;
      const names=await lookupGroupNames(rooms);
      for(const room of rooms) {
        const value=names?.[room];
        if(typeof value==='string' && value.trim() && value.trim()!=='未知群聊')knownNames.set(room,value.trim());
      }
      // Keep failed fields addressable so a later dialog lookup also repairs the page.
      for(const el of document.querySelectorAll('[data-group-name]')){
        const room=el.dataset.groupName;
        if(!rooms.includes(room))continue;
        if(knownNames.has(room))el.replaceWith(knownNames.get(room));
        else {
          el.removeAttribute('aria-label');
          el.textContent='未知群聊';
          el.setAttribute('aria-busy','false');
        }
      }
      const search=switcher.querySelector('input');
      if(search?.value)search.oninput?.();
    }
  } finally { naming=false; }
}
function cardSource(c) {
  const personal=c.scope==='c2c';
  return html`<span class="source-kind">${personal?'个人':'群聊'}</span><bdi>${personal?c.bot:groupLabel(c)}</bdi>`;
}

function draw(c) {
  return html`<div class="detail ${c.level}">
    <section class="showcase">
      ${c.level==='UR'?html`<svg class="constellation" viewBox="0 0 400 420" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <g fill="none" stroke="#ffddfd" stroke-width=".7" opacity=".38" transform="rotate(-38 200 190)">
          <ellipse cx="200" cy="190" rx="222" ry="92"/><ellipse cx="200" cy="190" rx="227" ry="98" stroke-dasharray="1 7"/>
        </g>
        <g fill="#fff4bc">
          <use href="#foil-star" x="46" y="259"/><use href="#foil-star" transform="translate(355 115) scale(1.24)"/>
          <use href="#foil-star" transform="translate(339 128) scale(.51)"/><use href="#foil-star" transform="translate(46 99) scale(.62)"/>
          <use href="#foil-star" transform="translate(363 312) scale(.58)"/><use href="#foil-star" transform="translate(73 364) scale(.73)"/>
        </g>
      </svg>`:''}
      ${cardFace(c,'mount')}
      ${c.art?html`<button class="original">${icon('zoom')}查看原卡</button>`:''}
    </section>
    <section class="sheet summary">
      <h2>${icon('album')}抽卡详情</h2>
      <div class="title"><strong>${c.title || c.level}</strong> ${stars(c)}</div>
      <span class="serial">${serial(c)}</span>
      <dl>
        <dt>${icon('calendar')}抽卡时间</dt><dd>${c.time}（北京时间）</dd>
        <dt>${icon('cards')}所属卡池</dt><dd>${c.day}<span class="cycle">第 ${c.cycle} 池</span></dd>
        <dt>${icon('leaf')}机器人</dt><dd>${c.bot}</dd>
        <dt>${icon(scopeIcon(c.scope))}抽卡会话</dt><dd>${c.scope==='c2c'?'个人':cardSource(c)}</dd>
      </dl>
    </section>
    ${c.fortune?html`<article class="sheet">
      <h2>${icon('spark')}本次签文</h2>
      <b>${c.fortune.sign}</b><p>${c.fortune.interpretation}</p>
    </article>`:html`<article class="sheet legacy-note">
      ${chibi('night')}<p>很抱歉，旧版没有记录卡片详情噢...</p>
    </article>`}
    ${c.art?html`<dialog aria-label="原卡卡面">${art(c,true)}<button class="primary" data-open="close">关闭</button></dialog>`:''}
  </div>`;
}

function show(markup,previous) {
  main.innerHTML = markup.value;
  fillGroupNames();
  loadArt(main);
  main.setAttribute('aria-busy', 'false');
  motion?.view(main,previous);
}
function notice(message, label, target) {
  if(!viewer)account.hidden=true;
  show(html`<section class="sheet empty"><h2>丛雨丸</h2><p>${message}</p>
    <a class="primary" href="${target}">${label}</a></section>`);
}

class PanelError extends Error {
  constructor(message, status=0) {
    super(message);
    this.status=status;
  }
}
function errorText(err) {
  return err instanceof PanelError ? err.message : '页面数据不完整，请刷新后重试。';
}
// Keep requests bounded even on WebViews without AbortSignal.timeout.
async function apiFetch(endpoint, init={}, read=r=>r) {
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),20000);
  try {
    const options={cache:'no-store',...init,signal:controller.signal};
    if(external) {
      const headers = new Headers(init.headers);
      const token = sessionStorage.getItem(sessionKey);
      if(token) headers.set('Authorization','Bearer '+token);
      Object.assign(options,{headers,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});
    }
    return await read(await fetch(backend+endpoint,options));
  } finally {
    clearTimeout(timer);
  }
}

function loadArt(root) {
  if(external) root.querySelectorAll('img[data-art]').forEach(fetchArt);
}

async function fetchArt(img) {
  const path = img.dataset.art;
  if(!path.startsWith(backend+'art/')) return;
  try {
    const blob=await apiFetch(path.slice(backend.length),{},r=>{
      if(!r.ok || !r.headers.get('content-type')?.startsWith('image/')) throw new Error();
      return r.blob();
    });
    if(!img.isConnected)return;
    const url=URL.createObjectURL(blob);
    img.onload=img.onerror=()=>URL.revokeObjectURL(url);
    img.src=url;
  } catch {
    if(!img.classList.contains('character'))img.alt='暂时无法加载卡面';
  }
}

async function authorize(){
  const login=new URLSearchParams(query);
  login.set('pagePath',path);
  if(external) {
    sessionStorage.removeItem(sessionKey);
    const verifier=btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
      .replace(/\+/g,'-').replace(/\//g,'_').replace(/=/g,'');
    sessionStorage.setItem(proofKey,verifier);
    const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier));
    login.set('challenge',Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join(''));
  }
  location.replace(backend+'auth?'+login);
}

async function connect(){
  const ticket=new URLSearchParams(location.hash.slice(1)).get('ticket');
  if(ticket){
    history.replaceState(null,'',location.pathname+location.search);
    const verifier=sessionStorage.getItem(proofKey);
    sessionStorage.removeItem(proofKey);
    if(!verifier) throw new Error();
    const {token}=await apiFetch('exchange',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({ticket,verifier})},response=>{
        if(!response.ok)throw new Error();
        return response.json();
      });
    if(!token)throw new Error();
    sessionStorage.setItem(sessionKey,token);
  }
  if(!sessionStorage.getItem(sessionKey)){
    await authorize();
    return false;
  }
  return true;
}

async function load() {
  const auth = params.get('auth');
  if (auth==='logout') forgetChoice();
  if (Object.prototype.hasOwnProperty.call(notices, auth)) {
    exit.hidden = nav.hidden = true;
    const retry = new URL(location.href);
    retry.searchParams.delete('auth');
    notice(notices[auth], '重新登录', retry.href);
    return;
  }
  if (!['','stats','profile','shop','more'].includes(path) && !/^draw\/[0-9]{1,19}$/.test(path)) {
    notice('无法打开这个页面。', '返回卡册', home);
    return;
  }
  document.title = '丛雨丸' + (section==='album'?'卡册':titles[section]);
  if(playPages.includes(section))document.querySelector('#page-title').textContent=titles[section];
  loadingPage();
  if(external) {
    try {
      if(!await connect())return;
    } catch {
      notice('登录未完成，请允许网站使用会话存储，并在同一浏览器标签页中重试。','重新登录',url(path,query));
      return;
    }
  }
  navigation(query.get('month'));
  if (playPages.includes(path)) return loadPlay();
  try {
    const data = await request((path || 'album') + '?' + query);
    showViewer(data.viewer);
    navigation(data.month || data.day?.slice(0,7));
    header(data);
    const content={album, stats, draw}[section](data);
    if(section!=='draw'){
      const choices=data.choices;
      const current=choices.find(c=>c.room===activeRoom);
      if(activeRoom && !current)throw new PanelError('当前档案已失效，请重新选择。',403);
      if(current)rememberChoice(current);
      show(html`${chooser(current || null)}${content}`);
      if(section==='album')bindEarlier(data);
      trackActivity(data.companion, Date.parse(data.serverTime)-Date.now());
      bindChoice(main,choices,choice=>{
        const next=new URLSearchParams(query);
        next.delete('page');
        next.set('room',choice?.room || '');
        loadingPage();
        location.assign(url(path,next));
      });
    } else show(content);
    document.querySelector('.original')?.addEventListener('click', () => openDialog(document.querySelector('.detail dialog')));
    document.querySelector('.lookup')?.addEventListener('submit', e => {
      e.preventDefault();
      const input = e.currentTarget.elements.number;
      const number = input.value.trim().replace(/^(?:no\.?\s*|#)/i,'');
      if (!/^[0-9]{1,19}$/.test(number)) {
        input.setCustomValidity('请输入卡片上的数字编号。');
        input.reportValidity();
        input.oninput = () => input.setCustomValidity('');
        return;
      }
      location.assign(url('draw/'+number,query));
    });
  } catch(err) {
    const back = [400,404].includes(err.status) || (activeRoom && err.status===403);
    notice(errorText(err), back ? '返回全部卡册' : '重新加载', back ? home : location.href);
  }
}

if(external) {
  document.querySelector('.brand').href=home;
  exit.addEventListener('submit', async e=>{
    e.preventDefault();
    try {
      const r=await apiFetch('logout',{method:'POST'});
      if(!r.ok) throw new Error();
      sessionStorage.removeItem(sessionKey);
      location.replace('/?auth=logout');
    } catch {
      notice('退出未完成，请重新加载再试。','重新加载',location.href);
    }
  });
}
window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });

const popup = document.querySelector('#popup');
const switcher = document.querySelector('#switcher');
function loadingPage() {
  clearTimeout(ticker);
  motion?.reset();
  main.setAttribute('aria-busy','true');
  main.innerHTML=html`<div class="loading ${section}" role="status" aria-label="正在加载">
    ${section==='draw'?'':html`<div class="loading-scope"></div>`}
    <div></div><div></div>
  </div>`.value;
}
// Browsers that disable storage can still use the same-origin cookie session.
function lastChoice() {
  try { return sessionStorage.getItem(storeKey); } catch { return null; }
}
function rememberChoice(choice) {
  try { sessionStorage.setItem(storeKey,choice.key); } catch { /* URL retains the room. */ }
}
function forgetChoice() {
  try { sessionStorage.removeItem(storeKey); } catch { /* No saved choice. */ }
}
function openDialog(dialog) {
  if(dialog.hasAttribute('open'))return;
  motion?.anchor(dialog);
  if(dialog.showModal)dialog.showModal();
  else dialog.setAttribute('open','');
}
function closeDialog(dialog) {
  if(dialog.close)dialog.close();
  else {
    dialog.removeAttribute('open');
    dialog.dispatchEvent(new Event('close'));
  }
}
const metrics = {health:['健康','heart'], satiety:['饱腹','food'], vitality:['元气','energy'],
                 favor:['好感度','profile'], coin:['金币','coin']};
const tabs = {interact:['互动','heart'], work:['打工','work'], feed:['喂食','food'], date:['约会','leaf']};
const playPages = ['profile','shop','more'];
const storeKey = 'cv-choice';
const cost = n => html`<span class="money">${icon('coin')}${BigInt(n).toLocaleString('zh-CN')}</span>`;
const signed = n => Number(n)>0 ? '+' + n : String(n);
const trigger = (name,label,symbol) => html`<button data-open="${name}">${icon(symbol)}${label}</button>`;
const command = (op,label,value='') => html`<button class="primary" data-op="${op}" data-value="${value}">${label}</button>`;
let game, group = 'interact', category = location.hash==='#feed'?'食物':'全部', busy = false, offset = 0, ticker;
let cursor = '', dialogVersion = 0;
function buttonGroup(options, active) {
  return html`<div class="segments">${Object.entries(options).map(([key,[label,symbol]]) =>
    html`<button data-tab="${key}" aria-pressed="${key===active}"><i aria-hidden="true"></i>${icon(key===active?'check':symbol)}${label}</button>`)}</div>`;
}
function selectTab(button) {
  const current=button.parentElement.querySelector('[aria-pressed=true]');
  const start=current.querySelector('i').getBoundingClientRect();
  current.setAttribute('aria-pressed','false');
  button.setAttribute('aria-pressed','true');
  if(button.dataset.tab){
    const options=section==='shop'?categories:tabs;
    current.querySelector('use').setAttribute('href','#'+options[current.dataset.tab][1]);
    button.querySelector('use').setAttribute('href','#check');
  }
  motion?.slide(start,button.querySelector('i'));
  return button.compareDocumentPosition(current)&Node.DOCUMENT_POSITION_PRECEDING ? 1 : -1;
}
function selectedChoice(){
  return game.choices.find(c=>c.key===game.key);
}
function chosen(){
  const c=selectedChoice();
  return c.scope==='c2c'?c.bot:groupLabel(c);
}
function targetLabel() {
  const c=selectedChoice();
  return html`<span class="target">${icon(scopeIcon(c.scope))}<bdi>${profileName(c)}</bdi>
    <small>${c.bot}</small></span>`;
}
function profileName(c) {
  if(!c)return '全部抽卡记录';
  if(!c.source)return c.label;
  return c.scope==='c2c'?'我的丛雨':groupLabel(c);
}
function profileMark(c) {
  if(!c)return html`<span class="profile-mark collection">${icon('cards')}</span>`;
  if(c.scope==='c2c')return myFace();
  const pose=['start','摸摸','教导','玩耍','抱抱','亲亲'][c.level || 0];
  return html`<span class="profile-mark">${chibi(pose)}<i>${icon('people')}</i></span>`;
}
function chooser(current=selectedChoice()) {
  const hint=current?.profile===null?'尚未领养':'养成档案';
  return html`<section class="profile-picker">
    <button class="current-profile" aria-haspopup="dialog">
      ${profileMark(current)}
      <span class="profile-copy"><small>${hint}${current?.bot?html`<span class="bot-name">${icon('leaf')}${current.bot}</span>`:''}</small>
        <b>${profileName(current)}</b></span>
      <span class="change-profile">切换档案${icon('down')}</span>
    </button>
    ${playPages.includes(section)?html`<button class="refresh" aria-label="刷新档案" data-open="refresh">${icon('refresh')}</button>`:''}
  </section>`;
}
// Keep the server's settled favor order. Linked conversations share a profile,
// but each remains a distinct target for drawing cards and managing bindings.
function profileGroups(choices) {
  const groups=new Map();
  for(const [index,c] of choices.entries()) {
    const id=c.profile || c.key;
    if(!groups.has(id))groups.set(id,[]);
    groups.get(id).push(index);
  }
  return [...groups.values()];
}
function profileRow(choices,indices,current) {
  const active=indices.find(i=>choices[i].room===current);
  const selected=active!==undefined;
  const index=selected?active:indices[0];
  const c=choices[index];
  const shared=indices.length>1;
  const subtitle=html`<small>${c.level!=null?html`<span class="level">Lv. ${c.level}</span>`:''}
    <bdi>${c.bot}</bdi>${shared?html`<span class="linked-count" aria-label="${indices.length} 个关联会话">${icon('link')}${indices.length}</span>`:''}</small>`;
  const body=html`${profileMark(c)}
    <span class="profile-copy"><b>${profileName(c)}</b>${subtitle}</span>
    ${c.favor!=null?html`<span class="profile-favor" aria-label="好感度 ${c.favor}">${icon('heart')}${BigInt(c.favor).toLocaleString('zh-CN')}</span>`
      :c.profile===null?html`<small>待领养</small>`:''}
    ${icon(shared?'down':selected?'check':'next')}`;
  if(!shared)return html`<button class="profile-row" data-index="${index}" aria-pressed="${selected}">${body}</button>`;
  return html`<details class="linked-profile" ${selected?'open':''}>
    <summary class="profile-row">${body}</summary>
    ${indices.map(i=>html`<button data-index="${i}" aria-pressed="${i===active}">
      ${icon(scopeIcon(choices[i].scope))}<span>${profileName(choices[i])}</span>${i===active?icon('check'):''}</button>`)}
  </details>`;
}
function chooseProfile(choices,current,onChange,records) {
  const groups=profileGroups(choices);
  switcher.innerHTML=html`<div class="viewer-banner">
    ${myFace()}<div><strong><bdi>${viewer.nickname}</bdi></strong></div>
    ${icon('petals')}<button aria-label="关闭档案选择">${icon('close')}</button></div>
    <div class="picker-heading"><h2 id="switcher-title">养成档案</h2>
      <small class="sort-hint">${icon('descending')}好感度从高到低</small></div>
    ${choices.length>5?html`<label class="profile-search">${icon('search')}<input type="search" placeholder="查找档案或机器人" aria-label="查找档案或机器人"></label>`:''}
    ${records?html`<button class="all-records" data-all aria-pressed="${!current}">${icon('cards')}全部抽卡记录${!current?icon('check'):''}</button>`:''}
    <div class="profile-list">${groups.map(indices=>profileRow(choices,indices,current))}</div>
    <p hidden>没有匹配的档案</p>`.value;
  switcher.onclick=e=>{
    const button=e.target.closest('button');
    if(!button)return;
    closeDialog(switcher);
    if(button.hasAttribute('data-all')) {
      if(current)onChange(null);
    } else if(button.hasAttribute('data-index')) {
      const c=choices[button.dataset.index];
      if(c.room!==current)onChange(c);
    }
  };
  const input=switcher.querySelector('input');
  if(input)input.oninput=()=>{
    const search=input.value.trim().toLowerCase();
    const rows=switcher.querySelectorAll('.profile-list > *');
    rows.forEach((row,i)=>{
      row.hidden=!groups[i].some(j=>{
        const c=choices[j];
        return [c.bot,c.scope==='c2c'?'我的丛雨 '+viewer.nickname:knownNames.get(c.room) || c.source || c.label]
          .join(' ').toLowerCase().includes(search);
      });
      if(row.tagName==='DETAILS')row.open=Boolean(search)||groups[i].some(j=>choices[j].room===current);
    });
    switcher.querySelector('p').hidden=Array.from(rows).some(row=>!row.hidden);
  };
  openDialog(switcher);
  fillGroupNames();
  switcher.scrollTop=0;
  motion?.reveal(switcher.querySelectorAll('.profile-list > *'));
}
function bindChoice(container,choices=game.choices,onChange=c=>loadPlay(c)) {
  const current=container===popup?selectedChoice().room:activeRoom;
  const records=container===main && !playPages.includes(section);
  container.querySelector('.current-profile').onclick=()=>{
    if(!busy)chooseProfile(choices,current,onChange,records);
  };
}
function meters(p) {
  return html`<section class="meters">${['health','satiety','vitality'].map(k=>
    html`<div class="${k}"><span>${icon(metrics[k][1])}${metrics[k][0]}</span><strong>${p[k]}</strong>
      ${progress(p[k], k==='satiety'?200:100, metrics[k][0])}</div>`)}</section>`;
}
function presence(p) {
  if(p.status!=='active')return html`<div class="presence">${icon('moon')}${p.status==='dead'?'等待复活':'已停用'}</div>`;
  const care = {sick:['heart','身体不适'], hungry:['food','肚子饿了'], tired:['energy','有点累了']}[condition(p)];
  if(care)return html`<div class="presence care">${icon(care[0])}${care[1]}</div>`;
  return html`<div class="presence"><i></i>${p.action || '空闲中'}</div>`;
}
function dashboard(p) {
  return html`<div class="dashboard">
    <section class="grove companion">${character(p)}
      <div class="hero-content">
        ${presence(p)}
        <h2>丛雨 <small>Lv. ${p.level}</small></h2>
        <div class="affection">${icon('heart')}好感度 <b>${p.favor}</b></div>
        ${p.status==='active'?html`<div class="greetings">${trigger('morning','早安','sun')}${trigger('night','晚安','moon')}</div>`:''}
      </div>
    </section>
    <aside>
      <div class="wallet"><span>${icon('coin')}金币 <b>${BigInt(p.coin).toLocaleString('zh-CN')}</b></span>
        <a href="${url('shop')}">${icon('shop')}商店${icon('next')}</a></div>
      ${meters(p)}
      <div class="shortcuts">${trigger('draw','今日抽卡','spark')}${trigger('pool','卡池','cards')}${trigger('ranking','贡献榜','trophy')}</div>
    </aside>
  </div>`;
}
function needProfile() {
  const dead = game.state?.status==='dead';
  return html`<section class="sheet empty welcome">${chibi(dead?'night':'start')}
    <h2>${dead?'丛雨需要恢复':game.state?'档案已停用':'还没有领养丛雨'}</h2>
    ${dead?html`<p>载入存档可恢复到 ${game.state.checkpoint} 好感度。金币会保留。</p>
      <div class="choices">${trigger('checkpoint','载入存档','book')}${game.state.level===1?trigger('readopt','重新领养','refresh'):''}${trigger('revive','广告复活','heart')}</div>`
    :!game.state?html`<p>在「${chosen()}」领养丛雨，开始互动、打工和约会。</p>
      <div class="choices">${trigger('start','开始养成','heart')}${game.manager?trigger('bind','使用绑定码','link'):''}${trigger('draw','今日抽卡','cards')}</div>`:''}
    </section>`;
}
function effects(data, detailed=false) {
  return html`<div class="effects${detailed?' detailed':''}">${['coin','favor','health','satiety','vitality'].map(k => {
    const range = k==='favor' && 'min' in data;
    const from = range ? data.min : data[k];
    const to = range ? data.max : from;
    if(!Number(from) && !Number(to))return '';
    const delta = from===to ? signed(from)
      : html`${signed(from)}<i>~</i>${from>0?to:signed(to)}`;
    return html`<span class="${k}" title="${metrics[k][0]}">${icon(metrics[k][1])}${detailed?metrics[k][0]:''}<b>${delta}</b></span>`;
  })}</div>`;
}
// Each atlas is read from left to right. The activity names stay independent
// of server ordering, which can change when new activities are introduced.
const stickers = new Map(Object.entries({
  work:['搬砖','仓库管理员','图书管理员','快递员','厨师','清洁工'],
  date:['祖父家','穗织神社','穗织学校','商业街','饭店','后山'],
  interact:['摸摸','抱抱','亲亲','玩耍','教导','锻炼','学习','morning','night'],
  shop:['食物','零食','药品','礼物','lottery','start'],
  goods1:['香煎牛仔骨','西冷牛排','辣子鸡','酸菜鱼','东坡肉','红烧狮子头','红烧牛肉','华夫饼','罗宋汤','麻婆豆腐','烧鹅','盐炖鸡'],
  goods2:['芝士虾','纸包鸡','梅菜扣肉','粽子','意大利面','香翅','披萨','鸡腿','汉堡','吐司','凉豆腐','三明治'],
  goods3:['泡面','核桃','火腿肠','花生米','戒指糖','辣条','冰棍','999感冒药','布洛芬胶囊'],
  goods4:['阿司匹林','维生素片','aiPhone','Xfox','新衣服','漫画']
}).flatMap(([sheet,names])=>{
  const cols=names.length===12?4:3;
  return names.map((name,i)=>[name,`atlas-${sheet} col-${i%cols} row-${Math.floor(i/cols)}`]);
}));
function chibi(name, extra='') {
  const tile=stickers.get(name);
  return tile ? html`<span aria-hidden="true" class="chibi ${tile} ${extra}"></span>` : '';
}
function taskList() {
  const p=game.state;
  return html`<div class="section-title"><h2>日常安排</h2>${buttonGroup(tabs, group)}</div>
    ${p.until?html`<div class="cooldown">${icon('clock')}${p.action} <time></time></div>`:''}
    <div class="tasks">${taskButtons()}</div>`;
}
function taskButtons(){
  const p=game.state;
  return game.actions.filter(a=>a.kind===group).map(a => {
      const lock = a.kind==='date' && p.level<4 ? 'Lv. 4 解锁' :
        a.required && Number(p.favor)<a.required ? '需要 '+a.required+' 好感度' : '';
      return html`<button data-open="action" data-name="${a.name}" class="task" ${lock?'disabled':''}>
        ${chibi(a.name)}
        <div><b>${a.name}</b><small>${icon('clock')}${a.minutes} 分钟</small>
        ${lock?html`<small>${lock}</small>`:effects(a)}</div>${icon('next')}</button>`;
    });
}
const categories = {全部:['全部','shop'],食物:['食物','food'],零食:['零食','star'],药品:['药品','profile'],礼物:['礼物','gift']};
function benefit(i) {
  return i.health?'健康 +'+i.health:i.favor?'好感度 +'+i.favor:i.category==='零食'?'补充元气与饱腹':'投喂后增加饱腹';
}
function itemArt(i) {
  return html`<span class="item-art" data-type="${i.category}" aria-hidden="true">${chibi(i.name) || chibi(i.category)}</span>`;
}
function shop() {
  const p=game.state;
  return p?.status!=='active' ? needProfile() : html`
    <div class="market">
      <section><div><small>可用金币</small><h2>${cost(p.coin)}</h2>${trigger('reward','获取激励','spark')}</div>
        ${chibi('start')}</section>
      <section><div><h2>幸运抽奖</h2><button data-open="odds">查看概率 ${icon('next')}</button>
        ${trigger('lottery',game.price+' 金币抽一次','gift')}</div>${chibi('lottery')}</section>
    </div>
    <div class="section-title"><h2>今日商品</h2>${buttonGroup(categories, category)}</div>
    <div class="goods">${itemButtons()}</div>`;
}
function itemButtons(){
  return game.goods.filter(i=>category==='全部'||category===i.category).map(i=>
      html`<button class="item" data-open="buy" data-name="${i.name}">${itemArt(i)}
        <b>${i.name}</b><small>${benefit(i)}</small><div>${cost(i.price)}<i>＋</i></div></button>`);
}
function more() {
  const p=game.state;
  return html`
    <div class="extras">
      <section class="voices"><h2>随机丛雨</h2>
        ${chibi('玩耍')}
        <div>${trigger('picture','表情包','album')}${trigger('voice','丛雨语录','music')}</div></section>
      <section><h2>每日陪伴</h2>${p?.status==='active'?html`${trigger('morning','早安','sun')}${trigger('night','晚安','moon')}`:''}
        ${p?trigger('draw','今日抽卡','spark'):''}${trigger('pool','卡池','cards')}${p?trigger('ranking','贡献榜','trophy'):''}</section>
      <section><h2>养成管理</h2>
        ${!game.manager?html`<p>群主和管理员可以管理该群的档案。</p>`:p?html`
          ${trigger('code','获取绑定码','link')}${trigger('bind','使用绑定码','link')}
          ${trigger('phone','绑定手机号','profile')}
          <button data-open="recall">${icon('clock')}自动撤回<span class="setting-state" data-enabled="${p.autoDelete}">${p.autoDelete?'已开启':'已关闭'}</span></button>
          ${trigger('unbind','解除绑定','close')}`:''}
        ${trigger('help','养成说明','info')}</section>
    </div>${p?.status!=='active'?needProfile():''}`;
}
function renderPlay(previous) {
  const p=game.state;
  const content=section==='profile' ? html`${p?dashboard(p):''}
    ${p?.status==='active'?taskList():needProfile()}` : section==='shop'?shop():more();
  show(html`${chooser()}${content}`,previous);
  bindChoice(main);
  if(section==='profile')trackActivity(p,offset);
}

function trackActivity(p,clockOffset) {
  clearTimeout(ticker);
  if(p?.status!=='active' || !p.until)return;
  const end = Date.parse(p.until)-(clockOffset || 0);
  const time = main.querySelector('.cooldown time');
  function tick() {
    const left=end-Date.now();
    if(left>0){
      const seconds=Math.ceil(left/1000);
      if(time)time.textContent='剩余 '+Math.floor(seconds/60)+' 分 '+seconds%60+' 秒';
      ticker=setTimeout(tick,time?Math.min(1000,left):left);
      return;
    }
    p.action=p.activity=p.until=null;
    if(time)time.textContent='已结束，可以安排新活动';
    const badge=main.querySelector('.presence');
    if(badge)badge.outerHTML=presence(p).value;
    const img=main.querySelector('.character');
    if(img && img.src!==standee(p))img.outerHTML=character(p).value;
    motion?.reveal(main.querySelectorAll('.presence,.cooldown'));
  }
  tick();
}


function modal(title, content) {
  dialogVersion++;
  const height=popup.open?popup.offsetHeight:0;
  popup.innerHTML = html`<div class="modal-title"><h2 id="popup-title">${title}</h2>
    <button data-open="close" aria-label="关闭弹窗">${icon('close')}</button></div>${content}`.value;
  loadArt(popup);
  openDialog(popup);
  fillGroupNames();
  popup.scrollTop=0;
  motion?.dialogContent(popup,height);
}
function loadingModal(title) {
  modal(title,html`<div class="loading" role="status" aria-label="正在加载"><div></div></div>`);
  return dialogVersion;
}
async function request(endpoint, body) {
  let result;
  try {
    const options=body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{};
    result=await apiFetch('api/'+endpoint,options,async response=>({
      status:response.status,ok:response.ok,data:await response.json().catch(()=>null)
    }));
  } catch {
    throw new PanelError(body?'网络中断，请先刷新确认操作结果。':'连接超时或网络中断，请重新加载。');
  }
  const {status,ok,data}=result;
  if(status===401) {
    await authorize();
    throw new PanelError('正在重新授权…',status);
  }
  if(!ok || !data)throw new PanelError(data?.message || (body?'操作结果暂时无法确认，请刷新后查看。':'服务暂不可用，请稍后重试。'),status);
  return data;
}
function playEndpoint(tab,key,room) {
  const args=new URLSearchParams();
  if(key)args.set('key',key);
  if(room)args.set('room',room);
  const search=args.toString();
  return 'play/'+tab+(search?'?'+search:'');
}
function setRoom(room) {
  if(activeRoom===room)return;
  activeRoom=room;
  if(room)query.set('room',room);
  else query.delete('room');
  history.replaceState(null,'',url(path,query)+location.hash);
  navigation();
}
async function loadPlay(choice,{refreshing=false,reselect=false}={}) {
  const picking=!playPages.includes(section);
  const stamp=picking?loadingModal('今日抽卡'):null;
  const room=reselect?'':choice?.room || activeRoom;
  const saved=!room && !choice && lastChoice();
  const key=choice?.key || saved;
  const tab=picking?'profile':section;
  if(!picking && !refreshing){
    loadingPage();
    if(choice || reselect)setRoom(room);
  }
  try {
    let next;
    try {
      next=await request(playEndpoint(tab,key,room));
    } catch(err) {
      // A saved preference can expire. A link or explicit selection must never
      // silently fall back to a different conversation.
      if(!saved || err.status!==403)throw err;
      forgetChoice();
      next=await request(playEndpoint(tab));
    }
    if(picking && (stamp!==dialogVersion || !popup.hasAttribute('open')))return;
    const current=next.choices.find(c=>c.key===next.key);
    if(!current?.key || !current.room || !next.revision || next.state===undefined ||
       (room && current.room!==room) ||
       (choice && current.key!==choice.key))throw new PanelError('档案已变更，请重新选择。',403);
    const previous=refreshing && game?.key===next.key ? game.state : null;
    game=next;
    // Older profile responses already include the action catalog.
    if(game.state?.action && !game.state.activity){
      game.state.activity=game.actions?.find(a=>a.name===game.state.action)?.kind;
    }
    showViewer(next.viewer);
    offset=Date.parse(game.serverTime)-Date.now();
    if(picking) {
      modal('今日抽卡',html`${chooser()}<p>每个会话每天可抽一次，今天抽过会直接打开对应卡片。</p>${command('draw','抽取今日卡片')}`);
      bindChoice(popup);
    } else {
      setRoom(current.room);
      rememberChoice(current);
      renderPlay(previous);
    }
    if(reselect)chooseProfile(next.choices,current.room,c=>loadPlay(c),false);
  } catch(err) {
    if(picking && (stamp!==dialogVersion || !popup.hasAttribute('open')))return;
    const content=html`<p role="alert">${errorText(err)}</p><div class="choices">
      <button type="button" class="retry">${icon('refresh')}重新加载</button>
      ${room?html`<button type="button" class="reset-room">${icon('book')}查看可用档案</button>`:''}</div>`;
    if(picking)modal('暂时无法读取养成档案',content);
    else {
      if(!viewer)account.hidden=true;
      show(html`<section class="sheet empty"><h2>暂时无法读取养成档案</h2>${content}</section>`);
    }
    const container=picking?popup:main;
    container.querySelector('.retry').onclick=()=>loadPlay(choice,{reselect});
    const reset=container.querySelector('.reset-room');
    if(reset)reset.onclick=()=>{
      forgetChoice();
      loadPlay(undefined,{reselect:true});
    };
  }
}
const confirmActions = {
  start:['开始养成','在当前会话领养丛雨。'],
  checkpoint:['载入存档','好感度恢复到最近的存档点，保留金币和抽卡记录。'],
  readopt:['重新领养','好感度将清零，金币保留。此操作无法撤销。'],
  unbind:['解除绑定','此会话将无法再访问这份档案。建议先获取绑定码。'],
  code:['获取绑定码','绑定码仅供本人在同一机器人下共享档案，切勿转发。'],
  draw:['今日抽卡','每个会话每天可抽一次，已抽过会打开今天的记录。']
};
function confirmDialog(op, title, content, value='', label='确认') {
  modal(title,html`${targetLabel()}${content}${command(op,label,value)}`);
}
function poolView(data) {
  return html`<div class="pool-count"><b>今日第 ${data.cycle} 池</b><span>剩余 ${data.left} / ${data.size} 张</span></div>
    ${progress(data.left,data.size,'卡池剩余')}<p>本会话累计 ${data.total} 张，含 ${data.rare} 张 UR。你已连续抽卡 ${data.streak} 天。</p>
    <div class="pool">${data.cards.map(c=>{
      const body=html`${cardFace(c,'mini')}<b>${c.title || '旧版卡片'}</b><small class="${c.level}">${c.level}${icon('star')}${c.stars}</small>`;
      return c.number?html`<a href="${url('draw/'+c.number)}">${body}</a>`:html`<div>${body}</div>`;
    })}</div>${command('draw','今日抽卡')}`;
}
async function openInfo(op) {
  const title = {ranking:'贡献榜',pool:'当前卡池',reward:'金币激励',revive:'广告复活'}[op];
  const version=loadingModal(title);
  const ad=['reward','revive'].includes(op);
  let data;
  try {
    data=await request(playEndpoint(ad?'reward':op,game.key,selectedChoice().room));
  } catch(err) {
    if(version===dialogVersion && popup.hasAttribute('open'))
      modal(title,html`<p role="alert">${errorText(err)}</p>${trigger(op,'重新加载','refresh')}`);
    return;
  }
  if (version!==dialogVersion||!popup.hasAttribute('open')) return;
  if(ad) {
    const text=op==='reward'?'/激励':'/广告复活';
    modal(title,html`<strong>今天还可发送 ${data.remaining} 次激励</strong><p>${data.pending?'已有待观看的激励，请到机器人私聊查看。':!data.remaining?'今日次数已用完，明天再来吧。':
      html`在「${chosen()}」发出指令，再到 QQ 机器人私聊观看广告，奖励在平台确认后到账。`}</p>
      ${data.pending||!data.remaining?'':html`<button class="copy" data-copy="${text}">复制指令 ${text}</button>`}
      ${trigger('refresh','刷新档案','refresh')}`);
  } else if(op==='pool') modal(title,poolView(data));
  else showRanking(data);
}
function showRanking(data) {
  const boards={favor:['好感度','heart'],coins:['金币','coin']};
  const keys=Object.keys(boards);
  const initial=data.favor.length || !data.coins.length?'favor':'coins';
  modal(html`${icon('trophy')}贡献榜`,html`${targetLabel()}
    <div class="rank-tabs" role="group" aria-label="贡献类型">${keys.map(key=>html`
      <button data-board="${key}" aria-pressed="${initial===key}"><i aria-hidden="true"></i>${icon(boards[key][1])}${boards[key][0]}</button>`)}</div>
    ${keys.map(key=>html`<section class="leaderboard ${key}" aria-label="${boards[key][0]}贡献" ${initial===key?'':'hidden'}>
      ${data[key].length?data[key].map((r,i)=>html`<div class="contributor ${r.self?'mine':''}">
        <span class="place">${i+1}</span>${face(r.name,null,Boolean(r.avatar))}
        <bdi>${r.name}</bdi>${r.self?html`<small>我</small>`:''}
        <strong>${icon(boards[key][1])}${signed(r.value)}</strong>
      </div>`):html`<div class="no-rank">${chibi('start')}暂无贡献记录</div>`}
    </section>`)}`);
  const tabs=popup.querySelectorAll('[data-board]');
  for(const button of tabs)button.onclick=()=>{
    if(button.getAttribute('aria-pressed')==='true')return;
    const height=popup.offsetHeight;
    const direction=selectTab(button);
    for(const board of popup.querySelectorAll('.leaderboard'))board.hidden=!board.classList.contains(button.dataset.board);
    motion?.dialogContent(popup,height,direction);
  };
  const rows=keys.flatMap(key=>data[key]);
  if(rows.some(r=>r.avatar))loadRankPortraits(rows,dialogVersion);
}
async function loadRankPortraits(rows,version) {
  const endpoint=playEndpoint('portraits',game.key,selectedChoice().room);
  const portraits=await apiFetch('api/'+endpoint,{},r=>r.ok?r.json():null).catch(()=>null);
  if(version!==dialogVersion || !popup.hasAttribute('open'))return;
  popup.querySelectorAll('.contributor .member-face').forEach((el,i)=>{
    const row=rows[i];
    const src=portraits?.[row.avatar];
    el.outerHTML=(typeof src==='string' && src.startsWith('data:image/jpeg;base64,')
      ? face(row.name,src) : row.self?myFace():face(row.name)).value;
  });
}
function mediaView(data) {
  cursor=data.cursor || '';
  modal(cursor?'丛雨语录':'随机表情包',html`
    ${data.image?html`<img class="media" src="${data.image}" alt="丛雨">`:''}
    ${cursor?html`<p>${data.chinese}</p><small>${data.japanese}</small>
      ${data.audio?html`<audio controls src="${data.audio}"></audio>`:html`<p>语音暂不可用。</p>`}
      <div class="choices">${command('previous','上一句',cursor)}${command('voice','随机一句')}${command('next','下一句',cursor)}</div>`:command('picture','换一张')}`);
}
async function openAction(op,name) {
  if(op==='close')return closeDialog(popup.hasAttribute('open')?popup:main.querySelector('dialog'));
  if(op==='refresh') { if(popup.hasAttribute('open'))closeDialog(popup);return loadPlay(); }
  if(op==='pick') return loadPlay();
  if(['ranking','pool','reward','revive'].includes(op)) return openInfo(op);
  if(op==='picture') return submit(op);
  if(op==='help') return modal('养成说明',html`<p>在页面顶部切换养成档案。互动、金币和购买都使用选中的档案。通过绑定码共享的档案只显示一次，展开后可选择关联会话，抽卡仍按会话分别记录。</p>
    <p>通过互动增加好感度，打工获取金币。元气越低，行动耗时越长。好感度超过 2000 后可约会。</p>
    <p>饱腹会随时间下降，过低会损失健康。可到商店喂食、用药、送礼，或每天向丛雨道早晚安。</p>`);
  if(op==='voice'||op==='phone'||op==='bind') {
    const [title,label,description]={
      voice:['丛雨语录','搜索台词','输入中文或日文关键词，留空随机播放。'],
      phone:['绑定手机号','手机号','仅保存手机号摘要。若该号码已绑定其他档案，将改绑到当前档案。'],
      bind:['使用绑定码','一次性绑定码','当前会话将切换到绑定码对应的档案，原有绑定会被替换。']
    }[op];
    return modal(title,html`${targetLabel()}<p>${description}</p>
      <form class="entry" data-entry="${op}" autocomplete="off">
        <input type="${op==='phone'?'tel':'text'}" aria-label="${label}" placeholder="${label}" maxlength="96" ${op==='voice'?'':'required'}>
        <button class="primary">${op==='voice'?'查找':'确认绑定'}</button></form>`);
  }
  if(op==='recall'){
    const auto=game.state.autoDelete;
    return confirmDialog(op,(auto?'关闭':'开启')+'自动撤回',html`<p>开启后，QQ 养成消息将在 8 秒后自动撤回。</p>`,auto?'off':'on');
  }
  if(op==='action'){
    const a=game.actions.find(x=>x.name===name);
    return confirmDialog(op,html`${icon(tabs[a.kind][1])}${name}`,html`${chibi(name)}
      <p>预计耗时 ${a.minutes} 分钟，期间无法安排其他活动。</p>
      ${effects(a,true)}`,name,'开始'+tabs[a.kind][0]);
  }
  if(op==='morning'||op==='night'){
    const morning=op==='morning', title=morning?'早安':'晚安';
    return confirmDialog(op,title,html`${chibi(op)}
      <div class="time-window ${op}">
        <span>${icon(morning?'sun':'moon')}北京时间</span>
        <time>${morning?'04:00':'20:00'}</time>${icon('arrow')}
        ${morning?'':html`<small>次日</small>`}<time>${morning?'12:00':'04:00'}</time>
      </div>
      ${morning?html`<p>上次道晚安后的 24 小时内说早安，可以恢复元气。</p>`:''}`,'',title);
  }
  if(op==='buy'){
    const item=game.goods.find(i=>i.name===name);
    const verb=item.category==='食物'||item.category==='零食'?'喂食':'购买';
    return confirmDialog(op,name,html`${chibi(item.name) || chibi(item.category)}<p>${benefit(item)}，购买后立即使用。</p>
      <div class="rank">当前余额${cost(game.state.coin)}</div>`,name,html`${verb}${cost(item.price)}`);
  }
  if(op==='odds') return modal('奖品概率',html`${game.prizes.map(i=>html`<div class="rank">${i.name}<b>${i.chance}</b></div>`)}`);
  if(op==='lottery')return confirmDialog(op,'幸运抽奖',html`${chibi(op)}<p>每次获得一件商品并立即使用，可能抽到食物或礼物。</p>`,'','花费 '+game.price+' 金币');
  const [title,description]=confirmActions[op];
  confirmDialog(op,title,html`${chibi(op)}<p>${description}</p>`,'',title);
}
async function submit(op,value='') {
  if(busy) return;
  busy=true;
  const media=['picture','voice','previous','next'].includes(op);
  loadingModal(media?'正在查找':'正在处理');
  try {
    const id=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
    const result=await request('operate',{id,op,value,key:game.key,revision:game.revision});
    if(result.number) return location.assign(url('draw/'+result.number,{room:selectedChoice().room}));
    if(media) return mediaView(result);
    const scene=op==='action'?value:op==='buy'?game.goods.find(i=>i.name===value)?.category:
      ['readopt','checkpoint'].includes(op)?'start':op;
    await loadPlay(selectedChoice(),{refreshing:true});
    modal(result.title || (result.changes?result.message:'操作完成'),html`
      ${chibi(scene,'feedback')}
      ${result.changes?html`${effects(result.changes)}<div class="rank">剩余金币${cost(result.balance)}</div>`:html`<p>${result.message}</p>`}
      ${result.code?html`<button class="copy" data-copy="${result.code}">${result.code}</button>`:''}
      <button class="primary" data-open="close">知道了</button>`);
  } catch(err) {
    if(!media && playPages.includes(section))await loadPlay(selectedChoice(),{refreshing:true});
    modal(media?'素材暂不可用':'操作提示',html`<p>${errorText(err)}</p>${media&&op!=='picture'?trigger('voice','重新搜索','search'):''}`);
  } finally {busy=false;}
}
popup.addEventListener('cancel',e=>{if(busy)e.preventDefault()});
popup.addEventListener('close',()=>{
  if(popup.hasAttribute('open'))return;
  const closed=++dialogVersion;
  popup.querySelector('audio')?.pause();
  const clear=()=>{if(closed===dialogVersion)popup.innerHTML='';};
  if(motion)motion.afterClose(popup,clear);else clear();
});
popup.addEventListener('submit',e=>{
  e.preventDefault();
  submit(e.target.dataset.entry,e.target.querySelector('input').value.trim());
});
document.addEventListener('click',async e=>{
  const b=e.target.closest('button');
  if(!b||busy)return;
  const {open,op,value,tab,name,copy}=b.dataset;
  try {
    if(copy){
      await navigator.clipboard.writeText(copy);
      b.textContent='已复制';
      setTimeout(()=>{b.textContent=copy;},1500);
    } else if(tab){
      if(tab==='feed') return location.assign(url('shop')+'#feed');
      if(b.getAttribute('aria-pressed')==='true')return;
      const direction=selectTab(b);
      const shopTab=section==='shop';
      if(shopTab)category=tab;else group=tab;
      const list=main.querySelector(shopTab?'.goods':'.tasks');
      list.innerHTML=escape(shopTab?itemButtons():taskButtons());
      motion?.list(list,direction);
      b.focus({preventScroll:true});
    } else if(open)await openAction(open,name);
    else if(op)await submit(op,value);
  } catch(err){
    if(copy)b.textContent=copy;
    else modal('暂时无法打开',html`<p>${errorText(err)}</p>`);
  }
});
load().catch(()=>notice('页面未能打开，请重试或使用系统浏览器。','重新加载',location.href));
