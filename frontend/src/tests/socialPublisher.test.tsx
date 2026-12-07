import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { SocialPublisherPage } from '@/pages/SocialPublisherPage';
import { LanguageProvider } from '@/lib/i18n';
import type { SocialAccount, SocialPostListResponse, SocialPublisherConfig } from '@/types/api';

/**
 * Social Publisher page tests: the service layer is mocked (no network),
 * the page is rendered inside the real LanguageProvider + QueryClient.
 * Covers config display (unconfigured platforms cannot be selected),
 * AI caption generation filling the form, publish validation, the
 * post-history list, and the connected-accounts section (connect,
 * select, disconnect, use-as-profile-picture, callback notice).
 */

vi.mock('@/services/social.service', () => ({
  generateSocialCaption: vi.fn(),
  publishSocialPost: vi.fn(),
  listSocialPosts: vi.fn(),
  getSocialPublisherConfig: vi.fn(),
  listSocialAccounts: vi.fn(),
  getSocialConnectUrl: vi.fn(),
  selectSocialAccount: vi.fn(),
  disconnectSocialAccount: vi.fn(),
  useAccountAsProfilePicture: vi.fn(),
  refreshSocialAccounts: vi.fn(),
  migrateEnvSocialTokens: vi.fn(),
}));

import {
  disconnectSocialAccount,
  generateSocialCaption,
  getSocialConnectUrl,
  getSocialPublisherConfig,
  listSocialAccounts,
  listSocialPosts,
  publishSocialPost,
  selectSocialAccount,
  useAccountAsProfilePicture,
} from '@/services/social.service';

const mockedGenerateCaption = vi.mocked(generateSocialCaption);
const mockedPublish = vi.mocked(publishSocialPost);
const mockedListPosts = vi.mocked(listSocialPosts);
const mockedGetConfig = vi.mocked(getSocialPublisherConfig);
const mockedListAccounts = vi.mocked(listSocialAccounts);
const mockedGetConnectUrl = vi.mocked(getSocialConnectUrl);
const mockedSelectAccount = vi.mocked(selectSocialAccount);
const mockedDisconnectAccount = vi.mocked(disconnectSocialAccount);
const mockedUseAvatar = vi.mocked(useAccountAsProfilePicture);

const emptyConfig: SocialPublisherConfig = {
  platforms: { instagram: false, facebook: false, tiktok: false },
};

const configuredConfig: SocialPublisherConfig = {
  platforms: { instagram: true, facebook: true, tiktok: true },
};

const emptyHistory: SocialPostListResponse = {
  posts: [],
  pagination: {
    page: 1,
    limit: 12,
    totalItems: 0,
    totalPages: 1,
    hasNextPage: false,
    hasPreviousPage: false,
  },
};

const sampleAccounts: SocialAccount[] = [
  {
    id: 'acc-tk-1',
    platform: 'tiktok',
    platformUserId: 'tk-user-1',
    displayName: 'Test Creator',
    avatarUrl: 'https://example.com/tk-avatar.jpg',
    scopes: ['user.info.basic', 'video.upload'],
    status: 'active',
    isActive: true,
    connectedAt: '2026-12-07T09:00:00.000Z',
  },
  {
    id: 'acc-tk-2',
    platform: 'tiktok',
    platformUserId: 'tk-user-2',
    displayName: 'Second Creator',
    scopes: ['user.info.basic', 'video.upload'],
    status: 'active',
    isActive: false,
    connectedAt: '2026-12-07T09:00:00.000Z',
  },
  {
    id: 'acc-fb-1',
    platform: 'facebook',
    platformUserId: 'meta-user-1',
    displayName: 'Test Page Owner',
    pageId: 'page-1',
    pageName: 'DF Learnz',
    scopes: ['pages_manage_posts'],
    status: 'expired',
    isActive: false,
    connectedAt: '2026-12-07T09:00:00.000Z',
  },
];

