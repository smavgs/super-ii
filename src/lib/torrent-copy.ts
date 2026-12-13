export const torrentCopy=(locale:string|undefined)=>(en:string,ru:string,zh:string)=>
  locale==='ru'?ru:locale==='zh-CN'?zh:en;
