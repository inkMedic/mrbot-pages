// The standalone upload has an index page at the site root and needs no SPA rewrite.
const external = document.documentElement.hasAttribute('data-standalone') || location.origin === 'https://msbot.nappig.com';
const home = external ? '/' : new URL('../',import.meta.url).pathname;
const backend = external ? 'https://apis.nappig.com/ytgame/cultivation/remote/' : home;
const proofKey = 'cv-proof';
let awaitingCookie = false;
// QQ may pass its transparent navigation hint in the URL or a hash route.
// Keep the hint on browser destinations, separate from API filters.
const hashQuery=location.hash.indexOf('?');
const navAlpha=new URLSearchParams(location.search).get('_nav_alpha')==='0' ||
  (hashQuery>=0 && new URLSearchParams(location.hash.slice(hashQuery+1)).get('_nav_alpha')==='0');
const qqNavigation=navAlpha && /QQ/i.test(navigator.userAgent);
const portrait=matchMedia('(orientation: portrait)');
const initialTitle=document.title;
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
import('./motion.js?v=20261231-12').then(module=>{
  motion=module;
  if(main.getAttribute('aria-busy')==='false')motion.view(main);
}).catch(()=>{});
const nav = document.querySelector('nav');
const exit = document.querySelector('header form');
const tabOrder = ['profile','shop','album','stats','more'];
const pages = new Map();
const reuseMs = 60_000;
let path, section, query, activeRoom, routeVersion=0, direction=0;

function pagePath(target) {
  if(target.origin!==location.origin)return null;
  if(external ? target.pathname!==home : !target.pathname.startsWith(home))return null;
  const page=external ? target.searchParams.get('pagePath') || '' : target.pathname.slice(home.length).replace(/\/$/,'');
  return ['', 'stats', 'profile', 'shop', 'more'].includes(page) || /^draw\/[0-9]{1,19}$/.test(page) ? page : null;
}
function readRoute(target) {
  path=pagePath(target);
  section=path.startsWith('draw/')?'draw':path || 'album';
  query=new URLSearchParams();
  for(const key of ['month','level','page','room']){
    if(target.searchParams.has(key))query.set(key,target.searchParams.get(key));
  }
  activeRoom=query.get('room') || '';
  if(!activeRoom)query.delete('room');
  const open=target.searchParams.get('open');
  if(section==='more' && activeRoom && ['notifications','welcome'].includes(open) && target.searchParams.getAll('open').length===1){
    query.set('open',open);
  }
}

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
  if(navAlpha)args.set('_nav_alpha','0');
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
const cardSeals = new Map([
  ['SR', html`<svg class="sr-seal" viewBox="0 0 416 426" role="img" aria-label="SR"><use href="#sr-seal"/></svg>`],
  ['UR', html`<svg class="ur-seal" viewBox="0 0 140 140" role="img" aria-label="UR"><use href="#ur-seal"/></svg>`],
]);
// The framed preview is separate. NY artwork already includes its own print.
function cardFace(c, size) {
  const framed=c.art && c.level!=='NY';
  const seal=framed && cardSeals.get(c.level);
  return html`<span class="${size} ${c.level} ${framed?'framed':''}">
    <span class="card-print">
      ${art(c)}
      ${size==='illustration'?html`<span class="foil">${stars(c)}${seal?'':icon('zoom')}</span>`:''}
      ${seal || (size!=='mini' && c.level!=='NY'?html`<b class="ribbon">${c.level}</b>`:'')}
    </span>
    ${framed && c.level==='UR' && size==='mount'?html`<span class="glints" aria-hidden="true"><i></i><i></i><i></i><i></i></span>`:''}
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
document.addEventListener('error',e=>{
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
  if(viewer && viewer.nickname!==nickname){
    pages.clear();
    knownNames.clear();
  }
  viewer={nickname,portrait,pending:portrait,src:null};
  account.hidden=false;
  account.setAttribute('aria-busy','false');
  account.removeAttribute('aria-label');
  account.innerHTML=html`${myFace()}<bdi>${nickname}</bdi>`.value;
  if(portrait)loadPortrait(viewer);
}

function navigation(month) {
  document.querySelector('.brand').href=url('');
  if(!nav.childElementCount){
    nav.innerHTML=tabOrder.map(key=>html`<a data-page="${key}" aria-label="${titles[key]}">
      <i><span class="nav-marker"></span>${icon(key)}</i><span>${({album:"卡册",stats:"统计"})[key] || titles[key]}</span></a>`.value).join('');
  }
  const active=section==='draw'?'album':section;
  const before=nav.querySelector('[aria-current=page]');
  const from=before && before.dataset.page!==active && before.querySelector('.nav-marker').getBoundingClientRect();
  for(const link of nav.children){
    const key=link.dataset.page;
    const saved=pages.get(key);
    let fields={};
    if(key==='album' || key==='stats'){
      // An automatically chosen play profile must not narrow an all-records album.
      if(saved && (saved.room===activeRoom || !saved.room && playPages.includes(section)) &&
         (!month || month===saved.data.month)){
        fields=new URLSearchParams(saved.query);
        fields.set('room',saved.room);
      } else if(month)fields={month};
    } else if(!activeRoom && saved && saved.data.key===lastChoice()){
      fields.room=saved.room;
    }
    link.href=url(key==='album'?'':key,fields);
    link.setAttribute('aria-current',selected(key===active));
  }
  if(from)motion?.slide(from,nav.querySelector('[aria-current=page] .nav-marker'));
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
      if (picker.value && picker.validity.valid) navigate(url(tab,{month:picker.value,level}));
    });
    picker.addEventListener('click', () => {
      try { picker.showPicker?.(); } catch { /* The native input still works. */ }
    });
  } else if (section === 'draw') {
    const fields = query.has('month') ? new URLSearchParams(query) : new URLSearchParams({month:data.day.slice(0,7)});
    if(!fields.has('room'))fields.set('room',activeRoom);
    const back = url('',fields);
    context.innerHTML = html`<a class="back" href="${back}">${icon('prev')}${data.self===false?'我的卡册':'返回卡册'}</a>`.value;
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

function cardGrid({cards,month,level,page},room=activeRoom) {
  return html`<div class="grid">${cards.map(c => html`
    <a class="ticket ${c.level}" href="${url('draw/'+c.number, {month,level,page,room})}">
      ${cardFace(c,'illustration')}
      <div class="caption">
        <div><b>${c.title || '旧版卡片'}</b><small>${c.day.slice(5).replace('-', '/')}</small></div>
        <span class="serial">${serial(c)}</span>
        ${!room ? html`<span class="card-source"><span>${cardSource(c)}</span></span>` : ''}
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
        if(!section.isConnected && !pages.get('album')?.root.contains(section))return;
        if(page.month!==month || page.level!==level || !(page.previous<month))throw new Error();
        const label=monthLabel(month);
        if(page.cards.length) {
          const block=document.createElement('section');
          block.className='past-month';
          block.innerHTML=html`<h2>${icon('calendar')}${label}
            <a href="${url('',{month,level,room})}">${page.pages>1?'全部 '+page.matches+' 张':'查看当月'}${icon('next')}</a>
          </h2>${cardGrid(page,room)}`.value;
          section.insertBefore(block,status);
          if(section.isConnected){
            loadArt(block);
            fillGroupNames();
            motion?.reveal(block.querySelectorAll('.ticket'));
          }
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
      for(const search of document.querySelectorAll('.profile-search input')){
        if(search.value)search.oninput?.();
      }
    }
  } finally { naming=false; }
}
function cardSource(c) {
  const personal=c.scope==='c2c';
  return html`<span class="source-kind">${personal?'个人':'群聊'}</span><bdi>${personal?c.bot:groupLabel(c)}</bdi>`;
}

function cardActions(preview=false) {
  return html`<div class="card-actions">
    ${preview?html`<button data-open="close">${icon('close')}关闭</button>`
      :html`<button class="original">${icon('zoom')}查看原卡</button>`}
    <button class="download-art">${icon('download')}<span>下载原图</span></button>
    <span class="download-error" role="alert"></span>
  </div>`;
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
      ${c.art?cardActions():''}
    </section>
    <section class="sheet summary">
      <h2>${icon('album')}${c.self===false?'群友的卡片':'抽卡详情'}</h2>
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
    ${c.art?html`<dialog aria-label="原卡卡面">${art(c,true)}${cardActions(true)}</dialog>`:''}
  </div>`;
}

function show(markup,previous) {
  const root=document.createElement('div');
  root.innerHTML=markup.value;
  main.replaceChildren(root);
  fillGroupNames();
  loadArt(main);
  main.setAttribute('aria-busy', 'false');
  motion?.view(main,previous,direction);
}
function notice(message, label, target) {
  if(context.querySelector('.context-loading'))context.replaceChildren();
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
async function apiFetch(endpoint, init={}, read=r=>r, timeout=20000) {
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),timeout);
  try {
    const options={cache:'no-store',...init,signal:controller.signal};
    if(external) {
      Object.assign(options,{credentials:'include',redirect:'error',referrerPolicy:'no-referrer'});
    }
    return await read(await fetch(backend+endpoint,options));
  } finally {
    clearTimeout(timer);
  }
}

const pendingArt=new WeakSet();
function loadArt(root) {
  if(external) root.querySelectorAll('img[data-art]:not([src])').forEach(fetchArt);
}

async function fetchArt(img) {
  const path = img.dataset.art;
  if(!path.startsWith(backend+'art/') || pendingArt.has(img)) return;
  pendingArt.add(img);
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
  } finally {
    pendingArt.delete(img);
  }
}

