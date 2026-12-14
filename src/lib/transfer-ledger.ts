// Internal to the release Durable Object. No public URL forwards to this handler.
// Operations are synchronous between reads and writes, including range reservations.
export const HOUR=3600_000;
const DAY=24*HOUR, GiB=1024**3;
const reply=(value:object,status=200)=>Response.json(value,{status});
export function initLedger(sql:SqlStorage){
 sql.exec('CREATE TABLE IF NOT EXISTS tickets (hash TEXT PRIMARY KEY, code TEXT UNIQUE, scope TEXT, owner TEXT, until_ms INTEGER)');
 sql.exec('CREATE TABLE IF NOT EXISTS usage_totals (subject TEXT PRIMARY KEY, calls INTEGER, bytes INTEGER, until_ms INTEGER)');
 sql.exec('CREATE TABLE IF NOT EXISTS transfers (id TEXT PRIMARY KEY, owner TEXT, until_ms INTEGER)');
}
export function expireLedger(sql:SqlStorage,now:number){
 sql.exec('DELETE FROM tickets WHERE until_ms<=?',now);
 sql.exec('DELETE FROM usage_totals WHERE until_ms<=?',now);
 sql.exec('DELETE FROM transfers WHERE until_ms<=?',now);
 return sql.exec<{t:number|null}>('SELECT min(t) AS t FROM (SELECT min(until_ms) t FROM tickets UNION ALL SELECT min(until_ms) FROM usage_totals UNION ALL SELECT min(until_ms) FROM transfers)').one().t;
}
type Ticket={scope:string;owner:string;until_ms:number};
export type Operation=
 |{action:'start';hash:string;scope:string;code:string;network:string}
 |{action:'allow';owner:string;code:string}
 |{action:'issue';hash:string;scope:string;owner:string}
 |{action:'read';hash:string;scope:string}
 |{action:'reserve';owner:string;size:number;id:string}
 |{action:'done';id:string};
export function ledger(sql:SqlStorage,op:Operation,now=Date.now()){
 const busy=()=>reply({error:'transfer_limit'},429);
 const invalid=()=>reply({error:'expired_or_invalid'},401);
 function consume(key:string,period:number,maxCalls:number,maxBytes=0,bytes=0){
  const subject=key+':'+Math.floor(now/period);
  const result=sql.exec('INSERT INTO usage_totals VALUES(?,1,?,?) ON CONFLICT(subject) DO UPDATE SET calls=calls+1,bytes=bytes+excluded.bytes WHERE calls<? AND bytes+excluded.bytes<=? RETURNING calls',
    subject,bytes,(Math.floor(now/period)+1)*period,maxCalls,maxBytes);
  return result.toArray().length===1;
 }
 if(op.action==='start'){
  if(!consume('device:'+op.network,HOUR,12)||!consume('devices',HOUR,2000))return busy();
  sql.exec("INSERT INTO tickets VALUES(?,?,?,'',?)",op.hash,op.code,op.scope,now+600000);
  return reply({ok:true});
 }
 if(op.action==='allow'){
  if(!consume('approve:'+op.owner,HOUR,20))return busy();
  const ok=sql.exec("UPDATE tickets SET owner=?,until_ms=? WHERE code=? AND owner='' AND until_ms>? RETURNING hash",op.owner,now+2*HOUR,op.code,now).toArray().length;
  return ok===1?reply({ok:true}):invalid();
 }
 if(op.action==='issue'){
  if(!consume('links:'+op.owner,HOUR,60))return busy();
  sql.exec('INSERT INTO tickets VALUES(?,NULL,?,?,?)',op.hash,op.scope,op.owner,now+4*HOUR);
  return reply({ok:true});
 }
 if(op.action==='read'){
  const ticket=sql.exec<Ticket>('SELECT scope,owner,until_ms FROM tickets WHERE hash=? AND until_ms>?',op.hash,now).toArray()[0];
  if(!ticket||ticket.scope!==op.scope)return invalid();
  if(!ticket.owner)return reply({pending:true},202);
  return reply({owner:ticket.owner});
 }
 if(op.action==='done'){
  sql.exec('DELETE FROM transfers WHERE id=?',op.id);
  return reply({ok:true});
 }
 if(op.action==='reserve'){
  const n=op.size;
  if(!Number.isSafeInteger(n)||n<=0||n>8*GiB)return busy();
  if(sql.exec<{n:number}>('SELECT count(*) n FROM transfers WHERE owner=? AND until_ms>?',op.owner,now).one().n>=6)return busy();
  if(!consume('member:'+op.owner,DAY,24000,8*GiB,n))return busy();
  if(!consume('all',DAY,1000000,256*GiB,n)){
   sql.exec('UPDATE usage_totals SET calls=calls-1,bytes=bytes-? WHERE subject=?',n,'member:'+op.owner+':'+Math.floor(now/DAY));
   return busy();
  }
  sql.exec('INSERT INTO transfers VALUES(?,?,?)',op.id,op.owner,now+2*HOUR);
  return reply({ok:true});
 }
 return invalid();
}
