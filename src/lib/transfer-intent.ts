import {client,rows,external,finetune} from './sii-torrent';
import {torrentCopy,torrentFlag} from './torrent-copy';
export type Kind='model'|'sponge'|'motor'|'unfold'|'torrent'|'device';
export type Intent={kind:Kind;name:string;url:string;mode:string;id:string};
export const receive=(id:string,mode='file')=>'/receive?item='+id+(mode==='file'?'':'&mode='+mode);
export const motorFile=/^\d{1,4}\.\d{1,4}\.\d{1,4}\/[a-z0-9][a-z0-9._-]{0,150}\.tar\.gz$/;
export const deviceCode=/^(M|U)-[A-F0-9]{10}$/;
export function transferIntent(path:string):Intent|null{
 if(!path.startsWith('/receive?')||path.length>230)return null;
 const query=new URLSearchParams(path.slice(9));
 const id=query.get('item')||'';
 const mode=query.get('mode')||'file';
 if(path!==receive(id,mode))return null;
 if(mode==='device'&&deviceCode.test(id))return {kind:'device',id,name:id.startsWith('M-')?'Sii Motor':'Sii Unfold',mode,url:''};
 if(mode==='file'&&motorFile.test(id))return {kind:'motor',name:id.split('/')[1],id,url:'/motor/download/'+id,mode};
 if(mode==='file'&&id==='unfold')return {kind:'unfold',name:client.filename,id,url:'/'+client.r2_key,mode};
 const source=external.find(r=>r.id===id);
 if(source&&mode==='save')return {kind:id===finetune.id?'model':'sponge',id,mode,name:source.title,url:''};
 const row=rows.find(r=>r.id===id);
 if(!row||!['file','share','magnet','copy','torrent','save'].includes(mode))return null;
 const torrent=['magnet','copy','torrent'].includes(mode);
 return {kind:torrent?'torrent':row.kind==='siis'?'sponge':'model',id,mode,name:row.file,url:torrent?row.torrent:'/'+row.key};
}
export function welcome(intent:Intent,locale?:string){
 const t=torrentCopy(locale);
 if(intent.mode==='save')return t('👾 Save to Sii Shelf','👾 Сохранить на Sii Shelf','👾 保存到 Sii Shelf');
 switch(intent.kind){
  case 'motor':return t('⚙️ Your Sii Motor is ready.','⚙️ Sii Motor готов.','⚙️ Sii Motor 已就绪。');
  case 'unfold':return t('💊 Sii Unfold is ready.','💊 Sii Unfold готов.','💊 Sii Unfold 已就绪。');
  case 'sponge':return t('🍰 Your Sii Sponge is ready.','🍰 Sii Sponge готов.','🍰 Sii Sponge 已就绪。');
  case 'torrent':return torrentFlag+' '+t('Your download is ready.','Файл готов к загрузке.','下载已就绪。');
  case 'device':return t('👾 Connect this device','👾 Подключить устройство','👾 连接此设备');
  default:return t('👾 Your AI model is ready.','👾 Ваша модель ИИ готова.','👾 你的 AI 模型已就绪。');
 }
}
