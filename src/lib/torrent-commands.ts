import type {Package} from './sii-torrent';
// Filenames here come exclusively from the signed release allowlist.
export const unfoldCommand=(item:Package)=>'cd "$HOME/Downloads" && "$HOME/.local/bin/sii-unfold" "'+item.file+'"';
export function formattedDuration(bytes:number,mbps:number){
 const seconds=bytes*8/1e6/mbps;
 if(seconds>=60)return Math.floor(seconds/60)+'m '+Math.floor(seconds%60)+'s';
 return (seconds<10?seconds.toFixed(2):seconds.toFixed(1))+'s';
}
