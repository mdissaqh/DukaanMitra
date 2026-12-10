import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AssistantPage } from '@/pages/AssistantPage';
import { useChatStore } from '@/stores/chatStore';
import { useAppStore } from '@/stores/appStore';

const apiFetchMock = vi.fn();

vi.mock('@/lib/api', () => ({
  apiFetch: (...args: unknown[]) => apiFetchMock(...args),
}));

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

describe('AssistantPage Mithu promotional pop-up integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Element.prototype.scrollIntoView = vi.fn();
    useChatStore.getState().setActiveConversationId(null);
    useChatStore.getState().resetLiveState();
    useAppStore.setState({ user: { id: 'u1', email: 'owner@test.com', name: 'Owner', role: 'owner', storeId: 's1' } } as never);

    apiFetchMock.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === '/customers/c1') {
        return {
          customer: {
            id: 'c1',
            name: 'Aarav Mehta',
            phone: '+919899001122',
            nickname: null,
            preferredLanguage: 'en',
            totalOrders: 2,
            totalSpentPaise: 6840,
          },
          history: [],
          preferences: [],
        };
      }
      if (path.startsWith('/customers')) {
        return {
          customers: [
            {
              id: 'c1',
              name: 'Aarav Mehta',
              phone: '+919899001122',
              nickname: null,
              preferredLanguage: 'en',
              totalOrders: 2,
              totalSpentPaise: 6840,
            },
          ],
        };
      }
      if (path === '/inventory') {
        return {
          items: [
            {
              productId: 'p1',
              name: 'Britannia Good Day Cashew',
              sku: 'BIS-GD-100',
              brand: 'Britannia',
              categoryName: 'Biscuits',
              packSize: '100g',
              unit: 'packet',
              pricePaise: 2000,
              quantityOnHand: 20,
              imageUrl: null,
            },
            {
              productId: 'p2',
              name: 'Lays Classic Salted',
              sku: 'SNK-LAY-50',
              brand: 'Lays',
              categoryName: 'Snacks',
              packSize: '50g',
              unit: 'packet',
              pricePaise: 2000,
              quantityOnHand: 15,
              imageUrl: null,
            },
          ],
          summary: {},
        };
      }
      if (path.startsWith('/chat/conversations')) {
        return { conversations: [] };
      }
      if (path === '/chat/promo-suggestion' && init?.method === 'POST') {
        return {
          product: {
            id: 'p2',
            name: 'Lays Classic Salted',
            brand: 'Lays',
            categoryName: 'Snacks',
            packSize: '50g',
            unit: 'packet',
            pricePaise: 2000,
            quantityOnHand: 15,
            imageUrl: null,
            imageUrls: null,
          },
          title: "Mithu's little pick 😉",
          message: "One crunchy treat won't hurt, right? 😉",
          usedFallback: false,
          rateLimited: false,
        };
      }
      return {};
    });
  });

  function renderPage() {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    return render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/assistant']}>
          <AssistantPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  it('renders initial promo popup immediately above composer, updates via Change Suggestion, and dismisses', async () => {
    renderPage();

    const popup = await screen.findByTestId('mithu-promo-popup');
    expect(popup).toBeInTheDocument();
    expect(popup).toHaveTextContent('Britannia Good Day Cashew');
    expect(popup).toHaveTextContent('₹20');

    // Verify DOM placement: promo popup precedes the message composer input
    const composerInput = screen.getByPlaceholderText(/Type in English, Hinglish, Hindi, or Kannada/i);
    const position = popup.compareDocumentPosition(composerInput);
    expect(position & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // Click Change Suggestion -> triggers one POST /chat/promo-suggestion call
    fireEvent.click(screen.getByRole('button', { name: /Change Suggestion/i }));

    await waitFor(() => {
      expect(screen.getByTestId('mithu-promo-popup')).toHaveTextContent('Lays Classic Salted');
    });

    const promoCalls = apiFetchMock.mock.calls.filter(([p]) => p === '/chat/promo-suggestion');
    expect(promoCalls).toHaveLength(1);

    // Dismiss hides the popup
    fireEvent.click(screen.getByRole('button', { name: /Dismiss Mithu recommendation/i }));
    await waitFor(() => {
      expect(screen.queryByTestId('mithu-promo-popup')).not.toBeInTheDocument();
    });
  });
});
