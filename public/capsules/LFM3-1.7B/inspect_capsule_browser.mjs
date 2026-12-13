// Fast local identification only. A prefix match never authorizes an action.
export async function inspectCapsuleFile(file) {
  const prefix = await file.slice(0,4096).arrayBuffer();
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256',prefix));
  return {
    verified:false, size:file.size,
    prefixSha256:Array.from(hash,n=>n.toString(16).padStart(2,'0')).join('')
  };
}
