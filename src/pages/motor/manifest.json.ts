import type { APIRoute } from 'astro';
import { motorManifestResponse } from '@/lib/sii-motor';
export const GET: APIRoute = ({locals}) => motorManifestResponse(locals);