async function downloadOriginal(detail,card) {
  const buttons=detail.querySelectorAll('.download-art');
  if(buttons[0].disabled)return;
  const version=routeVersion;
  function pending(active) {
    for(const button of buttons){
      button.disabled=active;
      button.querySelector('span').textContent=active?'正在下载':'下载原图';
    }
  }
  pending(true);
  detail.querySelectorAll('.download-error').forEach(el=>{el.textContent='';});
  try {
    // Use the standalone site's credentialed API and allow for multi-megabyte originals.
    const blob=await apiFetch('api/draw/'+card.number+'/original',{},response=>{
      if(response.status===401)throw new PanelError('登录已失效，请刷新页面后重新登录。');
      if([403,404].includes(response.status))throw new PanelError('无法获取原图，请刷新页面确认卡片是否仍可查看。');
      if(!response.ok)throw new Error();
      return response.blob();
    },60000);
    if(version!==routeVersion || !detail.isConnected)return;
    if(!blob.size || !['image/png','image/jpeg'].includes(blob.type))throw new Error();
    const link=document.createElement('a');
    const url=URL.createObjectURL(blob);
    link.href=url;
    link.download=card.level+card.variant+(blob.type==='image/jpeg'?'.jpg':'.png');
    try {
      document.body.append(link);
      link.click();
    } finally {
      link.remove();
      // Allow the browser to start reading the file before releasing it.
      setTimeout(()=>URL.revokeObjectURL(url),30000);
    }
  } catch(err) {
    if(version!==routeVersion || !detail.isConnected)return;
    const error=detail.querySelector('dialog[open] .download-error') || detail.querySelector('.download-error');
    error.textContent=err instanceof PanelError?err.message:'原图下载失败，请稍后重试。';
  } finally {
    pending(false);
  }
}

async function authorize(){
  const login=new URLSearchParams(query);
  login.set('pagePath',path);
  if(navAlpha)login.set('_nav_alpha','0');
  if(external) {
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
    const result=await apiFetch('exchange',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({ticket,verifier})});
    if(result.status!==204)throw new Error();
    awaitingCookie=true;
  }
  // A new tab can reuse the HttpOnly cookie. Only an API 401 should start OAuth.
}

// Keep at most one live subtree per tab and one card, only in this document.
// Query defaults are equivalent to the explicit fields on a card's back link.
function rememberPage(data) {
  // Recheck current group membership whenever a shared card is opened again.
  if(section==='draw' && data.self===false)return;
  if(playPages.includes(section)){
    for(const key of playPages){
      const saved=pages.get(key);
      if(saved?.room!==activeRoom)continue;
      if(saved.data.key!==data.key || saved.data.revision!==data.revision ||
         saved.data.manager!==data.manager || ['coin','status','level','action','until'].some(
           field=>saved.data.state?.[field]!==data.state?.[field]))pages.delete(key);
      // Both the dashboard and More open the same personal subscription dialog.
      else if('notifications' in data){
        saved.data.notifications=data.notifications;
        saved.data.once=data.once;
      }
    }
  }
  pages.set(section,{path,room:activeRoom,query:new URLSearchParams(query),data,offset,
    root:main.firstElementChild,scroll:0,loaded:Date.now()});
}
function canResume(saved) {
  if(!saved || saved.path!==path || saved.room!==activeRoom || query.has('open') || Date.now()-saved.loaded>reuseMs)return false;
  if(playPages.includes(section))return true;
  if(section==='draw')return saved.query.toString()===query.toString();
  const {month,level,page}=saved.data;
  return (query.get('month') || saved.data.today)===month &&
    (query.get('level') || '')===(level || '') && (query.get('page') ?? '1')===String(page || 1);
}
function resumePage(saved) {
  const {data,root}=saved;
  offset=saved.offset;
  if(playPages.includes(section)){
    game=data;
    rememberChoice(selectedChoice());
  } else {
    header(data);
    if(activeRoom && data.choices)rememberChoice(data.choices.find(c=>c.room===activeRoom));
  }
  // Optional media and group labels may have finished while the DOM was detached.
  if(!viewer.pending)root.querySelectorAll('.viewer-face.pending').forEach(el=>{el.outerHTML=myFace().value;});
  for(const el of root.querySelectorAll('[data-group-name]')){
    if(knownNames.has(el.dataset.groupName))el.replaceWith(knownNames.get(el.dataset.groupName));
  }
  root.classList.add('resumed');
  main.replaceChildren(root);
  main.setAttribute('aria-busy','false');
  fillGroupNames();
  loadArt(root);
  trackActivity(section==='profile'?data.state:data.companion,offset);
  const feed=section==='shop' && location.hash==='#feed';
  if(feed && category!=='食物'){
    category='食物';
    const button=root.querySelector('[data-tab="食物"]');
    if(button){
      selectTab(button);
      root.querySelector('.goods').innerHTML=escape(itemButtons());
    }
  }
  window.scrollTo(0,feed?0:saved.scroll);
  motion?.resume?.(main,direction);
}

