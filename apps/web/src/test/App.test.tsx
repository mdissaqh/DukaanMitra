import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { apiUrl, socketUrl } from '@/config/env';
import { AppShell, NAV_GROUPS, NAV_ITEMS } from '@/components/layout/AppShell';

describe('centralized URL configuration', () => {
  it('derives relative /api/v1 paths when VITE_API_BASE_URL is empty', () => {
    expect(apiUrl('/health')).toBe('/api/v1/health');
    expect(apiUrl('store/overview')).toBe('/api/v1/store/overview');
    expect(typeof socketUrl()).toBe('string');
  });
});

describe('AppShell navigation', () => {
  it('renders role-based Customer, Store, Supplier, and Demo navigation sections', () => {
    render(
      <MemoryRouter>
        <AppShell />
      </MemoryRouter>,
    );

    expect(NAV_GROUPS.map((g) => g.title)).toEqual([
      'Customer',
      'Store',
      'Supplier',
      'Demo / Judge Controls',
    ]);
    expect(NAV_ITEMS).toHaveLength(13);
    for (const item of NAV_ITEMS) {
      expect(screen.getByRole('link', { name: new RegExp(`^${item.label}$`, 'i') })).toBeInTheDocument();
    }
  });
});
