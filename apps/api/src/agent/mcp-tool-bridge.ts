import type { FunctionDeclaration } from '@google/genai';
import type { DiscoveredMcpTool } from '../mcp/client/manager.js';

/**
 * Customer-facing Mithu agent must NOT invoke privileged owner/staff-only mutation tools.
 */
const CUSTOMER_AGENT_EXCLUDED_TOOLS = new Set([
  'adjust_inventory',
  'void_bill',
  'mark_reorder_sent',
]);

const SERVER_INJECTED_FIELDS = new Set(['storeId', 'conversationId', 'actorId', 'actorRole']);

function sanitizeJsonSchemaForGemini(schema: unknown): Record<string, unknown> {
  if (!schema || typeof schema !== 'object') {
    return { type: 'object', properties: {} };
  }

  const raw = schema as Record<string, unknown>;
  const cleaned: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(raw)) {
    if (key === '$schema' || key === 'additionalProperties') continue;

    if (key === 'properties' && value && typeof value === 'object') {
      const props: Record<string, unknown> = {};
      for (const [propName, propSchema] of Object.entries(value as Record<string, unknown>)) {
        if (SERVER_INJECTED_FIELDS.has(propName)) continue;
        props[propName] = sanitizeJsonSchemaForGemini(propSchema);
      }
      cleaned.properties = props;
    } else if (key === 'required' && Array.isArray(value)) {
      const filtered = value.filter((req) => typeof req === 'string' && !SERVER_INJECTED_FIELDS.has(req));
      if (filtered.length > 0) {
        cleaned.required = filtered;
      }
    } else if (key === 'items' && value && typeof value === 'object') {
      cleaned.items = sanitizeJsonSchemaForGemini(value);
    } else {
      cleaned[key] = value;
    }
  }

  return cleaned;
}

export function convertMcpToolsToGeminiDeclarations(
  discoveredTools: DiscoveredMcpTool[],
): FunctionDeclaration[] {
  return discoveredTools
    .filter((entry) => !CUSTOMER_AGENT_EXCLUDED_TOOLS.has(entry.tool.name))
    .map((entry) => ({
      name: entry.tool.name,
      description: entry.tool.description ?? `${entry.server} MCP tool: ${entry.tool.name}`,
      parametersJsonSchema: sanitizeJsonSchemaForGemini(entry.tool.inputSchema),
    }));
}

export function injectServerToolContext(
  toolName: string,
  rawArgs: Record<string, unknown> | undefined,
  context: { storeId: string; conversationId: string },
): Record<string, unknown> {
  if (CUSTOMER_AGENT_EXCLUDED_TOOLS.has(toolName)) {
    throw new Error(`Tool "${toolName}" is restricted from customer agent execution`);
  }

  return {
    ...(rawArgs ?? {}),
    storeId: context.storeId,
    conversationId: context.conversationId,
  };
}
