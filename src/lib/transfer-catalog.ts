import type {CatalogFilters} from './catalog';
import {rows,variant} from './sii-torrent';

// Distribution formats are editions of existing models and have no repository metrics.
export function matchedReleases(filters:CatalogFilters,edition:string,origin:string) {
 const f=filters;
 if(origin==='external'||f.cardDetails==='incomplete')return [];
 if(f.operatingSystem&&f.operatingSystem!=='macos')return [];
 if(f.hardware&&f.hardware!=='apple-silicon')return [];
 if(!f.includeUnknown&&(f.maxRamBytes!=null||f.maxVramBytes!=null))return [];
 const terms=(f.query??'').trim().toLowerCase().slice(0,300).split(/\s+/);
 const match=(value:string,pattern?:string)=>!pattern||value.toLowerCase().includes(pattern.trim().toLowerCase());
 const date=(id:string)=>id.includes('Turkish-')?'2026-12-14':'2026-12-13';
 const items=rows.filter(r=>{
  const capsule=r.kind==='siic', format=r.output.endsWith('.gguf')?'GGUF':'MLX safetensors';
  if(edition&&edition!==(capsule?'capsules':'sponges'))return false;
  if(f.maxSizeBytes!=null&&r.size>f.maxSizeBytes)return false;
  if((f.createdAfter&&date(r.id)<f.createdAfter)||(f.updatedAfter&&date(r.id)<f.updatedAfter))return false;
  const text=[r.repo,r.title,r.file,variant(r),format,'Sii Torrent LFM3 LiquidAI',capsule?'Capsules':'Sponges'].join(' ').toLowerCase();
  return terms.every(term=>text.includes(term))&&match(r.repo.split('/')[0],f.author)&&match(format+' '+r.kind,f.format)
   &&match('text-generation',f.task)&&match('text',f.modality)&&match('LFM Open License v1.0',f.license)
   &&match(format==='GGUF'?'llama.cpp':'MLX',f.library);
 });
 if(f.sort==='size-asc'||f.sort==='size-desc')items.sort((a,b)=>(a.size-b.size)*(f.sort==='size-desc'?-1:1));
 if(f.sort==='updated'||f.sort==='created')items.sort((a,b)=>date(b.id).localeCompare(date(a.id)));
 return items;
}