function navigate(href) {
  const target=new URL(href,location.href);
  if(pagePath(target)===null)return location.assign(target.href);
  if(target.href!==location.href)history.pushState(null,'',target.href);
  visit(target);
}
function followLink(event) {
  const link=event.target.closest('a[href]');
  if(!link || event.defaultPrevented || event.button!==0 || event.ctrlKey || event.metaKey ||
     event.shiftKey || event.altKey || link.target || link.hasAttribute('download'))return;
  const target=new URL(link.href);
  if(pagePath(target)===null || target.searchParams.has('auth') || target.hash)return;
  event.preventDefault();
  if(link.dataset.page===section)return;
  navigate(target.href);
}
function visit(target) {
  if(pagePath(target)===null || target.searchParams.has('auth'))return location.reload();
  const leaving=pages.get(section);
  if(leaving?.root.isConnected)leaving.scroll=window.scrollY;
  dialogVersion++;
  popup.querySelector('audio')?.pause();
  for(const dialog of document.querySelectorAll('dialog[open]'))closeDialog(dialog);
  clearTimeout(ticker);
  motion?.reset(main);
  const from=section;
  readRoute(target);
  direction=section==='draw'?1:from==='draw'?-1:Math.sign(tabOrder.indexOf(section)-tabOrder.indexOf(from)) || 1;
  routeVersion++;
  busy=false;
  game=null;
  context.replaceChildren();
  updateTitle();
  const saved=pages.get(section);
  if(canResume(saved)){
    navigation(saved.data.month || saved.data.day?.slice(0,7));
    return resumePage(saved);
  }
  pages.delete(section);
  if(section==='shop' && target.hash==='#feed')category='食物';
  loadingPage();
  window.scrollTo(0,0);
  loadPage();
}
function updateTitle() {
  const fullscreen=qqNavigation && portrait.matches;
  const title=section?'丛雨丸'+(section==='album'?'卡册':titles[section]):initialTitle;
  document.documentElement.dataset.qqFullscreen=String(fullscreen);
  document.title=fullscreen?'':title;
  document.querySelector('#page-title').textContent=playPages.includes(section)?titles[section]:'';
}
async function load() {
  const target=new URL(location.href);
  const auth = target.searchParams.get('auth');
  if (auth==='logout') forgetChoice();
  if (Object.prototype.hasOwnProperty.call(notices, auth)) {
    exit.hidden = nav.hidden = true;
    const retry = new URL(location.href);
    retry.searchParams.delete('auth');
    notice(notices[auth], '重新登录', retry.href);
    return;
  }
  if (pagePath(target)===null) {
    notice('无法打开这个页面。', '返回卡册', url(''));
    return;
  }
  readRoute(target);
  updateTitle();
  loadingPage();
  if(external) {
    try {
      await connect();
    } catch {
      notice('登录未完成，请允许网站使用会话存储，并在同一浏览器标签页中重试。','重新登录',url(path,query));
      return;
    }
  }
  if('scrollRestoration' in history)history.scrollRestoration='manual';
  document.addEventListener('click',followLink);
  window.addEventListener('popstate',()=>visit(new URL(location.href)));
  return loadPage();
}
async function loadPage() {
  navigation(query.get('month'));
  const version=routeVersion;
  // Browser history can move even while a confirmation dialog is submitting.
  // Read the destination after settlement, without repeating the operation.
  if(pendingWrite){
    await pendingWrite.catch(()=>{});
    if(version!==routeVersion)return;
  }
  if (playPages.includes(path)) return loadPlay(undefined,{entering:true});
  try {
    const data = await request((path || 'album') + '?' + query);
    if(version!==routeVersion)return;
    showViewer(data.viewer);
    header(data);
    const content={album, stats, draw}[section](data);
    if(section!=='draw'){
      const choices=data.choices;
      const current=choices.find(c=>c.room===activeRoom);
      if(activeRoom && !current)throw new PanelError('当前档案已失效，请重新选择。',403);
      if(current)rememberChoice(current);
      show(html`${chooser(current || null)}${content}`);
      offset=Date.parse(data.serverTime)-Date.now();
      trackActivity(data.companion,offset);
      bindChoice(main,choices,choice=>{
        const next=new URLSearchParams(query);
        next.delete('page');
        next.set('room',choice?.room || '');
        navigate(url(path,next));
      });
    } else show(content);
    rememberPage(data);
    navigation(data.month || data.day?.slice(0,7));
    if(section==='album')bindEarlier(data);
    if(section==='draw' && data.art){
      const detail=main.querySelector('.detail');
      detail.querySelector('.original').onclick=()=>openDialog(detail.querySelector('dialog'));
      for(const button of detail.querySelectorAll('.download-art')){
        button.onclick=()=>downloadOriginal(detail,data);
      }
    }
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
      navigate(url('draw/'+number,query));
    });
  } catch(err) {
    if(version!==routeVersion)return;
    if(err.status===403)pages.clear();
    const back = [400,404].includes(err.status) || (activeRoom && err.status===403);
    notice(errorText(err), back ? '返回全部卡册' : '重新加载', back ? url('',{room:''}) : location.href);
  }
}

