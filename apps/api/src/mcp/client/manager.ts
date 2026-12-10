import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import type { McpServerDomain } from '@dukaanmitra/shared';

export interface DiscoveredMcpTool {
  server: McpServerDomain;
  tool: Tool;
}

interface ServerConnection {
  domain: McpServerDomain;
  endpointPath: string;
  client: Client;
  transport: StreamableHTTPClientTransport;
}

const SERVER_ENDPOINTS: Array<{ domain: McpServerDomain; path: string }> = [
  { domain: 'inventory', path: '/mcp/inventory' },
  { domain: 'billing', path: '/mcp/billing' },
  { domain: 'memory', path: '/mcp/customers' },
  { domain: 'supplier', path: '/mcp/suppliers' },
];

export class McpClientManager {
  private readonly connections = new Map<McpServerDomain, ServerConnection>();
  private readonly toolToServer = new Map<string, McpServerDomain>();
  private discoveredTools: DiscoveredMcpTool[] = [];

  constructor(
    private readonly baseOrigin: string,
    private readonly internalSecret: string,
  ) {}

  async connectAll(): Promise<void> {
    this.toolToServer.clear();
    this.discoveredTools = [];

    for (const spec of SERVER_ENDPOINTS) {
      const url = new URL(spec.path, this.baseOrigin);
      const transport = new StreamableHTTPClientTransport(url, {
        requestInit: {
          headers: {
            'x-mcp-internal-secret': this.internalSecret,
          },
        },
      });

      const client = new Client(
        { name: 'dukaanmitra-orchestrator-client', version: '1.0.0' },
        { capabilities: {} },
      );

      await client.connect(transport);
      this.connections.set(spec.domain, {
        domain: spec.domain,
        endpointPath: spec.path,
        client,
        transport,
      });

      const listResult = await client.listTools();
      for (const tool of listResult.tools) {
        this.toolToServer.set(tool.name, spec.domain);
        this.discoveredTools.push({ server: spec.domain, tool });
      }
    }
  }

  getDiscoveredTools(): DiscoveredMcpTool[] {
    return this.discoveredTools;
  }

  getToolServer(toolName: string): McpServerDomain | undefined {
    return this.toolToServer.get(toolName);
  }

  async callTool<T = Record<string, unknown>>(
    toolName: string,
    args: Record<string, unknown>,
  ): Promise<T> {
    const domain = this.toolToServer.get(toolName);
    if (!domain) {
      throw new Error(`Unknown MCP tool: ${toolName}`);
    }
    return this.callServerTool<T>(domain, toolName, args);
  }

  async callServerTool<T = Record<string, unknown>>(
    domain: McpServerDomain,
    toolName: string,
    args: Record<string, unknown>,
  ): Promise<T> {
    const conn = this.connections.get(domain);
    if (!conn) {
      throw new Error(`MCP server "${domain}" is not connected`);
    }

    const result = await conn.client.callTool({
      name: toolName,
      arguments: args,
    });

    const contentArr = Array.isArray(result.content) ? result.content : [];
    const textContent = contentArr.find(
      (c): c is { type: 'text'; text: string } => c.type === 'text' && typeof c.text === 'string',
    );

    if (result.isError) {
      let errMsg = `MCP tool ${toolName} returned an error`;
      if (textContent) {
        try {
          const parsed = JSON.parse(textContent.text) as { error?: string };
          if (parsed.error) errMsg = parsed.error;
        } catch {
          errMsg = textContent.text;
        }
      }
      throw new Error(errMsg);
    }

    if (result.structuredContent) {
      return result.structuredContent as T;
    }

    if (textContent) {
      return JSON.parse(textContent.text) as T;
    }

    return {} as T;
  }

  async close(): Promise<void> {
    for (const conn of this.connections.values()) {
      await conn.transport.close();
      await conn.client.close();
    }
    this.connections.clear();
  }
}
