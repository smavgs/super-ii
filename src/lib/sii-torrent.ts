import release from '../data/sii-torrent/release.json';

export const {rows,client}=release;
export type Package=typeof rows[number];
export const baseOf=(item: Package)=>rows.find(r=>r.kind==='siis' && r.target===item.base);
export const firstBytes=(item: Package)=>item.size+(baseOf(item)?.size??0);
// Only the two LiquidAI originals have pinned GGUF mirrors. The Turkish source is BF16.
export const originalFirstBytes=(item:Package)=>{
 const base=baseOf(item);
 return base?.repo==='LiquidAI/LFM3-1.7B-GGUF'?item.size+base.original:undefined;
};
export const mb=(bytes:number)=>bytes>=1e9?(bytes/1e9).toFixed(2)+' GB':(bytes/1e6).toFixed(2)+' MB';
export const variant=(r:Package)=>r.kind==='siis'?r.output.replace('LFM3-1.7B-','').replace('Turkish-','').replace('.gguf',''):
  r.output.endsWith('.safetensors')?'MLX 4-bit':r.title.split('(').pop()!.replace(')','');
export const shaHex=(bytes:Uint8Array)=>Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('');
export const files = new Map<string,{bytes:number;hash:string}>();
for(const item of rows){
  files.set('/'+item.key,{bytes:item.size,hash:item.sha});
  files.set('/'+item.proofKey,{bytes:item.proofSize,hash:item.proofSha});
}
files.set('/'+client.r2_key,{bytes:client.size_bytes,hash:client.sha256});

export function byteRange(header:string|null,size:number){
 if(header===null)return null;
 const m=/^bytes=(\d*)-(\d*)$/i.exec(header.trim());
 if(!m || (!m[1]&&!m[2]))return false;
 const a=Number(m[1]), b=Number(m[2]);
 if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b))return false;
 const start=m[1]?a:Math.max(0,size-b);
 const end=m[1]&&m[2]?Math.min(size-1,b):size-1;
 return start>=size||end<start?false:{offset:start,length:end-start+1};
}

// Closed release manifest. Unknown paths never produce an R2 lookup.
export async function torrentDownload(request:Request,bucket:R2Bucket|undefined,path:string){
 const file=files.get(path);
 if(!file)return null;
 if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:{allow:'GET, HEAD'}});
 const unavailable=()=>new Response('Download unavailable',{status:503,headers:{'cache-control':'no-store','retry-after':'60'}});
 if(!bucket)return unavailable();
 const tag='"'+file.hash+'"';
 const ifRange=request.headers.get('if-range');
 const range=byteRange(ifRange&&ifRange!==tag?null:request.headers.get('range'),file.bytes);
 if(range===false)return new Response(null,{status:416,headers:{'content-range':'bytes */'+file.bytes,'cache-control':'no-store'}});
 try{
   const key=path.slice(1);
   const obj=request.method==='HEAD'?await bucket.head(key):await bucket.get(key,range?{range}:{});
   if(!obj||obj.size!==file.bytes||obj.customMetadata?.sha256!==file.hash)return unavailable();
   const headers=new Headers({'cache-control':'private, no-store, no-transform',
    'accept-ranges':'bytes','x-content-type-options':'nosniff','content-type':'application/octet-stream',
    'content-disposition':'attachment; filename="'+key.split('/').pop()+'"',
    'content-length':String(range?.length??file.bytes),'x-checksum-sha256':file.hash,
    'cross-origin-resource-policy':'same-origin',
    'access-control-expose-headers':'Content-Range, ETag, X-Checksum-SHA256, Content-Length','etag':tag});
   if(path.startsWith('/clients/'))headers.set('link','<https://superii.site/clients/sii-unfold-NOTICE.txt>; rel="license"');
   else headers.set('link','<https://superii.site/capsules/LFM3-1.7B/LICENSE.txt>; rel="license"');
   if(range)headers.set('content-range','bytes '+range.offset+'-'+(range.offset+range.length-1)+'/'+file.bytes);
   if(request.method==='GET'&&!('body' in obj))return unavailable();
   return new Response('body' in obj?(obj as R2ObjectBody).body:null,{status:range?206:200,headers});
 }catch{return unavailable()}
}
