import {expireLedger,initLedger,ledger,HOUR,type Operation} from './transfer-ledger';
import {rows,shaHex} from './sii-torrent';

const allowed=new Set(rows.map(row=>row.infohash));
const noStore={'cache-control':'private, no-store','content-type':'application/octet-stream','x-content-type-options':'nosniff'};
const fail=()=>new Response('d14:failure reason17:Invalid announce.e',{headers:noStore});
const interval=600;
const ttl=interval*1500;
const cap=256;

// info_hash is exactly 20 arbitrary bytes, not a UTF-8 URLSearchParams string.
export function rawHash(search:string){
 const matches=search.slice(1).split('&').filter(x=>x.startsWith('info_hash='));
 if(matches.length!==1)return '';
 const raw=matches[0].slice(10);
 if(!/^(?:%[0-9a-fA-F]{2}|[\x21-\x24\x26-\x7e]){20}$/.test(raw))return '';
 return [...raw.replaceAll('+',' ').replace(/%([\da-f]{2})/gi,(_,h)=>String.fromCharCode(parseInt(h,16)))]
  .map(c=>c.charCodeAt(0).toString(16).padStart(2,'0')).join('');
}

// Use only the edge-observed address. Never relay a supplied IP, URL or peer ID.
export function compactAddress(ip:string,port:number){
 if(!Number.isInteger(port)||port<1||port>65535)return '';
 let bytes:number[]=[];
 if(/^(?:\d{1,3}\.){3}\d{1,3}$/.test(ip)){
  bytes=ip.split('.').map(Number);
  const [a,b]=bytes;
  if(bytes.some(n=>n>255)||[0,10,127].includes(a)||a>=224||(a===169&&b===254)||(a===172&&b>=16&&b<=31)||(a===192&&b===168)||(a===100&&b>=64&&b<=127)||(a===198&&[18,19].includes(b)))return '';
 }else if(/^[23][a-f\d]{3}:[a-f\d:]+$/i.test(ip)){
  let normalized:string;
  try{normalized=new URL('http://['+ip+']/').hostname.slice(1,-1)}catch{return ''}
  const [l,r]=normalized.split('::');
  const first=l.split(':'), last=r?r.split(':'):[];
  const words=first.concat(Array(8-first.length-last.length).fill('0'),last);
  bytes=words.flatMap(h=>[parseInt(h,16)>>8,parseInt(h,16)&255]);
 }else return '';
 return shaHex(Uint8Array.from([...bytes,port>>8,port&255]));
}

export function announceResponse(counts:{seeds:number;peers:number},addresses:string[]){
 const packets=(n:number)=>addresses.filter(s=>s.length===n).join('').match(/../g)?.map(h=>parseInt(h,16))??[];
 const v4=packets(12),v6=packets(36);
 const text=(s:string)=>new TextEncoder().encode(s);
 const pre='d8:completei'+counts.seeds+'e10:incompletei'+counts.peers+'e8:intervali'+interval+'e5:peers'+v4.length+':';
 return new Response(new Uint8Array([...text(pre),...v4,...text('6:peers6:'+v6.length+':'),...v6,101]),{headers:noStore});
}

