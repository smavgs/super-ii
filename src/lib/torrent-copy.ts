export const torrentFlag='🏴‍☠️';
export const torrentLabel=`${torrentFlag} Sii Torrent`;

export const torrentCopy=(locale:string|undefined)=>(en:string,ru:string,zh:string)=>
  locale==='ru'?ru:locale==='zh-CN'?zh:en;

export const transferLabel=(locale:string|undefined,kind:'siic'|'siis'|'upstream')=>{
  const t=torrentCopy(locale);
  return kind==='siic'?t('Download','Скачать','下载'):t('Get base','К базе','获取底模');
};
