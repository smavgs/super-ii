import metadata from '../data/sii-torrent/metainfo.json';
import type {Package} from './sii-torrent';

// Only the web seed (outside the info dictionary) changes. All clients join the same swarm.
export function memberMetainfo(row:Package,grant:string){
 const source='https://superii.site/'+row.key;
 const data=atob(metadata[row.file as keyof typeof metadata]);
 const tail='8:url-list'+source.length+':'+source+'e';
 if(!data.endsWith(tail)||!/^[a-f0-9]{64}$/.test(grant))throw Error('Invalid release metadata');
 const url=source+'?grant='+grant;
 return Uint8Array.from(data.slice(0,-tail.length)+'8:url-list'+url.length+':'+url+'e',x=>x.charCodeAt(0));
}
export function memberMagnet(row:Package,grant:string){
 const link=new URL(row.magnet);
 for(const k of ['xs','ws']){
  const url=new URL(link.searchParams.get(k)!);
  url.searchParams.set('grant',grant);
  link.searchParams.set(k,url.href);
 }
 // Preserve the conventional magnet:?xt=urn:btih: spelling.
 return link.href.replace('urn%3Abtih%3A','urn:btih:');
}
