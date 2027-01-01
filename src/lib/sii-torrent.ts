import communityData from '../data/sii-torrent/communityq4.json';
import deepseekData from '../data/sii-torrent/deepseek.json';
import ornithData from '../data/sii-torrent/ornith.json';
import gptossData from '../data/sii-torrent/gptoss.json';
import miniData from '../data/sii-torrent/minicpm5.json';
import gemma4Data from '../data/sii-torrent/gemma4.json';
import qwen35Data from '../data/sii-torrent/qwen35.json';
import inklingData from '../data/sii-torrent/inkling.json';
import doryData from '../data/sii-torrent/dory.json';
import mistralData from '../data/sii-torrent/mistral.json';
import release from '../data/sii-torrent/release.json';

export const {client,previousClient,legacyClient}=release;
export const rows=release.rows.map(row=>{
 const kind=row.kind;
 if(kind!=='siic'&&kind!=='siis')throw new Error('Unknown Sii package type');
 return {...row,kind} as const;
});
export const upstream={...release.upstream,kind:'upstream' as const};
export const mistralBase={...mistralData.base,kind:'upstream' as const};
export const finetune=rows.find(r=>r.id===mistralData.finetune.id)!;
export const finetuneSource=mistralData.finetune.source;
export const doryBases=doryData.bases.map(base=>({...base,kind:'upstream' as const}));
export const inklingBase={...inklingData.base,kind:'upstream' as const};
export const qwen35Bases=qwen35Data.bases.map(base=>({...base,kind:'upstream' as const}));
export const ornithBases=ornithData.bases.map(base=>({...base,kind:'upstream' as const}));
export const deepseekBases=deepseekData.bases.map(base=>({...base,kind:'upstream' as const}));
export const gptossBases=gptossData.bases.map(base=>({...base,kind:'upstream' as const}));
export const miniBases=miniData.bases.map(base=>({...base,kind:'upstream' as const}));
export const gemma4Bases=gemma4Data.bases.map(base=>({...base,kind:'upstream' as const}));
const q4Groups = new Map([
 ['Phi-3.5-Mini-Instruct-Q4_K_M', {label:'Phi 3.5 Mini',vendor:'Microsoft',query:'Phi-3.5-Mini-Instruct',license:'MIT'}],
 ['Llama-3.2-1B-Instruct-Q4_K_M', {label:'Llama 3.2 1B',vendor:'Meta',query:'Llama-3.2-1B-Instruct',license:'Llama 3.2 Community License'}],
 ['SmolLM3-3B-Q4_K_M', {label:'SmolLM3 3B',vendor:'Hugging Face',query:'SmolLM3-3B',license:'Apache-2.0'}],
 ['Granite-3.3-2B-Instruct-Q4_K_M', {label:'Granite 3.3 2B',vendor:'IBM',query:'Granite-3.3-2B-Instruct',license:'Apache-2.0'}],
]);
export const communityBases=communityData.bases.map(base=>({...base,kind:'upstream' as const}));
const communityRefs=new Map(communityBases.map(b=>[b.target,b]));
const communityVariants=new Map(Object.entries(communityData.variants));
export const communityQ4=(r:Edition)=>communityRefs.has(r.kind==='upstream'?r.target:r.base);
export function q4Group(r:Edition){
 const base=communityRefs.get(r.kind==='upstream'?r.target:r.base);
 return base?q4Groups.get(base.family):undefined;
}
export const q4Collection=(r:Edition)=>'/models?q='+q4Group(r)!.query+'&edition=capsules#catalog-results';
export const singleFileBases=[mistralBase,...doryBases,inklingBase,...qwen35Bases,...gemma4Bases,...miniBases,...ornithBases,...gptossBases,...deepseekBases,...communityBases];
export const external=[upstream,...singleFileBases];
export type Edition=Package|typeof external[number];
export const editions:Edition[]=[...rows,...external];
export const mistral=(r:Edition)=>r.id.startsWith('Mistral-7B-Instruct-v0.3-');
export const qwen=(r:Edition)=>r.id.startsWith('Qwen4-35B-A3B-');
export const dory=(r:Edition)=>r.id.startsWith('Dory2.0-4B-');
export const ornith=(r:Edition)=>r.id.startsWith('Ornith-1.5-9B-');
export const ornithCollection='/models?q=Ornith-1.5-9B&edition=capsules#catalog-results';
export const deepseek=(r:Edition)=>r.id.startsWith('DeepSeek-VL2-Tiny-');
export const deepseekCollection='/models?q=DeepSeek+VL2+Tiny&edition=capsules#catalog-results';
export const gptoss=(r:Edition)=>r.id.startsWith('GPT-OSS-20B-');
export const gptossCollection='/models?q=GPT-OSS+20B&edition=capsules#catalog-results';
export const minicpm=(r:Edition)=>r.id.startsWith('MiniCPM5-2B-');
export const miniCollection='/models?q=MiniCPM5-2B&edition=capsules#catalog-results';
export const gemma4=(r:Edition)=>r.id.startsWith('Gemma-4-E4B-');
export const gemma4Collection='/models?q=Gemma+4+E4B&edition=capsules#catalog-results';
export const qwen35=(r:Edition)=>r.id.startsWith('Qwen3.5-4B-');
export const qwen35Collection='/models?q=Qwen3.5+4B&edition=capsules#catalog-results';
const deepseekDetails=new Map(Object.entries(deepseekData.variants));
const ornithDetails=new Map(Object.entries(ornithData.variants));
const variants=new Map(Object.entries({...qwen35Data.variants,...gemma4Data.variants,...miniData.variants,...gptossData.variants,...ornithData.variants,...deepseekData.variants,...communityData.variants}));
export const communityDetails=(r:Edition)=>variants.get(r.id);
export const communityGroup=(r:Edition)=>{
 const digest=r.kind==='upstream'?r.target:r.base;
 const source=(communityQ4(r)?communityBases:deepseek(r)?deepseekBases:gptoss(r)?gptossBases:ornith(r)?ornithBases:minicpm(r)?miniBases:gemma4(r)?gemma4Bases:qwen35Bases).find(ref=>ref.target===digest);
 if(!source)throw Error('Unknown community reference');
 return '/capsules/'+source.family;
};
export const inkling=(r:Edition)=>r.id.startsWith('Inkling-2-Mini-');
export const inklingCollection='/models?q=Inkling+2+Mini&edition=capsules#catalog-results';
export const doryPrecision=(r:Edition)=>r.id.endsWith('-Q8_0')?'Q8_0':'Q4_K_M';
export const doryGroup=(r:Edition)=>'/capsules/Dory2.0-4B-'+doryPrecision(r);
export const doryCollection='/models?q=Dory2.0&edition=capsules#catalog-results';
export const licenseOf=(r:Edition)=>communityQ4(r)
 ?{href:communityGroup(r)+'/LICENSE.txt',name:r.kind==='upstream'?q4Group(r)!.license:communityVariants.get(r.id)!.license}
 :deepseek(r)
 ?{href:communityGroup(r)+'/LICENSE.txt',name:r.kind==='upstream'?'DeepSeek Model License':deepseekDetails.get(r.id)!.license}
 :ornith(r)
 ?{href:communityGroup(r)+'/LICENSE.txt',name:r.kind==='upstream'?'MIT':ornithDetails.get(r.id)!.license}
 :gptoss(r)||minicpm(r)||gemma4(r)||qwen35(r)
 ?{href:communityGroup(r)+'/LICENSE.txt',name:'Apache-2.0'}
 :inkling(r)
 ?{href:'/capsules/Inkling-2-Mini/LICENSE.txt',name:'Apache-2.0'}
 :dory(r)
 ?{href:doryGroup(r)+'/LICENSE.txt',name:'OpenMDW-1.1'}
 :mistral(r)
 ?{href:'/capsules/Mistral-7B-Instruct-v0.3/LICENSE.txt',name:r.id===finetune.id?'By permission':'Apache-2.0'}
 :qwen(r)
 ?{href:'/capsules/Qwen4-35B-A3B/LICENSE.txt',name:'Apache-2.0'}
 :{href:'/capsules/LFM3-1.7B/LICENSE.txt',name:'LFM Open License v1.0'};