function renderPage(initialEntries: string[] = ['/admin/social-publisher']): void {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <MemoryRouter initialEntries={initialEntries}>
      <LanguageProvider>
        <QueryClientProvider client={queryClient}>
          <SocialPublisherPage />
        </QueryClientProvider>
      </LanguageProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  mockedGetConfig.mockResolvedValue({ config: emptyConfig });
  mockedListPosts.mockResolvedValue(emptyHistory);
  mockedListAccounts.mockResolvedValue({ accounts: [] });
});

describe('SocialPublisherPage', () => {
  it('renders the compose form and the empty history state', async () => {
    renderPage();
    expect(await screen.findByText('Social Publisher')).toBeInTheDocument();
    expect(screen.getByText('Create a post')).toBeInTheDocument();
    expect(await screen.findByText('No posts yet')).toBeInTheDocument();
  });

  it('disables unconfigured platforms and shows the setup note', async () => {
    renderPage();
    await screen.findByText('Social Publisher');
    await waitFor(() => {
      const checkboxes = screen.getAllByRole('checkbox');
      expect(checkboxes).toHaveLength(3);
      for (const checkbox of checkboxes) {
        expect(checkbox).toBeDisabled();
      }
    });
    expect(screen.getAllByText('(Not configured)')).toHaveLength(3);
  });

  it('generates a caption with AI and fills the caption + hashtags fields', async () => {
    mockedGetConfig.mockResolvedValue({ config: configuredConfig });
    mockedGenerateCaption.mockResolvedValue({
      caption: {
        caption: 'Our new TypeScript course is live!',
        hashtags: ['#DFLearn', '#OnlineLearning'],
        provider: 'stub',
      },
    });
    renderPage();
    await screen.findByText('Social Publisher');
    fireEvent.change(screen.getByLabelText('Image URL (public link)'), {
      target: { value: 'https://images.example.com/launch.jpg' },
    });
    fireEvent.change(screen.getByLabelText('What is this post about? (optional)'), {
      target: { value: 'TypeScript course launch' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Generate caption with AI' }));
    await waitFor(() => {
      expect(screen.getByLabelText('Caption')).toHaveValue(
        'Our new TypeScript course is live!',
      );
    });
    expect(screen.getByLabelText('Hashtags (comma separated)')).toHaveValue(
      '#DFLearn, #OnlineLearning',
    );
    expect(screen.getByText('Caption generated by AI — edit it before publishing.')).toBeInTheDocument();
    expect(mockedGenerateCaption).toHaveBeenCalledWith({
      imageUrl: 'https://images.example.com/launch.jpg',
      context: 'TypeScript course launch',
    });
  });

  it('refuses to publish without an image and explains why', async () => {
    renderPage();
    await screen.findByText('Social Publisher');
    fireEvent.change(screen.getByLabelText('Caption'), {
      target: { value: 'A caption without an image' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Publish now' }));
    expect(
      await screen.findByText('Add an image URL or upload a picture before publishing.'),
    ).toBeInTheDocument();
    expect(mockedPublish).not.toHaveBeenCalled();
  });

  it('publishes to the selected platforms and shows the per-platform outcome', async () => {
    mockedGetConfig.mockResolvedValue({ config: configuredConfig });
    mockedPublish.mockResolvedValue({
      post: {
        id: 'post-1',
        imageUrl: 'https://images.example.com/launch.jpg',
        caption: 'Launch day!',
        hashtags: ['#DFLearn'],
        platforms: [
          { platform: 'facebook', status: 'published', externalPostId: 'fb-post-1' },
          { platform: 'instagram', status: 'failed', error: 'Invalid token' },
        ],
        aiGenerated: false,
        createdBy: 'admin-1',
        createdAt: '2026-11-26T09:00:00.000Z',
        updatedAt: '2026-11-26T09:00:00.000Z',
      },
    });
    renderPage();
    await screen.findByText('Social Publisher');
    fireEvent.change(screen.getByLabelText('Image URL (public link)'), {
      target: { value: 'https://images.example.com/launch.jpg' },
    });
    fireEvent.change(screen.getByLabelText('Caption'), {
      target: { value: 'Launch day!' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Publish now' }));
    await waitFor(() => {
      expect(mockedPublish).toHaveBeenCalledWith({
        imageUrl: 'https://images.example.com/launch.jpg',
        caption: 'Launch day!',
        hashtags: [],
        platforms: ['instagram', 'facebook', 'tiktok'],
        aiGenerated: false,
      });
    });
    expect(await screen.findByText('Facebook: published · Instagram: failed')).toBeInTheDocument();
  });

  it('shows a TikTok checkbox and publishes without it when it is unchecked', async () => {
    mockedGetConfig.mockResolvedValue({ config: configuredConfig });
    mockedPublish.mockResolvedValue({
      post: {
        id: 'post-2',
        imageUrl: 'https://images.example.com/launch.jpg',
        caption: 'Launch day!',
        hashtags: [],
        platforms: [
          { platform: 'instagram', status: 'published', externalPostId: 'ig-post-1' },
          { platform: 'facebook', status: 'published', externalPostId: 'fb-post-1' },
        ],
        aiGenerated: false,
        createdBy: 'admin-1',
        createdAt: '2026-11-26T09:00:00.000Z',
        updatedAt: '2026-11-26T09:00:00.000Z',
      },
    });
    renderPage();
    await screen.findByText('Social Publisher');
    const tiktokCheckbox = await screen.findByLabelText(/TikTok/);
    expect(tiktokCheckbox).toBeEnabled();
    expect(tiktokCheckbox).toBeChecked();
    fireEvent.click(tiktokCheckbox);
    expect(tiktokCheckbox).not.toBeChecked();
    fireEvent.change(screen.getByLabelText('Image URL (public link)'), {
      target: { value: 'https://images.example.com/launch.jpg' },
    });
    fireEvent.change(screen.getByLabelText('Caption'), {
      target: { value: 'Launch day!' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Publish now' }));
    await waitFor(() => {
      expect(mockedPublish).toHaveBeenCalledWith({
        imageUrl: 'https://images.example.com/launch.jpg',
        caption: 'Launch day!',
        hashtags: [],
        platforms: ['instagram', 'facebook'],
        aiGenerated: false,
      });
    });
  });

  it('renders post history with a TikTok badge', async () => {
    mockedListPosts.mockResolvedValue({
      posts: [
        {
          id: 'post-3',
          imageUrl: 'https://images.example.com/launch.jpg',
          caption: 'TikTok launch!',
          hashtags: ['#DFLearn'],
          platforms: [
            { platform: 'tiktok', status: 'published', externalPostId: 'tiktok-post-1' },
          ],
          aiGenerated: false,
          createdBy: 'admin-1',
          createdAt: '2026-12-01T09:00:00.000Z',
          updatedAt: '2026-12-01T09:00:00.000Z',
        },
      ],
      pagination: {
        page: 1,
        limit: 12,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    renderPage();
    expect(await screen.findByText('TikTok launch!')).toBeInTheDocument();
    expect(screen.getByText('TikTok: Published')).toBeInTheDocument();
    expect(screen.getByText('Post ID: tiktok-post-1')).toBeInTheDocument();
  });

  it('renders post history with per-platform badges', async () => {
    mockedListPosts.mockResolvedValue({
      posts: [
        {
          id: 'post-1',
          imageUrl: 'https://images.example.com/launch.jpg',
          caption: 'Launch day!',
          hashtags: ['#DFLearn'],
          platforms: [
            { platform: 'facebook', status: 'published', externalPostId: 'fb-post-1' },
          ],
          aiGenerated: true,
          createdBy: 'admin-1',
          createdAt: '2026-11-26T09:00:00.000Z',
          updatedAt: '2026-11-26T09:00:00.000Z',
        },
      ],
      pagination: {
        page: 1,
        limit: 12,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    renderPage();
    expect(await screen.findByText('Launch day!')).toBeInTheDocument();
    expect(screen.getByText('Facebook: Published')).toBeInTheDocument();
    expect(screen.getByText('Post ID: fb-post-1')).toBeInTheDocument();
  });

  it('shows connected accounts with avatars, status and the empty state for other platforms', async () => {
    mockedListAccounts.mockResolvedValue({ accounts: sampleAccounts });
    renderPage();
    expect(await screen.findByText('Connected accounts')).toBeInTheDocument();
    expect(await screen.findByText('Test Creator')).toBeInTheDocument();
    expect(screen.getByText('Page: DF Learnz')).toBeInTheDocument();
    expect(screen.getByText('Expired — reconnect')).toBeInTheDocument();
    expect(screen.getAllByText('No account connected yet for this platform.')).toHaveLength(1);
    const avatar = screen.getByAltText('');
    expect(avatar).toHaveAttribute('src', 'https://example.com/tk-avatar.jpg');
  });

  it('selects a different account when its radio is clicked', async () => {
    mockedListAccounts.mockResolvedValue({ accounts: sampleAccounts });
    mockedSelectAccount.mockResolvedValue({ account: sampleAccounts[1] as SocialAccount });
    renderPage();
    const secondCreatorRadio = await screen.findByLabelText(/Second Creator/);
    expect(secondCreatorRadio).not.toBeChecked();
    fireEvent.click(secondCreatorRadio);
    await waitFor(() => {
      expect(mockedSelectAccount).toHaveBeenCalledWith('acc-tk-2');
    });
  });

  it('disconnects an account when Disconnect is clicked', async () => {
    mockedListAccounts.mockResolvedValue({ accounts: sampleAccounts });
    mockedDisconnectAccount.mockResolvedValue({});
    renderPage();
    const creatorName = await screen.findByText('Test Creator');
    const creatorRow = creatorName.closest('div.rounded-lg') as HTMLElement;
    fireEvent.click(within(creatorRow).getByRole('button', { name: 'Disconnect' }));
    await waitFor(() => {
      expect(mockedDisconnectAccount).toHaveBeenCalledWith('acc-tk-1');
    });
  });

  it('uses an account avatar as the profile picture', async () => {
    mockedListAccounts.mockResolvedValue({ accounts: sampleAccounts });
    mockedUseAvatar.mockResolvedValue({ avatarUrl: 'https://example.com/tk-avatar.jpg' });
    renderPage();
    const creatorName = await screen.findByText('Test Creator');
    const creatorRow = creatorName.closest('div.rounded-lg') as HTMLElement;
    fireEvent.click(within(creatorRow).getByRole('button', { name: 'Use as profile picture' }));
    await waitFor(() => {
      expect(mockedUseAvatar).toHaveBeenCalledWith('acc-tk-1');
    });
  });

  it('opens the platform authorisation URL when Connect is clicked', async () => {
    mockedGetConnectUrl.mockResolvedValue({ authUrl: 'https://www.tiktok.com/v2/auth/authorize/?client_key=test' });
    renderPage();
    await screen.findAllByText('No account connected yet for this platform.');
    const connectButtons = screen.getAllByRole('button', { name: 'Connect' });
    fireEvent.click(connectButtons[0] as HTMLElement);
    await waitFor(() => {
      expect(mockedGetConnectUrl).toHaveBeenCalledWith('instagram', undefined);
    });
  });

  it('passes a typed Facebook Page ID to the connect URL', async () => {
    mockedGetConnectUrl.mockResolvedValue({ authUrl: 'https://www.facebook.com/v19.0/dialog/oauth?client_id=test' });
    renderPage();
    await screen.findAllByText('No account connected yet for this platform.');
    const pageIdInput = screen.getByLabelText('Facebook Page ID (optional)');
    fireEvent.change(pageIdInput, { target: { value: '1512355415292047' } });
    const connectButtons = screen.getAllByRole('button', { name: 'Connect' });
    fireEvent.click(connectButtons[1] as HTMLElement);
    await waitFor(() => {
      expect(mockedGetConnectUrl).toHaveBeenCalledWith('facebook', '1512355415292047');
    });
  });

  it('shows the connected notice after an OAuth callback redirect', async () => {
    mockedListAccounts.mockResolvedValue({ accounts: sampleAccounts });
    renderPage(['/admin/social-publisher?connected=tiktok']);
    expect(await screen.findByText('Account connected')).toBeInTheDocument();
  });
});
