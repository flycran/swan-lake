#!/usr/bin/env node
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createServer } from './server';

void serveStdio(createServer);
console.error('swan-lake MCP server running on stdio');
