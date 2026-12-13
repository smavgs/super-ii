import type { APIRoute } from 'astro';
import { publicMotorBenchmarks } from '@/lib/sii-motor-contract';
export const GET:APIRoute=({url})=>{
 const data=publicMotorBenchmarks(url.searchParams.get('model_id'),url.searchParams.get('hardware_id'));
 return Response.json(data??{error:'No measured benchmark matches these filters.'},{status:data?200:404,headers:{'cache-control':'public, max-age=300','x-content-type-options':'nosniff'}});
};
