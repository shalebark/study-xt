import { env } from 'cloudflare:workers';
import { handleMcp } from '../../lib/server';
export const dynamic = 'force-dynamic';
export const POST = (request: Request) => handleMcp(request, env as never);
export const GET = () => new Response('Use MCP POST requests.', { status: 405, headers: { Allow: 'POST' } });