export const hostedClient=(path:string)=>[client,previousClient,legacyClient].some(c=>'/'+c.r2_key===path);
export type Package=typeof rows[number];
export const baseOf=(item:Edition)=>!('base' in item)?undefined:
 external.find(r=>r.target===item.base)??rows.find(r=>r.kind==='siis' && r.target===item.base);
export const firstBytes=(item:Edition)=>item.size+(baseOf(item)?.size??0);
// Only the two LiquidAI originals have pinned GGUF mirrors. The Turkish source is BF16.
export const originalFirstBytes=(item:Package)=>{
 const base=baseOf(item);
 return base&&'original' in base&&base.repo==='LiquidAI/LFM3-1.7B-GGUF'?item.size+base.original:undefined;
};
export const mb=(bytes:number)=>bytes>=1e9?(bytes/1e9).toFixed(2)+' GB':bytes>=1e6?(bytes/1e6).toFixed(2)+' MB':(bytes/1e3).toFixed(2)+' KB';
// Keep large relative transfer ratios inside the narrow Torrent column.
export const transferRatio=(r:Package)=>r.original/r.size>=1e4?Math.round(r.original/r.size).toString():(r.original/r.size).toFixed(2);
export const savingsPercent=(r:Package)=>((1-r.size/r.original)*100).toFixed(r.size/r.original<0.00005?5:2);
export const variant=(r:Edition)=>deepseek(r)?'MLX 4-bit':gptoss(r)?'MXFP4':communityQ4(r)||ornith(r)||minicpm(r)||gemma4(r)||qwen35(r)?'Q4_K_M':inkling(r)?'Q8_0':dory(r)?doryPrecision(r):mistral(r)?'Q4_K_M':qwen(r)?'UD-Q4_K_M':r.kind==='siis'?r.output.replace('LFM3-1.7B-','').replace('Turkish-','').replace('.gguf',''):
  r.output.endsWith('.safetensors')?'MLX 4-bit':r.title.split('(').pop()!.replace(')','');
export const shaHex=(bytes:Uint8Array)=>Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('');
export const files = new Map<string,{bytes:number;hash:string}>();
for(const item of rows){
  files.set('/'+item.key,{bytes:item.size,hash:item.sha});
  files.set('/'+item.proofKey,{bytes:item.proofSize,hash:item.proofSha});
}
for(const c of [client,previousClient,legacyClient])files.set('/'+c.r2_key,{bytes:c.size_bytes,hash:c.sha256});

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
   else {
     const owner=rows.find(row=>row.key===key||row.proofKey===key);
     if(owner)headers.set('link','<https://superii.site'+licenseOf(owner).href+'>; rel="license"');
   }
   if(range)headers.set('content-range','bytes '+range.offset+'-'+(range.offset+range.length-1)+'/'+file.bytes);
   if(request.method==='GET'&&!('body' in obj))return unavailable();
   return new Response('body' in obj?(obj as R2ObjectBody).body:null,{status:range?206:200,headers});
 }catch{return unavailable()}
}
