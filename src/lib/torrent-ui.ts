import {torrentCopy} from './torrent-copy';
import {receive} from './transfer-intent';
import {formattedDuration} from './torrent-commands';
const t=torrentCopy(document.documentElement.lang);
const root=document.querySelector<HTMLElement>('.tx')!;
type SearchScope={querySelector(selector:string):unknown;querySelectorAll(selector:string):ArrayLike<unknown>};
const find=<T=HTMLElement>(selector:string,el:SearchScope=root)=>el.querySelector(selector) as T;
const all=<T=HTMLElement>(selector:string,el:SearchScope=root)=>Array.from(el.querySelectorAll(selector)) as T[];
let timeout:number;
export function toast(message:string){
 const box=find('.tx-toast');
 window.clearTimeout(timeout);box.textContent=message;box.hidden=false;
 timeout=window.setTimeout(()=>{box.hidden=true},4300);
}
async function copy(text:string){
 try{await navigator.clipboard.writeText(text);toast(t('Copied','Скопировано','已复制'))}
 catch{window.prompt(t('Copy this text','Скопируйте текст','请复制文本'),text)}
}
root.addEventListener('click',async(event)=>{
 const button=(event.target as Element).closest('button');
 if(!button)return;
 const {copy:value,share,qr}=button.dataset;
 if(value)await copy(value);
 if(share){
  if(!navigator.share)return copy(share);
  try{await navigator.share({title:'Sii Torrent',url:share})}
  catch(err){if((err as Error).name!=='AbortError')await copy(share)}
 }
 if(qr){
  const canvas=find<HTMLCanvasElement>('canvas',button.closest('.tx-detail')!);
  try{
   if(canvas.hidden){
    const {default:qrcode}=await import('qrcode');
    await qrcode.toCanvas(canvas,qr,{width:210,margin:4});
   }
   canvas.hidden=!canvas.hidden;
   button.setAttribute('aria-expanded',String(!canvas.hidden));
  }catch{await copy(qr)}
 }
});
function revealPanel(){
 const panel=document.getElementById(location.hash.slice(1));
 if(panel instanceof HTMLDetailsElement&&panel.classList.contains('tx-panel')){
  panel.open=true;
  requestAnimationFrame(()=>panel.scrollIntoView({block:'start'}));
 }
}
window.addEventListener('hashchange',revealPanel);
root.addEventListener('click',e=>{
 const anchor=(e.target as Element).closest('a');
 if(anchor?.hash&&anchor.hash===location.hash)revealPanel();
});
revealPanel();
if(root.hasAttribute('data-torrent'))directory();
if(root.querySelector('.tx-row[data-hash]'))liveStatus();
function liveStatus(){
 const cards=all('.tx-row[data-hash]');
 const refresh=find<HTMLButtonElement>('#tx-refresh');
 async function stats(){
  refresh.disabled=true;
  let data:Record<string,{seeds:number;peers:number}>={};
  let hosted:Record<string,boolean|null>={};
  let asOf='';
  try{
   const response=await fetch('/api/torrent/status',{cache:'no-store',signal:AbortSignal.timeout(9000)});
   if(!response.ok)throw Error();
   const body=await response.json() as {asOf:number;stats:typeof data;hosted?:{at:number;entries:typeof hosted}};
   if(body.hosted&&Math.abs(body.asOf-body.hosted.at)<180000)hosted=body.hosted.entries??{};
   data=body.stats??{};asOf=' · '+new Date(body.asOf).toLocaleTimeString();
  }catch{asOf=' · '+t('Unavailable','Нет данных','暂无数据')}
  for(const card of cards){
   const result=data[card.dataset.hash!];
   const up=hosted[card.dataset.hash!];
   const badge=find('[data-hosted]',card);
   const label=up===true?t('Online','В сети','在线'):up===false?t('Offline','Не в сети','离线'):t('Status unavailable','Нет данных','状态未知');
   badge.dataset.live=up===true?'online':up===false?'offline':'unknown';
   badge.textContent=up===true?'1/1':up===false?'0/1':'–/1';
   badge.title='Super ii · '+label;
   badge.setAttribute('aria-label',badge.title+' · '+badge.textContent);
   find('[data-source-label]',card).textContent=badge.title;
   find('[data-seeds]',card).textContent=String(result?.seeds??'–');
   find('[data-peers]',card).textContent=String(result?.peers??'–');
  }
  find('span',refresh).textContent=t('Refresh availability','Обновить пиры','刷新节点')+asOf;
  refresh.disabled=false;
 }
 refresh.addEventListener('click',stats);
 let checkedAt=Date.now();
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&Date.now()-checkedAt>120000){checkedAt=Date.now();void stats()}});
 window.setInterval(()=>{if(!document.hidden&&!refresh.disabled){checkedAt=Date.now();void stats()}},120000);
 void stats();
}
function directory(){
 const search=find<HTMLInputElement>('#tx-search'),format=find<HTMLSelectElement>('#tx-format');
 const cards=all('.tx-row'),tabs=all<HTMLAnchorElement>('[data-filter]');
 const shelf=find('#tx-shelf'),empty=find('.tx-empty');
 const api='/api/torrent/shelf',storeKey='sii-shelf-v1';
 const buttons=all<HTMLButtonElement>('[data-save]');
 let saved=new Set<string>(),scope='pending',busy=false,mode='all';
 const listed=new Set(cards.map(r=>r.id));
 function update(){
  let count=0;
  const terms=search.value.toLowerCase().trim().split(/\s+/);
  for(const card of cards){
   const matches=mode==='all'||(mode==='shelf'?saved.has(card.id):card.dataset.kind===(mode==='capsules'?'siic':'siis'));
   card.hidden=!matches||![...terms,format.value].every(w=>card.dataset.search!.includes(w));
   if(!card.hidden)count++;
  }
  for(const tab of tabs){
   if(tab.dataset.filter===mode)tab.setAttribute('aria-current','true');
   else tab.removeAttribute('aria-current');
  }
  find('#tx-total').textContent=String(count);
  shelf.hidden=mode!=='shelf';
  find('span',shelf).textContent=scope==='member'?t('Private shelf · Synced to your account','Личная полка · Синхронизация с аккаунтом','私人收藏 · 同步至账号'):
   scope==='browser'?t('Saved in this browser only. Sign in to use your separate account shelf.','Сохранено в этом браузере. Войдите, чтобы открыть отдельную полку аккаунта.','仅保存在此浏览器内。登录以使用独立的账号收藏夹。'):
   scope==='pending'?t('Loading…','Загрузка…','加载中…'):t('Shelf unavailable. Reload the page to try again.','Полка недоступна. Обновите страницу.','收藏暂不可用，请刷新页面。');
  empty.hidden=count>0;
  find('p',empty).textContent=mode==='shelf'&&!saved.size?(scope==='pending'||scope==='offline'?'':t('Open a file and choose “Save to Sii Shelf” to find it here.','Откройте файл и нажмите «На Sii Shelf».','打开条目并点击“收藏至 Sii Shelf”。')):t('No matching files.','Нет подходящих файлов.','没有匹配文件。');
  for(const button of buttons){
   const active=saved.has(button.dataset.save!);
   button.textContent=active?'★ '+t('Saved · Remove','Сохранено · Убрать','已收藏 · 移除'):'☆ '+t('Save to Sii Shelf','На Sii Shelf','收藏至 Sii Shelf');
   button.setAttribute('aria-pressed',String(active));button.disabled=busy||!['member','browser'].includes(scope);
  }
 }
 function displayHash(){
  const hash=location.hash.slice(1);
  const selected=cards.find(c=>c.id===hash);
  if(!selected&&hash&&!tabs.some(a=>a.dataset.filter===hash))return;
  mode=selected?'all':hash||'all';
  search.value='';format.value='';
  for(const card of cards)find<HTMLDetailsElement>('details',card).open=card===selected;
  update();
  if(selected)requestAnimationFrame(()=>selected.scrollIntoView({block:'start'}));
  else if(hash)requestAnimationFrame(()=>find('.tx-filter').scrollIntoView({block:'nearest'}));
 }
 window.addEventListener('hashchange',displayHash);
 root.addEventListener('click',e=>{
  const anchor=(e.target as Element).closest('a');
  if(anchor?.hash&&anchor.hash===location.hash)displayHash();
 });
 for(const card of cards){
  find('details',card).addEventListener('toggle',event=>{
   const open=(event.target as HTMLDetailsElement).open;
   if(open&&!card.hidden&&mode==='all'&&!search.value&&!format.value)history.replaceState(null,'','#'+card.id);
   if(!open&&location.hash==='#'+card.id)history.replaceState(null,'',location.pathname+location.search);
  });
 }
 search.addEventListener('input',update);format.addEventListener('change',update);
 function normalize(ids:unknown){
  if(!Array.isArray(ids))throw Error();
  return new Set<string>(ids.filter(k=>listed.has(k)));
 }
 async function load(){
  try{
   const response=await fetch(api,{cache:'no-store'});
   if(response.status===401){
    saved=normalize(JSON.parse(localStorage.getItem(storeKey)??'[]'));scope='browser';
   }else if(response.ok){
    saved=normalize((await response.json() as {ids:unknown}).ids);scope='member';
   }else throw Error();
  }catch{scope='offline'}
  update();
 }
 for(const b of buttons)b.addEventListener('click',async()=>{
  if(busy)return;
  const id=b.dataset.save!,adding=!saved.has(id);
  if(scope==='browser'&&adding){
   const path=receive(id,'save');
   try{sessionStorage.setItem('sii-continue',JSON.stringify([path,Date.now()]))}catch{}
   const prefix=location.pathname.replace(/\/torrent\/?$/,'');
   location.assign(prefix+path);return;
  }
  busy=true;update();
  try{
   if(scope==='member'){
    const response=await fetch(api,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id,saved:adding})});
    if(!response.ok)throw Error();
    saved=normalize((await response.json() as {ids:unknown}).ids);
   }else if(scope==='browser'){
    const next=normalize(JSON.parse(localStorage.getItem(storeKey)??'[]'));
    if(adding)next.add(id);else next.delete(id);
    localStorage.setItem(storeKey,JSON.stringify([...next]));saved=next;
   }else throw Error();
   toast(adding?(scope==='browser'?t('Saved on this browser','Сохранено в этом браузере','已保存到此浏览器'):t('Saved to Sii Shelf','Сохранено на Sii Shelf','已收藏至 Sii Shelf')):t('Removed from shelf','Убрано с полки','已取消收藏'));
  }catch{toast(t('Could not update. Please reload.','Не удалось обновить. Перезагрузите страницу.','更新失败，请刷新页面。'))}
  finally{busy=false;update()}
 });
 const speed=find<HTMLInputElement>('#tx-speed');
 function compare(){
  find('output').textContent=speed.value+' Mbps';
  for(const line of all('.tx-bar'))find('strong',line).textContent=formattedDuration(Number(line.dataset.bytes),Number(speed.value));
 }
 speed.addEventListener('input',compare);compare();
 displayHash();update();void load();
 try{
  const base=sessionStorage.getItem('sii-matched-base');
  if(base)for(const card of cards)if(card.dataset.base===base)find('.tx-ready',card).hidden=false;
 }catch{/* Private browsing may disable storage. */}
}