document.querySelector('.brand').href=url('');
if(navAlpha && !external)exit.action=home+'logout?_nav_alpha=0';
if(external) {
  exit.addEventListener('submit', async e=>{
    e.preventDefault();
    try {
      const r=await apiFetch('logout',{method:'POST'});
      if(!r.ok) throw new Error();
      location.replace(url('',{auth:'logout',room:''}));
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
  if(section==='album' || section==='stats' || section==='draw'){
    context.innerHTML=html`<div class="context-loading ${section}" aria-hidden="true"></div>`.value;
  }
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
const relationNames = [null,'路人','友人','恋人','爱人','爱人'];
const relationBadge = level => relationNames[level]?html`<span class="level">${relationNames[level]}</span>`:'';
const playPages = ['profile','shop','more'];
const storeKey = 'cv-choice';
const cost = n => html`<span class="money">${icon('coin')}${BigInt(n).toLocaleString('zh-CN')}</span>`;
const signed = n => Number(n)>0 ? '+' + n : String(n);
const trigger = (name,label,symbol) => html`<button data-open="${name}">${icon(symbol)}${label}</button>`;
const command = (op,label,value='') => html`<button class="primary" data-op="${op}" data-value="${value}">${label}</button>`;
let game, group = 'interact', category = location.hash==='#feed'?'食物':'全部', busy = false, pendingWrite, offset = 0, ticker;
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
  const notify=section==='profile' && game.state;
  return html`<section class="profile-picker${notify?' with-notifications':''}">
    <button class="current-profile" aria-haspopup="dialog">
      ${profileMark(current)}
      <span class="profile-copy"><small>${notify && current.bot?html`<span class="profile-hint">${hint}</span>`:hint}${current?.bot?html`<span class="bot-name">${icon('leaf')}${current.bot}</span>`:''}</small>
        <b>${profileName(current)}</b></span>
      <span class="change-profile">切换档案${icon('down')}</span>
    </button>
    ${notify?html`<button class="profile-tool notification-link" data-open="notifications" aria-label="通知订阅" aria-haspopup="dialog">${icon('bell')}<span>通知订阅</span></button>`:''}
    ${section==='profile' && game.state && game.state.status!=='locked'?html`
      <button class="profile-tool visitor-link" aria-label="最近访客" data-open="visitors">${icon('people')}<span>最近访客</span></button>`:''}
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
  const subtitle=html`<small>${relationBadge(c.level)}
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
function presence(p,activity) {
  if(p.status!=='active')return html`<div class="presence">${icon('moon')}${p.status==='dead'?'等待复活':'已停用'}</div>`;
  const care = {sick:['heart','身体不适'], hungry:['food','肚子饿了'], tired:['energy','有点累了']}[condition(p)];
  const warning=care?html`<div class="presence care">${icon(care[0])}${care[1]}</div>`:'';
  if(!p.action && !p.until)return warning || html`<div class="presence"><i></i>空闲中</div>`;
  if(!activity && !p.until)return warning;
  return html`<div class="presence">
    ${activity?html`<i></i><span>${activity}</span>`:''}
    ${p.until?html`<span class="remaining">${icon('clock')}<time role="timer" aria-live="off"></time></span>`:''}
  </div>${warning}`;
}
function companionHeading(p) {
  // Job titles and destinations are nouns. Keep the activity verb in the badge.
  const task=p.status==='active' && p.action;
  const activity=p.activity==='date'?'约会中':p.activity==='work' && task!=='搬砖'?'打工中':'';
  const title=task ? activity?task:task+'中' : '丛雨';
  return html`<div class="companion-status">
      <small class="companion-level">${relationNames[p.level]}</small>${presence(p,activity)}
    </div>
    <h2 data-length="${title.length}"><span>${title}</span></h2>`;
}
function companionCard(p,guest=false) {
  return html`<section class="grove companion">${character(p)}
      <div class="hero-content">
        <div class="companion-heading">${companionHeading(p)}</div>
        <div class="affection">${icon('heart')}好感度 <b>${p.favor}</b></div>
        ${!guest && p.status==='active'?html`<div class="greetings">${trigger('morning','早安','sun')}${trigger('night','晚安','moon')}</div>`:''}
      </div>
    </section>`;
}
function dashboard(p) {
  return html`<div class="dashboard">
    ${companionCard(p)}
    <aside>
      <div class="wallet"><span>${icon('coin')}金币 <b>${BigInt(p.coin).toLocaleString('zh-CN')}</b></span>
        <a href="${url('shop')}">${icon('shop')}商店${icon('next')}</a></div>
      ${meters(p)}
      <div class="shortcuts">${trigger('draw','今日抽卡','spark')}${trigger('pool','卡池','cards')}${trigger('ranking','贡献榜','chart')}${trigger('leaderboard','全服榜','trophy')}</div>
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
      <div class="choices">${trigger('start','开始养成','heart')}${game.manager?trigger('bind','绑定已有档案','link'):''}${trigger('draw','今日抽卡','cards')}</div>`:''}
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
  return html`<div class="section-title"><h2>日常安排</h2>${buttonGroup(tabs, group)}</div>
    <div class="tasks">${taskButtons()}</div>`;
}
function taskButtons(){
  const p=game.state;
  return game.actions.filter(a=>a.kind===group).map(a => {
      const lock = a.kind==='date' && p.level<4 ? '成为爱人后解锁' :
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
const imageStyles = {
  huajian:['花笺版','默认使用新版图文回执','leaf'],
  classic:['经典版','沿用旧版排版和文字回执','book'],
};
function imageStyleDialog() {
  const current=game.state.imageStyle;
  modal('图片风格',html`${targetLabel()}
    <p>切换只影响当前会话的 QQ 养成回复。卡面和抽卡规则不变。</p>
    <div class="image-styles">
      ${Object.entries(imageStyles).map(([key,[name,hint,symbol]])=>html`
        <button data-op="image_style" data-value="${key}" aria-pressed="${key===current}" ${key===current?'disabled':''}>
          ${icon(symbol)}<span><b>${name}</b><small>${hint}</small></span>${key===current?icon('check'):''}
        </button>`)}
    </div>`);
}
const welcomeModes={gif:'只发 GIF',markdown:'Markdown 图文',text:'仅发文案'};
function welcomeValues(form) {
  const data=new FormData(form);
  return {enabled:data.has('enabled'),show_unsubscribe:data.has('show_unsubscribe'),mode:data.get('mode'),
    clips:data.getAll('clips').map(Number),lines:data.getAll('lines').map(Number)};
}
function welcomeDialog() {
  const w=game.welcome;
  if(!w || !game.manager)return modal('入群欢迎',html`<p>当前群聊暂不可设置入群欢迎。请确认群聊和管理员身份。</p>`);
  const picture=(id,alt,type)=>html`<img ${external?'data-art':'src'}="${backend}art/welcome-${id}.${type}" alt="${alt}" width="600" height="${type==='banner.gif'?200:360}">`;
  const option=(name,id,content)=>html`<label>
    <input type="checkbox" name="${name}" value="${id}" ${w[name].includes(id)?'checked':''}>
    <span>${content}<i>${icon('check')}</i></span></label>`;
  const list=(name,label,options)=>html`<section data-pool="${name}">
    <div class="welcome-heading"><h3>${label}</h3><small></small>
      <button type="button" data-all="${name}">全选</button></div>
    <div class="welcome-${name}">${options}</div></section>`;
  modal(html`${icon('people')}入群欢迎`,html`
    <form class="welcome-form" data-entry="welcome">
      <div class="welcome-room">${targetLabel()}
        <label><input type="checkbox" name="enabled" ${w.enabled?'checked':''}><span>开启欢迎</span></label>
      </div>
      <div class="welcome-modes" role="radiogroup" aria-label="发送方式">
        ${Object.entries(welcomeModes).map(([mode,title])=>html`<label>
          <input type="radio" name="mode" value="${mode}" ${mode===w.mode?'checked':''}><span>${title}</span>
        </label>`)}
      </div>
      <div class="welcome-edit">
        <div class="welcome-pools">
          ${list('clips','欢迎动图',w.clipOptions.map(c=>option('clips',c.id,html`
            ${picture(c.id,'','webp')}<b>${c.name}</b><small class="welcome-quote">${c.caption}</small>`)))}
          ${list('lines','欢迎文案',w.lineOptions.map(l=>option('lines',l.id,l.body)))}
        </div>
        <section class="welcome-preview">
          <div class="welcome-heading"><h3>消息预览</h3><button type="button" data-shuffle>${icon('refresh')}换一组</button></div>
          <div class="welcome-message" aria-live="polite"><div></div><div></div></div>
          <label class="welcome-link">
            <input type="checkbox" name="show_unsubscribe" ${w.show_unsubscribe?'checked':''}>
            <span>显示「退订」蓝字</span>
          </label>
          <small class="welcome-tip"></small>
        </section>
      </div>
      <div class="welcome-save"><small role="status"></small><button class="primary" type="submit">保存设置</button></div>
    </form>`);
  const form=popup.querySelector('.welcome-form');
  const sample={}, preview=form.querySelector('.welcome-message');
  const shuffle=form.querySelector('[data-shuffle]');
  function update(changed,rotate=false) {
    const v=welcomeValues(form);
    let error='',variable=false;
    const paired=v.mode==='markdown';
    form.classList.toggle('welcome-paired',paired);
    form.querySelector('[data-pool="clips"] h3').textContent=paired?'动图和欢迎语':'欢迎动图';
    for(const name of ['clips','lines']){
      const section=form.querySelector('[data-pool="'+name+'"]');
      const ids=v[name],inputs=section.querySelectorAll('input');
      section.hidden=name==='clips'?v.mode==='text':v.mode!=='text';
      if(section.hidden){
        // A temporarily empty, hidden pool should not prevent saving another mode.
        if(!ids.length)inputs.forEach(input=>input.checked=w[name].includes(Number(input.value)));
        continue;
      }
      const unit=paired?'组':name==='clips'?'张':'条';
      section.querySelector('small').textContent=`${inputs.length} ${unit}中已选 ${ids.length} ${unit}`;
      section.querySelector('button').textContent=ids.length===inputs.length?'清空':'全选';
      if(!ids.length){
        error=error || (name==='clips'?'请至少选择一张动图。':'请至少选择一条文案。');
        continue;
      }
      variable ||= ids.length>1;
      if(changed?.name===name && changed.checked)sample[name]=Number(changed.value);
      if(rotate || !ids.includes(sample[name])){
        const pool=ids.length>1?ids.filter(id=>id!==sample[name]):ids;
        sample[name]=pool[Math.floor(Math.random()*pool.length)];
      }
    }
    const photo=preview.firstElementChild, copy=preview.lastElementChild;
    photo.hidden=v.mode==='text'||!v.clips.length;
    const type=v.mode==='markdown'?'banner.gif':'gif';
    const file=sample.clips+'.'+type;
    if(!photo.hidden && photo.dataset.file!==file){
      const clip=w.clipOptions.find(c=>c.id===sample.clips);
      photo.dataset.file=file;
      photo.innerHTML=picture(clip.id,clip.name,type).value;
      loadArt(photo);
    }
    copy.hidden=v.mode==='gif'||Boolean(error);
    if(!copy.hidden){
      const line=paired?w.clipOptions.find(c=>c.id===sample.clips).caption:
        w.lineOptions.find(l=>l.id===sample.lines).body;
      copy.innerHTML=html`<b>@新成员</b> ${line}${v.show_unsubscribe?html` <span>退订</span>`:''}`.value;
    }
    preview.hidden=photo.hidden && copy.hidden;
    shuffle.hidden=!variable || Boolean(error);
    form.querySelector('.welcome-link').hidden=v.mode==='gif';
    form.querySelector('.welcome-tip').textContent=v.mode==='gif'?'只发一张动图，不附带文案。':
      (v.show_unsubscribe?'群主或 QQ 管理员可通过「退订」关闭本群欢迎。':'隐藏蓝字后，仍可用「/入群欢迎 关闭」退订。');
    const status=form.querySelector('[role=status]');
    status.textContent=error || (!v.enabled?'欢迎已关闭，保存后会保留选择。':
      variable?(paired?'每次随机选一组，动图和欢迎语一起发送。':'每次从勾选项中随机抽取。'):'每次都发送当前选择。');
    status.classList.toggle('invalid',Boolean(error));
    form.querySelector('[type=submit]').disabled=Boolean(error);
  }
  form.onchange=e=>update(e.target);
  shuffle.onclick=()=>update(null,true);
  form.querySelectorAll('[data-all]').forEach(button=>button.onclick=()=>{
    const inputs=[...button.closest('section').querySelectorAll('input')];
    const select=inputs.some(input=>!input.checked);
    inputs.forEach(input=>input.checked=select);
    update();
  });
  update();
}
function management(p) {
  const style=imageStyles[p?.imageStyle]?.[0];
  if(!game.manager)return html`
    ${style?html`<div class="setting-label">${icon('album')}图片风格<span class="setting-state">${style}</span></div>`:''}
    <p>仅群主和 QQ 管理员可管理本群档案。</p>`;
  const welcome=game.welcome?html`<button data-open="welcome">${icon('people')}入群欢迎<span class="setting-state" data-enabled="${game.welcome.enabled}">${game.welcome.enabled?welcomeModes[game.welcome.mode]:'已关闭'}</span></button>`:'';
  if(!p)return welcome;
  return html`${welcome}
    ${style?html`<button data-open="image_style">${icon('album')}图片风格<span class="setting-state" data-enabled="true">${style}</span></button>`:''}
    <button data-open="recall">${icon('clock')}自动撤回<span class="setting-state" data-enabled="${p.autoDelete}">${p.autoDelete?'已开启':'已关闭'}</span></button>
    ${p.status==='active'?html`
      ${trigger('share','绑定群聊','people')}${trigger('bind','改用其他档案','link')}
      ${trigger('phone','绑定手机号','profile')}${trigger('unbind','解除绑定','close')}`:''}
    ${p.profileId?html`<details class="profile-number">
      <summary class="setting-label">${icon('book')}档案编号${icon('down')}</summary>
      <small>${p.profileId}</small></details>`:''}`;
}
function more() {
  const p=game.state;
  return html`
    <div class="extras">
      <section class="voices"><h2>随机丛雨</h2>
        ${chibi('玩耍')}
        <div>${trigger('picture','表情包','album')}${trigger('voice','丛雨语录','music')}</div></section>
      <section><h2>每日陪伴</h2>${p?.status==='active'?html`${trigger('morning','早安','sun')}${trigger('night','晚安','moon')}`:''}
        ${p?trigger('notifications','通知订阅','bell'):''}
        ${p?trigger('draw','今日抽卡','spark'):''}${trigger('pool','卡池','cards')}${p?trigger('ranking','贡献榜','chart'):''}
        ${trigger('leaderboard','全服排行榜','trophy')}${p && p.status!=='locked'?trigger('visitors','最近访客','people'):''}</section>
      <section><h2>养成管理</h2>
        ${management(p)}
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

let visitTicker;
function trackActivity(p,clockOffset,root=main) {
  clearTimeout(root===main?ticker:visitTicker);
  if(p?.status!=='active' || !p.until)return;
  const end = Date.parse(p.until)-(clockOffset || 0);
  const heading=root.querySelector('.companion-heading');
  const time=heading?.querySelector('time');
  function tick() {
    const left=end-Date.now();
    if(left>0){
      if(time){
        const seconds=Math.ceil(left/1000);
        const minutes=Math.floor(seconds/60);
        time.dateTime='PT'+seconds+'S';
        const hours=minutes>=60?Math.floor(minutes/60)+':':'';
        time.textContent=hours+String(minutes%60).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');
        time.setAttribute('aria-label',`剩余${minutes}分${seconds%60}秒`);
      }
      const timer=setTimeout(tick,time?Math.min(1000,left):left);
      if(root===main)ticker=timer;else visitTicker=timer;
      return;
    }
    p.action=p.activity=p.until=null;
    if(heading)heading.innerHTML=companionHeading(p).value;
    const img=root.querySelector('.character');
    if(img && img.src!==standee(p))img.outerHTML=character(p).value;
    motion?.reveal(root.querySelectorAll('.presence'));
  }
  tick();
}


function modal(title, content) {
  clearTimeout(visitTicker);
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
  const version=routeVersion;
  const writing=body && endpoint!=='visit';
  let result;
  try {
    const options=body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{};
    result=await apiFetch('api/'+endpoint,options,async response=>({
      status:response.status,ok:response.ok,data:await response.json().catch(()=>null)
    }));
  } catch {
    throw new PanelError(writing?'网络中断，请先刷新确认操作结果。':'连接超时或网络中断，请重新加载。');
  }
  const {status,ok,data}=result;
  if(status===401 && version===routeVersion) {
    pages.clear();
    if(awaitingCookie)throw new PanelError('无法保存登录状态，请允许浏览器使用 Cookie 后重试。',status);
    await authorize();
    throw new PanelError('正在重新授权…',status);
  }
  if(ok)awaitingCookie=false;
  if(!ok || !data)throw new PanelError(data?.message || (writing?'操作结果暂时无法确认，请刷新后查看。':'服务暂不可用，请稍后重试。'),status);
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
async function loadPlay(choice,{entering=false,refreshing=false,reselect=false}={}) {
  const version=routeVersion;
  const picking=!playPages.includes(section);
  const stamp=picking?loadingModal('今日抽卡'):null;
  const room=reselect?'':choice?.room || activeRoom;
  const saved=!room && !choice && lastChoice();
  const key=choice?.key || saved;
  const tab=picking?'profile':section;
  if(!picking && !entering){
    pages.clear();
    direction=0;
    if(!refreshing){
      loadingPage();
      if(choice || reselect)setRoom(room);
    }
  }
  try {
    let next;
    try {
      next=await request(playEndpoint(tab,key,room));
    } catch(err) {
      // A saved preference can expire. A link or explicit selection must never
      // silently fall back to a different conversation.
      if(version!==routeVersion)return;
      if(!saved || err.status!==403)throw err;
      forgetChoice();
      next=await request(playEndpoint(tab));
    }
    if(version!==routeVersion || picking && (stamp!==dialogVersion || !popup.hasAttribute('open')))return;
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
      const open=query.get('open');
      if(open==='notifications' || open==='welcome'){
        // A QQ link opens this group's own settings once, including after login.
        query.delete('open');
        history.replaceState(null,'',url(path,query));
        if(open==='welcome')welcomeDialog();
        else openNotifications();
      }
      rememberPage(next);
    }
    if(reselect)chooseProfile(next.choices,current.room,c=>loadPlay(c),false);
  } catch(err) {
    if(version!==routeVersion || picking && (stamp!==dialogVersion || !popup.hasAttribute('open')))return;
    if(err.status===403)pages.clear();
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
      query.delete('open');
      loadPlay(undefined,{reselect:true});
    };
  }
}
const confirmActions = {
  start:['开始养成','在当前会话领养丛雨。'],
  checkpoint:['载入存档','好感度恢复到最近的存档点，保留金币和抽卡记录。'],
  readopt:['重新领养','好感度将清零，金币保留。此操作无法撤销。'],
  unbind:['解除绑定','此会话将无法再访问这份档案。若要保留进度，请先确认其他会话仍在使用它。'],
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
    const group=selectedChoice().scope==='group';
    const guidance=op==='revive'?'请由发起人本人看完广告，复活丛雨不另发金币。':
      group?'群友都可以看同一条广告。每人看完可为本群增加 50 金币，每条广告每人只计一次。':
      '请本人在私聊中看完广告，获得 50 金币。';
    modal(title,html`<p>${guidance}</p>
      <p>${data.pending?'已有待观看的激励，请回到收到广告的 QQ 会话继续观看。':data.limited?'QQ 提示你今天的广告次数已用完，明天再来吧。':
      html`在「${chosen()}」发出指令即可获取广告，次数以 QQ 提示为准。`}</p>
      ${data.pending||data.limited?'':html`<button class="copy" data-copy="${text}"><span>复制指令</span><code>${text}</code></button>`}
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
const worldBoards = {
  favor:['好感度','heart'], coins:['金币','coin'],
  favorTotal:['好感贡献','heart'], coinTotal:['金币贡献','coin']
};
const sceneLoading=kind=>html`<div class="scene-loading ${kind}" role="status" aria-label="正在加载">
  <i></i><i></i><i></i><i></i></div>`;
const boardTime=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const visitorTime=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const sceneOpen=stamp=>stamp===dialogVersion && popup.hasAttribute('open');
function sceneError(err) {
  return html`<div class="scene-error"><p role="alert">${errorText(err)}</p>
    <button class="primary" data-retry>${icon('refresh')}重新加载</button></div>`;
}
// A single dialog can switch tabs while a request is still in flight.
function boardRequests(){
  const pending=new Map();
  return (endpoint,optional=false)=>{
    if(!pending.has(endpoint)){
      const task=optional
        ? apiFetch('api/'+endpoint,{},r=>r.ok?r.json():null).catch(()=>null)
        : request(endpoint);
      pending.set(endpoint,task.finally(()=>pending.delete(endpoint)));
    }
    return pending.get(endpoint);
  };
}
// Keep each reference only for the displayed snapshot, including visits
// from this board. Never put lookup references in the DOM.
function boardLookup(read,endpoint) {
  const values=new Map();
  return refs=>{
    const missing=[...new Set(refs.filter(ref=>ref && !values.has(ref)))];
    if(missing.length){
      const args=new URLSearchParams();
      for(const ref of missing)args.append('ref',ref);
      const data=read(endpoint+'&'+args,true);
      for(const ref of missing)values.set(ref,data.then(result=>result?.[ref]));
    }
    return values;
  };
}
const boardRef=value=>typeof value==='string' && /^[a-f0-9]{64}$/i.test(value);
const groupPending=row=>row.scope==='group' && boardRef(row.groupRef);
const personalEntry=(row,board)=>board.endsWith('Total') || row.scope==='c2c';
function boardTarget(row,fallback) {
  return groupPending(row) && (!fallback || fallback==='未知群聊')
    ? html`<span class="world-group" role="status" aria-busy="true" aria-label="正在读取群名"></span>`
    : fallback;
}
const memberTotal=count=>Number.isSafeInteger(count) && count>0?count+' 人':'';
function boardMembers(row){
  if(row.scope!=='group')return '';
  const total=memberTotal(row.memberCount);
  if(!total && !groupPending(row))return '';
  return html`<span class="world-members">${icon('people')}${total ||
    html`<span class="world-count" role="status" aria-busy="true" aria-label="正在读取群人数"></span>`}</span>`;
}
function fillBoardTarget(root,row,names){
  const field=root.querySelector('.world-group');
  const count=root.querySelector('.world-count');
  if(!field && !count)return;
  names.get(row.groupRef).then(value=>{
    // The group name and size can arrive independently. Only fill pending
    // fields, including when an older API returns just a name.
    if(field?.isConnected){
      const name=typeof value==='string'?value:value?.name;
      field.replaceWith((typeof name==='string' && name.trim()) || '未知群聊');
    }
    if(count?.isConnected){
      const total=memberTotal(value?.memberCount);
      if(total)count.replaceWith(total);
      else count.parentElement.remove();
    }
  });
}
function boardEntry(row,board,podium=false){
  const player=board.endsWith('Total');
  const official=row.scope==='group' && row.officialGroup===true;
  const symbol=worldBoards[board][1];
  const score=BigInt(row.value).toLocaleString('zh-CN');
  const badge=row.self?html`<small class="your-rank">${player?'我':'当前档案'}</small>`:'';
  const members=boardMembers(row);
  const target=player?html`<span class="world-target">${row.scope==='c2c'?icon('person'):''}<bdi>${boardTarget(row,row.target)}</bdi></span>`:'';
  const portrait=personalEntry(row,board)?face(row.name,null,boardRef(row.avatar))
    :podium?chibi(['玩耍','抱抱','摸摸'][row.rank-1]):'';
  return html`<div class="world-entry ${official?'official':''}">
    <button data-visit="${row.rank}" class="world-row ${row.self?'mine':''}">
      <span class="position" aria-label="第 ${row.rank} 名">${row.rank}</span>
      ${portrait}
      <span class="world-name"><bdi>${player?row.name:boardTarget(row,row.name)}</bdi>
        ${target}
        ${members || badge?html`<span class="world-meta">${members}${badge}</span>`:''}
      </span>
      <strong class="world-score ${symbol}">${icon(symbol)}<span>${score}</span></strong>
      ${podium || official?'':icon('next')}
    </button>
    ${official?html`<a class="official-group" href="https://qm.qq.com/q/MycaHdxqUw" rel="noreferrer">官方群${icon('next')}</a>`:''}
  </div>`;
}
async function openLeaderboard(board='favor',read=boardRequests()) {
  const title=html`${icon('trophy')}全服排行榜`;
  const {bot,room}=selectedChoice();
  const key=game.key;
  const endpoint=kind=>playEndpoint(kind,key,room)+'&board='+board;
  const tabs=html`<div class="rank-tabs world-tabs" role="group" aria-label="排行类型">
    ${Object.entries(worldBoards).map(([key,[label,symbol]])=>html`<button data-world="${key}" aria-pressed="${key===board}">
      <i aria-hidden="true"></i>${icon(symbol)}${label}</button>`)}
    </div>`;
  function render(content){
    modal(title,html`<div class="world">${tabs}${content}</div>`);
    for(const button of popup.querySelectorAll('[data-world]'))button.onclick=()=>{
      if(button.dataset.world!==board)openLeaderboard(button.dataset.world,read);
    };
  }
  render(sceneLoading('world-loading'));
  const stamp=dialogVersion;
  try {
    const data=await read(endpoint('leaderboard'));
    if(!sceneOpen(stamp))return;
    if(data.board!==board || !Array.isArray(data.rows))throw new Error();
    const rows=data.rows;
    const pages=Math.max(1,Math.ceil(rows.length/10));
    const loadNames=boardLookup(read,endpoint('leaderboard-names')+'&details=1');
    const loadPortraits=boardLookup(read,endpoint('leaderboard-portraits'));
    function showBoard(index){
      const items=rows.slice(index*10,index*10+10);
      const podium=index===0 && items.length>=3;
      render(html`<div class="board-info">
        <span>${icon('leaf')}<bdi>${bot}</bdi></span>
        <span>前 100 名</span>
        <time datetime="${data.updatedAt}">${boardTime.format(new Date(data.updatedAt))} 更新</time>
      </div>
      ${rows.length?html`<p class="visit-notice">${board.endsWith('Total')?'点玩家可去贡献最高的档案串门。':'点档案可串门。'}对方会看到你的来访记录。</p>
        ${podium?html`<div class="podium">${items.slice(0,3).map(row=>boardEntry(row,board,true))}</div>`:''}
        <div class="world-list">${items.slice(podium?3:0).map(row=>boardEntry(row,board))}</div>
        ${pages>1?html`<div class="board-pages">
          <button data-step="-1" ${index===0?'disabled':''}>${icon('prev')}上一页</button>
          <span>第 ${index+1} 页，共 ${pages} 页</span>
          <button data-step="1" ${index+1===pages?'disabled':''}>下一页${icon('next')}</button>
        </div>`:''}`:html`<div class="no-rank">${chibi('start')}暂无上榜记录</div>`}`);
      for(const button of popup.querySelectorAll('[data-step]'))button.onclick=()=>showBoard(index+Number(button.dataset.step));
      const names=loadNames(items.filter(groupPending).map(row=>row.groupRef));
      const portraits=loadPortraits(items.filter(row=>personalEntry(row,board)).map(row=>row.avatar).filter(boardRef));
      for(const button of popup.querySelectorAll('[data-visit]')){
        const rank=Number(button.dataset.visit);
        const row=rows[rank-1];
        fillBoardTarget(button,row,names);
        const image=button.querySelector('.member-face.pending');
        if(image)portraits.get(row.avatar).then(src=>{
          if(!image.isConnected)return;
          const jpeg=typeof src==='string' && src.startsWith('data:image/jpeg;base64,');
          image.outerHTML=face(row.name,jpeg?src:null).value;
        });
        button.onclick=()=>{
          const top=popup.scrollTop;
          openVisit(row,names,()=>{
            showBoard(index);
            popup.scrollTop=top;
            popup.querySelector('[data-visit="'+rank+'"]').focus({preventScroll:true});
          });
        };
      }
    }
    showBoard(0);
  } catch(err) {
    if(!sceneOpen(stamp))return;
    render(sceneError(err));
    popup.querySelector('[data-retry]').onclick=()=>openLeaderboard(board,read);
  }
}
async function openVisit(row,names,back) {
  const title=html`${icon('leaf')}串门`;
  function render(body){
    modal(title,html`<button class="back-board" data-back-board>${icon('prev')}返回排行榜</button>${body}`);
    popup.querySelector('[data-back-board]').onclick=back;
  }
  render(sceneLoading('visit-loading'));
  const stamp=dialogVersion;
  try {
    const data=await request('visit',{visitId:row.visitId});
    if(!sceneOpen(stamp))return;
    render(html`<section class="guest">
        <div class="guest-name">${icon(scopeIcon(row.scope))}<bdi>${boardTarget(row,row.target)}</bdi><small>只读</small></div>
        ${companionCard(data.state,true)}${meters(data.state)}
      </section>`);
    fillBoardTarget(popup,row,names);
    trackActivity(data.state,Date.parse(data.serverTime)-Date.now(),popup);
  } catch(err) {
    if(!sceneOpen(stamp))return;
    render(sceneError(err));
    popup.querySelector('[data-retry]').onclick=()=>openVisit(row,names,back);
  }
}
async function openVisitors(){
  const title=html`${icon('people')}最近访客`;
  modal(title,sceneLoading('visitor-loading'));
  const stamp=dialogVersion;
  try {
    const endpoint=playEndpoint('visitors',game.key,selectedChoice().room);
    const {visitors}=await request(endpoint+'&revision='+encodeURIComponent(game.revision));
    if(!sceneOpen(stamp))return;
    modal(title,html`${targetLabel()}<p class="visit-notice">保留近 30 天的 50 位访客，每人只显示最近一次来访。</p>
      ${visitors.length?html`<div class="visitor-list">${visitors.map(v=>html`
        <div>${face(v.name)}<bdi>${v.name}</bdi>
          <time datetime="${v.time}">${visitorTime.format(new Date(v.time))}</time>
        </div>`)}</div>`:html`<div class="no-rank">${chibi('start')}还没有人来串门</div>`}`);
  } catch(err) {
    if(!sceneOpen(stamp))return;
    modal(title,sceneError(err));
    popup.querySelector('[data-retry]').onclick=openVisitors;
  }
}
function mediaView(data) {
  cursor=data.cursor || '';
  modal(cursor?'丛雨语录':'随机表情包',html`
    ${data.image?html`<img class="media" src="${data.image}" alt="丛雨">`:''}
    ${cursor?html`<p>${data.chinese}</p><small>${data.japanese}</small>
      ${data.audio?html`<audio controls src="${data.audio}"></audio>`:html`<p>语音暂不可用。</p>`}
      <div class="choices">${command('previous','上一句',cursor)}${command('voice','随机一句')}${command('next','下一句',cursor)}</div>`:command('picture','换一张')}`);
}
function bindingSummary(label,c) {
  return html`<div class="binding-summary">
    ${icon(scopeIcon(c.scope))}<div class="profile-copy">
      <small>${label}${relationBadge(c.level)}</small>
      <b>${c.scope==='c2c'?'我的私聊':profileName(c)}</b>
    </div></div>`;
}
function confirmBinding(source,target,op) {
  const replace=Boolean(target.profile);
  modal(replace?'换绑档案':'绑定档案',html`
    <div class="binding-pair">${bindingSummary('档案来源',source)}${bindingSummary('绑定到',target)}</div>
    ${replace?html`<p class="binding-warning">目标会话将离开原档案，两份进度不会合并。若没有其他会话使用原档案，你将无法再访问它。</p>`:''}
    <p>绑定后双方共享养成进度和金币，抽卡记录各自保留。</p>
    <div class="binding-buttons">${trigger(op,'重新选择','refresh')}
      <button class="primary">${replace?'确认换绑':'确认绑定'}</button></div>`);
  popup.querySelector('.primary').onclick=()=>submit(replace?'rebind':'bind',source.key,{source,target});
}
async function chooseBinding(op) {
  if(!game.manager)return;
  const share=op==='share';
  const title=share?'选择要绑定的群聊':'选择已有档案';
  const version=loadingModal(title);
  let data;
  try {
    data=await request(playEndpoint('bindings',game.key,selectedChoice().room));
  } catch(err) {
    if(version===dialogVersion && popup.hasAttribute('open'))
      modal(title,html`<p role="alert">${errorText(err)}</p>${trigger(err.status===403?'refresh':op,'重新加载','refresh')}`);
    return;
  }
  if(version!==dialogVersion || !popup.hasAttribute('open'))return;
  const {current}=data;
  if(current?.key!==game.key || current.revision!==game.revision || current.room!==selectedChoice().room)
    return modal(title,html`<p role="alert">当前档案已变更，请刷新后重新选择。</p>${trigger('refresh','刷新档案','refresh')}`);
  // Preserve individual group names even when several groups share a profile.
  const choices=data.choices.filter(c=>share?c.scope==='group':c.profile);
  modal(title,html`
    ${bindingSummary(share?'档案来源':'绑定到',current)}
    <p>${share?'选中的群将共享这份档案。':'当前会话将使用你选择的档案。'}仅显示使用同一机器人，且由你担任群主或 QQ 管理员的群聊。</p>
    ${choices.length>5?html`<label class="profile-search">${icon('search')}<input type="search" placeholder="搜索名称" aria-label="搜索名称"></label>`:''}
    <div class="profile-list">${choices.map((_,i)=>profileRow(choices,[i]))}</div>
    ${choices.length?html`<p hidden>没有匹配的结果</p>`:html`<p>${share?'暂无可绑定的群聊。':'暂无可用的其他档案。'}</p>`}`);
  const rows=popup.querySelectorAll('.profile-row');
  rows.forEach((row,i)=>{
    row.onclick=()=>share?confirmBinding(current,choices[i],op):confirmBinding(choices[i],current,op);
  });
  const input=popup.querySelector('input');
  if(input)input.oninput=()=>{
    const search=input.value.trim().toLowerCase();
    rows.forEach(row=>{row.hidden=!row.textContent.toLowerCase().includes(search);});
    popup.querySelector('.profile-list + p').hidden=Array.from(rows).some(row=>!row.hidden);
  };
}
function openNotifications(){
  const title=html`${icon('bell')}通知订阅`;
  if(!game.state){
    return modal(title,html`<p>请先领养丛雨或绑定已有档案。</p>`);
  }
  modal(title,html`${targetLabel()}
    <div class="notify-hint">点文字自动保存，只改${selectedChoice().scope==='group'?'你在本群的':'当前私聊的'}设置。<span role="status"></span></div>
    <div class="notifications"></div>`);
  renderNotifications();
}
function deliveryHint(settings){
  if(settings.delivery==='private')return '只通过 QQ 私聊提醒你，不在群里 @ 你。';
  const group=settings.available?'优先在群里 @ 你。':'本群暂时不能主动发消息，会尝试回复最近 60 分钟内的群消息。';
  return group+(settings.private_available?'群里发不了就改用私聊。':'群里发不了会尝试私聊。还没添加机器人为好友就跳过。');
}
function renderNotifications(focus){
  clearTimeout(visitTicker);
  const box=popup.querySelector('.notifications');
  const settings=game.notifications;
  const personal=selectedChoice().scope==='c2c';
  const fields=['quiet','hungry','danger','complete','available','private_available'];
  fields.push(personal?'paused':'own');
  if(!fields.every(k=>typeof settings?.[k]==='boolean') ||
     !(personal?settings.delivery==='private':['group','private'].includes(settings.delivery))){
    box.innerHTML=html`<p role="alert">暂时读不到你的设置，请刷新后再试。</p>
      <button class="notify-retry" data-open="refresh">刷新档案</button>`.value;
    return;
  }
  const once=personal?null:game.once;
  const remaining=Date.parse(once?.until)-Date.now()-(offset || 0);
  const covered=settings.complete || (settings.own && once?.mine);
  const anyEnabled=(!personal && settings.own) || settings.hungry || settings.danger || settings.complete || settings.quiet ||
    (remaining>0 && once.subscribed);
  function option(key,symbol,name,hint,enabled=settings[key]){
    const labels=key==='delivery' ? [['group','群里 @ 我'],['private','私聊我']] : [['on','开启'],['off','关闭']];
    const selected=key==='delivery'?settings.delivery:enabled?'on':'off';
    const choice=([value,label])=>html`<label>
      <input type="radio" name="${key}" value="${value}" ${value===selected?'checked':''}>
      <span>${icon('check')}${label}</span>
    </label>`;
    return html`<div class="notify-option ${key}" role="radiogroup" aria-labelledby="name-${key}" aria-describedby="hint-${key}">
      ${icon(symbol)}<b id="name-${key}">${name}</b>
      <div class="notify-choices">${labels.map(choice)}</div>
      <small id="hint-${key}">${hint}</small>
    </div>`;
  }
  const unavailable=settings.delivery==='private' && !settings.private_available;
  box.innerHTML=html`
    ${personal?html`<section class="notify-personal">
      <h3>${icon('person')}QQ 私聊提醒${settings.paused?html`<span>已暂停</span>`:''}</h3>
      <small>${settings.paused?'已连续 7 天未在私聊里使用养成。下次使用时会恢复已开启的提醒。':'加好友并允许主动消息后，在私聊里使用养成会自动订阅。连续 7 天未使用会暂停。'}手动关闭的项目不会自动开启。</small>
    </section>`:html`<div class="notify-list">${option('delivery','bell','提醒方式',deliveryHint(settings))}</div>`}
    ${unavailable?html`<p role="status" class="notify-unavailable">${icon('info')}要收到主动提醒，请添加机器人为好友，并允许接收私聊主动消息。</p>`:''}
    ${remaining>0?html`<div class="notify-once">
      ${covered && !once.subscribed
        ? html`<span>${icon('check')}已开启这次的结束提醒，无需重复订阅。</span>`
        : option('once','clock','只提醒这一次',covered?'关闭后，常规提醒仍然有效。':'这次打工或约会结束后自动关闭。',once.subscribed)}
    </div>`:''}
    ${personal?'':html`<div class="notify-list">
      ${option('own','person','自动提醒','打工或约会结束时提醒发起人。饿了或濒危时，若没人订阅该项，就提醒最近照料丛雨的人。')}
    </div>`}
    <section aria-labelledby="notify-always">
      <h3 id="notify-always">${personal?'提醒内容':'不管谁照料，都提醒我'}</h3>
      <div class="notify-list">
        ${option('hungry','food','丛雨饿了','饱腹度低于 30')}
        ${option('danger','profile','丛雨濒危','饱腹度低于 10，且健康度低于 20')}
        ${option('complete','clock','活动结束','打工或约会结束时提醒我')}
      </div>
    </section>
    <div class="notify-list">
      ${option('quiet','moon','夜间免打扰','北京时间 23:00 到次日 08:00 不提醒我')}
    </div>
    <button class="notify-off" data-op="notify_off" aria-describedby="notify-off-hint" ${anyEnabled?'':'disabled'}>
      ${anyEnabled?'关闭全部提醒':'已关闭全部提醒'}
    </button>
    <small id="notify-off-hint">${personal?'只影响当前私聊，同时关闭夜间免打扰。':'同时取消本次订阅并关闭夜间免打扰。'}</small>`.value;
  if(remaining>0){
    const row=box.querySelector('.notify-once');
    visitTicker=setTimeout(()=>row.remove(),remaining);
  }
  if(focus)box.querySelector('input[name="'+focus+'"]:checked')?.focus({preventScroll:true});
}
popup.addEventListener('change',e=>{
  const input=e.target;
  if(!input.matches('.notify-choices input') || busy)return;
  if(input.name==='delivery')return submit('notify_delivery',input.value);
  const once=input.name==='once';
  submit(once?'notify_once':'notify_preference',input.value+','+(once?game.once.until:input.name));
});
async function openAction(op,name) {
  if(op==='close')return closeDialog(popup.hasAttribute('open')?popup:main.querySelector('dialog'));
  if(op==='refresh') { if(popup.hasAttribute('open'))closeDialog(popup);return loadPlay(); }
  if(op==='pick') return loadPlay();
  if(op==='leaderboard')return openLeaderboard();
  if(op==='visitors')return openVisitors();
  if(op==='notifications')return openNotifications();
  if(op==='welcome')return welcomeDialog();
  if(op==='image_style')return imageStyleDialog();
  if(['ranking','pool','reward','revive'].includes(op)) return openInfo(op);
  if(op==='picture') return submit(op);
  if(op==='share'||op==='bind')return chooseBinding(op);
  if(op==='help') return modal('养成说明',html`<p>在页面顶部切换养成档案。互动、金币和购买都使用选中的档案。共享档案只显示一次，展开后可选择关联会话，抽卡按会话分别记录。</p>
    <p>在「更多」中点「绑定群聊」，选择要共享档案的群。涉及的每个群都需要你是群主或 QQ 管理员。</p>
    <p>通过互动增加好感度，打工获取金币。元气越低，行动耗时越长。好感度超过 2000 后可约会。</p>
    <p>饱腹会随时间下降，过低会损失健康。可到商店喂食、用药、送礼，或每天向丛雨道早晚安。</p>`);
  if(op==='voice'||op==='phone') {
    const [title,label,description]={
      voice:['丛雨语录','搜索台词','输入中文或日文关键词，留空随机播放。'],
      phone:['绑定手机号','手机号','仅保存手机号摘要。若该号码已绑定其他档案，将改绑到当前档案。']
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
async function submit(op,value='',binding) {
  if(busy) return;
  busy=true;
  const version=routeVersion;
  const choice=selectedChoice();
  const media=['picture','voice','previous','next'].includes(op);
  const notice=['notify_once','notify_preference','notify_off','notify_delivery'].includes(op);
  const stamp=dialogVersion;
  let operation;
  if(!media)pages.clear();
  if(notice){
    popup.querySelector('.notify-hint [role=status]').textContent='保存中…';
    popup.querySelectorAll('.notify-choices input,.notify-off').forEach(input=>input.disabled=true);
  }else loadingModal(media?'正在查找':'正在处理');
  try {
    const id=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
    const target=binding?.target || game;
    operation=request('operate',{id,op,value,key:target.key,revision:target.revision,sourceRevision:binding?.source.revision});
    if(!media)pendingWrite=operation;
    const result=await operation;
    if(version!==routeVersion)return;
    if(notice){
      if(!result.notifications)throw new PanelError('请刷新档案，确认最新设置。');
      game.notifications=result.notifications;
      game.once=result.once;
      if(sceneOpen(stamp)){
        renderNotifications(op==='notify_preference'?value.split(',')[1]:op.slice('notify_'.length));
        popup.querySelector('.notify-hint [role=status]').textContent='已保存';
      }
      return;
    }
    if(result.number) return navigate(url('draw/'+result.number,{room:choice.room}));
    if(media) return mediaView(result);
    const scene=op==='action'?value:op==='buy'?game.goods.find(i=>i.name===value)?.category:
      ['readopt','checkpoint'].includes(op)?'start':op;
    await loadPlay(choice,{refreshing:true});
    if(version!==routeVersion)return;
    modal(result.title || (result.changes?result.message:'操作完成'),html`
      ${chibi(scene,'feedback')}
      ${result.changes?html`${effects(result.changes)}<div class="rank">剩余金币${cost(result.balance)}</div>`:html`<p>${result.message}</p>`}
      <button class="primary" data-open="close">知道了</button>`);
  } catch(err) {
    if(version!==routeVersion)return;
    if(!media && playPages.includes(section))await loadPlay(choice,{refreshing:true});
    if(version!==routeVersion)return;
    if(notice && !sceneOpen(stamp))return;
    modal(media?'素材暂不可用':'操作提示',html`<p>${errorText(err)}</p>${media&&op!=='picture'?trigger('voice','重新搜索','search'):''}`);
  } finally {
    if(pendingWrite===operation)pendingWrite=null;
    if(version===routeVersion)busy=false;
  }
}
popup.addEventListener('cancel',e=>{if(busy)e.preventDefault()});
popup.addEventListener('close',()=>{
  if(popup.hasAttribute('open'))return;
  clearTimeout(visitTicker);
  const closed=++dialogVersion;
  popup.querySelector('audio')?.pause();
  const clear=()=>{if(closed===dialogVersion)popup.innerHTML='';};
  if(motion)motion.afterClose(popup,clear);else clear();
});
popup.addEventListener('submit',e=>{
  e.preventDefault();
  const form=e.target, op=form.dataset.entry;
  if(op==='welcome')return submit(op,JSON.stringify(welcomeValues(form)));
  submit(op,form.querySelector('input').value.trim());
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
      if(tab==='feed') return navigate(url('shop')+'#feed');
      if(b.getAttribute('aria-pressed')==='true')return;
      const direction=selectTab(b);
      const shopTab=section==='shop';
      if(shopTab){
        category=tab;
        if(location.hash==='#feed')history.replaceState(null,'',url(path,query));
      }else group=tab;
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
if(qqNavigation){
  if(portrait.addEventListener)portrait.addEventListener('change',updateTitle);
  else portrait.addListener(updateTitle);
  updateTitle();
}
load().catch(()=>notice('页面未能打开，请重试或使用系统浏览器。','重新加载',location.href));