// One SQLite-backed directory for the signed catalogue, with bounded, expiring membership.
export class SiiSwarm {
 private sql: SqlStorage;
 private sample?:Promise<{at:number;entries:Record<string,boolean|null>}>;
 constructor(private state:DurableObjectState,private bindings:{SHOWCASE_MEDIA?:R2Bucket}={}){

  this.sql=state.storage.sql;
  initLedger(this.sql);
  this.sql.exec('CREATE TABLE IF NOT EXISTS active (hash TEXT, addr TEXT, seed INTEGER, until_ms INTEGER, PRIMARY KEY(hash,addr))');
 }
 // Probe the actual object, not the presence of its URL. Coalesce concurrent refreshes.
 private async availability(){
  if(this.sample && Date.now()-(await this.sample).at<120000)return this.sample;
  this.sample=(async()=>{
   const entries:Record<string,boolean|null>={};
   await Promise.all(rows.map(async row=>{
    try{
     const obj=await this.bindings.SHOWCASE_MEDIA?.get(row.key,{range:{offset:0,length:16}});
     entries[row.infohash]=!obj?false:obj.size===row.size&&obj.customMetadata?.sha256===row.sha&&(await obj.arrayBuffer()).byteLength===16;
    }catch{entries[row.infohash]=null}
   }));
   return {entries,at:Date.now()};
  })();
  return this.sample;
 }
 private clean(){this.sql.exec('DELETE FROM active WHERE until_ms<=?',Date.now())}
 async alarm(){
  const ticket=expireLedger(this.sql,Date.now());
  this.clean();
  const next=this.sql.exec<{expire:number|null}>('SELECT min(until_ms) AS expire FROM active').one().expire;
  if(ticket||next)await this.state.storage.setAlarm(Math.min(next??Infinity,ticket??Infinity,Date.now()+HOUR));
 }
 async fetch(request:Request){
  const url=new URL(request.url);
  if(url.pathname==='/internal/transfer' && request.method==='POST' && url.hostname==='ledger'){
   const op=await request.json<Operation>();
   if(await this.state.storage.getAlarm()===null)await this.state.storage.setAlarm(Date.now()+HOUR);
   return ledger(this.sql,op);
  }
  if(url.pathname==='/api/torrent/status'){
   const stats=Object.fromEntries(rows.map(r=>[r.infohash,{seeds:0,peers:0}]));
   for(const row of this.sql.exec<{hash:string;seeds:number;peers:number}>('SELECT hash, sum(seed) AS seeds, count(*)-sum(seed) AS peers FROM active WHERE until_ms>? GROUP BY hash',Date.now())){
    if(allowed.has(row.hash))stats[row.hash]={seeds:row.seeds,peers:row.peers};
   }
   const hosted=await this.availability();
   return Response.json({asOf:Date.now(),stats,hosted},{headers:{'cache-control':'public, max-age=30'}});
  }
  const p=url.searchParams;
  const hash=rawHash(url.search);
  const addr=compactAddress(request.headers.get('x-edge-ip')??'',Number(p.get('port')));
  const event=p.get('event')??'';
  if(!addr||!allowed.has(hash)||!['','started','stopped','completed'].includes(event)||!/^\d{1,20}$/.test(p.get('left')??''))return fail();
  const now=Date.now();
  const list=()=>this.sql.exec<{addr:string;seed:number}>('SELECT addr,seed FROM active WHERE hash=? AND until_ms>?',hash,now).toArray();
  if(event==='stopped')this.sql.exec('DELETE FROM active WHERE hash=? AND addr=?',hash,addr);
  else{
   const peers=list();
   if(peers.length<cap||peers.some(a=>a.addr===addr)){
    this.sql.exec('INSERT OR REPLACE INTO active VALUES (?,?,?,?)',hash,addr,Number(Number(p.get('left'))===0),now+ttl);
    if(await this.state.storage.getAlarm()===null)await this.state.storage.setAlarm(now+ttl);
   }
  }
  const all=list(), seeds=all.filter(a=>a.seed===1).length;
  const count=Math.min(40,Math.max(0,Number(p.get('numwant')??30)));
  const other=all.filter(x=>x.addr!==addr);
  const start=Math.floor(Math.random()*other.length);
  const selected=other.slice(start).concat(other.slice(0,start)).slice(0,count);
  return announceResponse({seeds,peers:all.length-seeds},selected.map(x=>x.addr));
 }
}

export async function swarmRoute(request:Request,ns:DurableObjectNamespace|undefined,ctx:ExecutionContext){
 const url=new URL(request.url);
 const status=url.pathname==='/api/torrent/status';
 if(!status&&url.pathname!=='/api/torrent/announce')return null;
 if(request.method!=='GET')return new Response(null,{status:405});
 if(!ns)return new Response(null,{status:503});
 if(!status&&(!allowed.has(rawHash(url.search))||url.search.length>2048||request.headers.has('sec-fetch-site')))return fail();
 const edgeCache=(caches as CacheStorage & {default:Cache}).default;
 const key=new Request(url.origin+'/api/torrent/status');
 if(status){
  const cached=await edgeCache.match(key);
  if(cached)return cached;
 }
 const stub=ns.get(ns.idFromName('sii-release-directory-v1'));
 const response=await stub.fetch(status?key:new Request(url,{headers:{'x-edge-ip':request.headers.get('cf-connecting-ip')??''}}));
 if(status&&response.ok)ctx.waitUntil(edgeCache.put(key,response.clone()));
 return response;
}
