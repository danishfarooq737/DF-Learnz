import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { TermsPage } from '@/pages/TermsPage';

/**
 * Terms of service page tests: the page is static public content, so
 * the tests pin the pieces Meta/TikTok app review actually
 * checks for — the terms exist, name the service and its rules,
 * state who is responsible for published content, and link back to
 * sign-in.
 */
describe('TermsPage', () => {
  it('renders the terms heading, effective date and contact email', () => {
    render(
      <MemoryRouter>
        <TermsPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'DF Learn' })).toBeInTheDocument();
    expect(screen.getByText('Terms of Service')).toBeInTheDocument();
    expect(screen.getByText('Effective 1 December 2026')).toBeInTheDocument();
    expect(screen.getAllByText(/danishfarooqraja2006@gmail.com/)).toHaveLength(2);
  });

  it('covers accounts, acceptable use, published content and governing law', () => {
    render(
      <MemoryRouter>
        <TermsPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'Your account' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Acceptable use' })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Content you publish through connected accounts' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Intellectual property' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Governing law' })).toBeInTheDocument();
    expect(screen.getByText(/laws of Pakistan/)).toBeInTheDocument();
    expect(screen.getByText(/administrator is responsible for everything they publish/)).toBeInTheDocument();
  });

  it('links back to sign-in', () => {
    render(
      <MemoryRouter>
        <TermsPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: 'Back to sign in' })).toHaveAttribute(
      'href',
      '/auth/sign-in',
    );
  });
});
