import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

export function mcpJsonResult<T extends Record<string, unknown>>(data: T): CallToolResult {
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify(data),
      },
    ],
    structuredContent: data,
  };
}

export function mcpErrorResult(err: unknown): CallToolResult {
  const message = err instanceof Error ? err.message : 'Unexpected MCP tool error';
  return {
    isError: true,
    content: [
      {
        type: 'text',
        text: JSON.stringify({ error: message }),
      },
    ],
  };
}
