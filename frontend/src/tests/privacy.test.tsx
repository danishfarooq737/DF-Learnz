import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { PrivacyPage } from '@/pages/PrivacyPage';

/**
 * Privacy policy page tests: the page is static public content, so the
 * tests pin the pieces Meta/TikTok app review actually checks
 * for — the policy exists, names what is collected, explains the Social
 * Publisher tokens, and links back to sign-in.
 */
describe('PrivacyPage', () => {
  it('renders the policy heading, effective date and contact email', () => {
    render(
      <MemoryRouter>
        <PrivacyPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'DF Learn' })).toBeInTheDocument();
    expect(screen.getByText('Privacy Policy')).toBeInTheDocument();
    expect(screen.getByText('Effective 1 December 2026')).toBeInTheDocument();
    expect(screen.getAllByText(/danishfarooqraja2006@gmail.com/)).toHaveLength(3);
  });

  it('explains data collection, AI use and the Social Publisher tokens', () => {
    render(
      <MemoryRouter>
        <PrivacyPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'Information we collect' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'AI features' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Social Publisher' })).toBeInTheDocument();
    expect(screen.getByText(/never shown inside the app/)).toBeInTheDocument();
    expect(screen.getByText(/stored encrypted in our database/)).toBeInTheDocument();
    expect(screen.getByText(/disconnect a connected account at any time/)).toBeInTheDocument();
  });

  it('links back to sign-in', () => {
    render(
      <MemoryRouter>
        <PrivacyPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: 'Back to sign in' })).toHaveAttribute(
      'href',
      '/auth/sign-in',
    );
  });
});
