import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { McpInspectorPanel } from '@/components/assistant/McpInspectorPanel';

describe('McpInspectorPanel', () => {
  it('shows waiting empty state when no tool calls exist', () => {
    render(<McpInspectorPanel liveTools={[]} agentStatus="idle" />);
    expect(screen.getByTestId('mcp-activity-inspector')).toBeInTheDocument();
    expect(screen.getByText(/Waiting for Mithu tool calls/i)).toBeInTheDocument();
  });

  it('renders live tool calls with expandable input/output and failure states', () => {
    render(
      <McpInspectorPanel
        agentStatus="calling_tools"
        liveTools={[
          {
            callId: 'c1',
            server: 'inventory',
            tool: 'search_products',
            reason: 'Searching store catalog & Hinglish aliases',
            status: 'completed',
            durationMs: 24,
            timestamp: '2026-12-10T08:00:00.000Z',
            inputSummary: { query: 'maggi' },
            outputSummary: { count: 2 },
          },
          {
            callId: 'c2',
            server: 'billing',
            tool: 'finalize_checkout',
            reason: 'Confirming order, locking stock & generating bill',
            status: 'failed',
            durationMs: 12,
            errorMessage: 'Insufficient stock',
          },
        ]}
      />,
    );

    expect(screen.getByText('Executing')).toBeInTheDocument();
    expect(screen.getByText('Inventory MCP')).toBeInTheDocument();
    expect(screen.getByText('search_products')).toBeInTheDocument();
    expect(screen.getByText('24ms')).toBeInTheDocument();
    expect(screen.getByText('Billing MCP')).toBeInTheDocument();
    expect(screen.getByText('Insufficient stock')).toBeInTheDocument();

    const inspectBtns = screen.getAllByRole('button', { name: /Inspect I\/O/i });
    fireEvent.click(inspectBtns[0]!);
    expect(screen.getByText(/Input Arguments/i)).toBeInTheDocument();
    expect(screen.getByText(/"query": "maggi"/)).toBeInTheDocument();
    expect(screen.getByText(/Tool Output/i)).toBeInTheDocument();
  });
});
