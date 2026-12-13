import type { APIRoute } from 'astro';
import installer from '@/data/sii-motor/install.sh?raw';
export const GET: APIRoute = () => new Response(installer,{headers:{'content-type':'text/plain; charset=utf-8','cache-control':'public, max-age=60','x-content-type-options':'nosniff'}});
