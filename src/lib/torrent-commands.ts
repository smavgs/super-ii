import type {Package} from './sii-torrent';
// Filenames here come exclusively from the signed release allowlist.
export const unfoldCommand=(item:Package)=>'cd "$HOME/Downloads" && "$HOME/.local/bin/sii-open" "'+item.file+'"';
export function formattedDuration(bytes:number,mbps:number){
 const seconds=bytes*8/1e6/mbps;
 if(seconds>0&&seconds<0.01)return '<0.01s';
 if(seconds>=60)return Math.floor(seconds/60)+'m '+Math.floor(seconds%60)+'s';
 return (seconds<10?seconds.toFixed(2):seconds.toFixed(1))+'s';
}

// Never interpolate a visitor's filename or URL into the Terminal instructions.
export function localChatCommand(output:string,sha256:string,family:'communityq4'|'deepseek'|'mistral'|'dory'|'inkling'|'qwen35'|'gemma4'|'minicpm5'|'ornith'|'gptoss'='mistral'){
 const mlx=family==='deepseek';
 const helper=family==='communityq4'?'communityq4-chat.py':mlx?'deepseek-chat.py':family==='gptoss'?'gptoss-chat.py':family==='ornith'?'ornith-chat.py':family==='minicpm5'?'minicpm5-chat.py':family==='gemma4'?'gemma4-chat.py':family==='qwen35'?'qwen35-chat.py':family==='inkling'?'inkling-chat.py':family==='dory'?'dory-chat.py':'mistral-chat.py';
 const validName=mlx?/^DeepSeek-VL2-Tiny-[A-Za-z0-9-]+-MLX-4bit\.safetensors$/:/^[A-Za-z0-9][A-Za-z0-9._-]*\.gguf$/;
 if(!validName.test(output)||!/^[a-f0-9]{64}$/.test(sha256))throw Error('Invalid release metadata');
 return [
  'cd "$HOME/Downloads" && (set -e',
  'helper=$(mktemp)',
  'trap \'rm -f "$helper"\' EXIT',
  'curl -fsSL --proto "=https" --proto-redir "=https" https://superii.site/clients/'+helper+' -o "$helper"',
  'echo "'+sha256+'  $helper" | shasum -a 256 -c -',
  (mlx?'uv run --no-config --no-project --isolated --python 3.12 --with mlx-vlm==0.8.6 --with mlx==0.33.0 --with transformers==5.27.1 python':'python3')+' -I "$helper" "./'+output+'"'+(family==='dory'?' --loops 2':'')+')',
 ].join('; ');
}
