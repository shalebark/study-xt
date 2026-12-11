import { env } from 'cloudflare:workers';
import { handleApi } from '../../../lib/server';
export const dynamic = 'force-dynamic';
export const GET = (request: Request) => handleApi(request, env as never);
export const POST = GET;
export const PUT = GET;
export const DELETE = GET;
