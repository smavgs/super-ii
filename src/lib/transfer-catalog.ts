import sourceResults from '../data/sii-torrent/deepseek-sources.json';
import type {CatalogFilters} from './catalog';
import {editions,variant,licenseOf,deepseek,qwen,qwen35,gemma4,ornith,gptoss,minicpm,communityDetails,q4Group,mistral,inkling,dory,finetune} from './sii-torrent';

// Distribution formats are editions of existing models and have no repository metrics.
export function matchedReleases(filters:CatalogFilters,edition:string,origin:string) {
 const f=filters;
 if(origin==='external'||f.cardDetails==='incomplete')return [];
 if(f.operatingSystem&&f.operatingSystem!=='macos')return [];
 if(f.hardware&&f.hardware!=='apple-silicon')return [];
 if(!f.includeUnknown&&(f.maxRamBytes!=null||f.maxVramBytes!=null))return [];
 const terms=(f.query??'').trim().toLowerCase().slice(0,300).split(/\s+/);
 const match=(value:string,pattern?:string)=>!pattern||value.toLowerCase().includes(pattern.trim().toLowerCase());
 const date=(id:string)=>/^(?:Phi-3\.5-Mini-Instruct|Llama-3\.2-1B-Instruct|SmolLM3-3B|Granite-3\.3-2B-Instruct)-/.test(id)?'2027-01-01':id.startsWith('DeepSeek-VL2-Tiny-')||id.startsWith('GPT-OSS-20B-')?'2026-12-31':id.startsWith('Ornith-1.5-9B-')?'2026-12-31':/^(?:MiniCPM5-2B|Gemma-4-E4B|Qwen3\.5-4B)-/.test(id)?'2026-12-30':id.startsWith('Inkling-2-Mini-')?'2026-12-29':id.startsWith('Dory2.0-')?'2026-12-28':id.startsWith('Mistral-')?'2026-12-27':id.startsWith('Qwen4-')?'2026-12-15':id.includes('Turkish-')?'2026-12-14':'2026-12-13';
 const items=editions.filter(r=>{
  const capsule=r.kind==='siic', format=r.output.endsWith('.gguf')?'GGUF':'MLX safetensors';
  const authors=[r.repo.split('/')[0]];
  const info=communityDetails(r);
  const group=q4Group(r);
  if(group)authors.push(group.vendor);
  if(info)authors.push(info.publisher);
  if(r.id===finetune.id)authors.push('Norah2030');
  if(edition&&edition!==(capsule?'capsules':'sponges'))return false;
  if(f.maxSizeBytes!=null&&r.size>f.maxSizeBytes)return false;
  if((f.createdAfter&&date(r.id)<f.createdAfter)||(f.updatedAfter&&date(r.id)<f.updatedAfter))return false;
  const text=[r.repo,r.title,r.file,variant(r),format,group?['Sii Torrent 4bit 4-bit',group.vendor,group.query,group.label,info?.task].join(' '):deepseek(r)?'Sii Torrent DeepSeek VL2 Tiny DeepSeek-VL2-Tiny DeepSeekVL2 vision image text multimodal 4bit '+(info?.task??''):gptoss(r)?'Sii Torrent OpenAI GPT OSS GPT-OSS-20B GPT-OSS 20B '+(info?.task??''):ornith(r)?'Sii Torrent Ornith-1.5-9B Ornith 1.5 9B Ornith Team '+(info?.task??''):minicpm(r)?'Sii Torrent MiniCPM5-2B MiniCPM5 2B Mini CPM 5 OpenBMB '+(info?.task??''):gemma4(r)?'Sii Torrent Google DeepMind Gemma4 Gemma 4 E4B '+(info?.task??''):qwen35(r)?'Sii Torrent Qwen3.5-4B Qwen 3.5 Alibaba '+(info?.task??''):inkling(r)?'Sii Torrent Thinking Machines Lab Inkling 2 Mini 26.4B':dory(r)?'Sii Torrent NVIDIA Nemotron Labs Dory2.0 Dory 2.0 4B':mistral(r)?'Mistral AI 7B Instruct v0.3':qwen(r)?'Sii Torrent Qwen4 Unsloth':'Sii Torrent LFM3 LiquidAI',...authors,capsule?'Capsules':'Sponges'].join(' ').toLowerCase();
  return terms.every(term=>text.includes(term))&&authors.some(author=>match(author,f.author))&&match(format+' '+r.kind,f.format)
   &&match(deepseek(r)?'image-text-to-text':'text-generation',f.task)&&match(deepseek(r)?'image text':'text',f.modality)&&match(licenseOf(r).name,f.license)
   &&match(format==='GGUF'?'llama.cpp':'MLX',f.library);
 });
 if(f.sort==='size-asc'||f.sort==='size-desc')items.sort((a,b)=>(a.size-b.size)*(f.sort==='size-desc'?-1:1));
 if(f.sort==='updated'||f.sort==='created')items.sort((a,b)=>date(b.id).localeCompare(date(a.id)));
 if(!f.sort||f.sort==='trending')items.sort((a,b)=>Number(qwen(b))-Number(qwen(a)));
 return items;
}

// Lab results link to their publishers and must never enter the file or transfer registries.
export function matchedDeepSeekSources(f:CatalogFilters,edition:string,origin:string){
 if(edition==='sponges'||origin==='external'||(!edition&&!f.query&&!f.author))return [];
 const match=(value:string,pattern?:string)=>!pattern||value.toLowerCase().includes(pattern.trim().toLowerCase());
 if(f.cardDetails==='incomplete'||(f.operatingSystem&&f.operatingSystem!=='macos')||(f.hardware&&f.hardware!=='apple-silicon'))return [];
 if(!f.includeUnknown&&(f.maxRamBytes!=null||f.maxVramBytes!=null))return [];
 if((f.createdAfter&&f.createdAfter>'2026-12-31')||(f.updatedAfter&&f.updatedAfter>'2026-12-31'))return [];
 if(f.license||!match('MLX safetensors',f.format)||!match('image-text-to-text',f.task)||!match('image text',f.modality)||!match('MLX',f.library))return [];
 const terms=(f.query??'').slice(0,300).trim().toLowerCase().split(/\s+/);
 return sourceResults.filter(r=>{
  const text=[r.id,r.title,r.repo,'DeepSeekVL2 image vision text 4bit MLX safetensors'].join(' ').toLowerCase();
  return terms.every(term=>text.includes(term))&&match(r.publisher,f.author)&&(f.maxSizeBytes==null||r.size<=f.maxSizeBytes);
 });
}
