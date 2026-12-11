import { toolsList } from '../lib/server.ts';
import { writeFileSync } from 'node:fs';
writeFileSync(new URL('../lib/mcp-tools.json',import.meta.url),JSON.stringify(toolsList,null,2)+'\n');
