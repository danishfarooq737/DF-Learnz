import { useEffect, useState, type ChangeEvent, type ReactElement } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Megaphone, Send } from 'lucide-react';
import { ApiError } from '@/lib/api-client';
import { useLanguage } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import {
  disconnectSocialAccount,
  generateSocialCaption,
  getSocialConnectUrl,
  getSocialPublisherConfig,
  listSocialAccounts,
  listSocialPosts,
  migrateEnvSocialTokens,
  publishSocialPost,
  refreshSocialAccounts,
  selectSocialAccount,
  useAccountAsProfilePicture,
} from '@/services/social.service';
import type { SocialAccount, SocialPlatform, SocialPost } from '@/types/api';

/** Uploaded images must fit the 1 MB JSON body limit (base64 inflates by ~33%). */
const MAX_UPLOAD_FILE_BYTES = 700_000;

const ALL_PLATFORMS: SocialPlatform[] = ['instagram', 'facebook', 'tiktok'];

/** Platform label keys for the three supported platforms. */
function platformLabelKey(platform: SocialPlatform): 'social.instagram' | 'social.facebook' | 'social.tiktok' {
  if (platform === 'instagram') {
    return 'social.instagram';
  }
  if (platform === 'facebook') {
    return 'social.facebook';
  }
  return 'social.tiktok';
}

/** Status badge variant per platform outcome. */
function statusBadgeVariant(
  status: SocialPost['platforms'][number]['status'],
): 'default' | 'secondary' | 'destructive' | 'outline' | 'success' {
  if (status === 'published') {
    return 'success';
  }
  if (status === 'failed') {
    return 'destructive';
  }
  if (status === 'draft') {
    return 'secondary';
  }
  return 'outline';
}

/** Reads a file as a data URL (for the base64 upload path). */
function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read the selected image'));
      }
    };
    reader.onerror = () => {
      reject(new Error('Could not read the selected image'));
    };
    reader.readAsDataURL(file);
  });
}

/** Splits a comma-separated hashtag field into `#`-prefixed tags. */
function parseHashtags(hashtagsText: string): string[] {
  return hashtagsText
    .split(',')
    .map((hashtag) => hashtag.trim())
    .filter((hashtag) => hashtag !== '')
    .map((hashtag) => (hashtag.startsWith('#') ? hashtag : `#${hashtag}`));
}

/** Status badge variant per connected-account status. */
function accountStatusBadgeVariant(
  status: SocialAccount['status'],
): 'default' | 'secondary' | 'destructive' | 'outline' | 'success' {
  if (status === 'active') {
    return 'success';
  }
  if (status === 'expired') {
    return 'destructive';
  }
  return 'outline';
}

/** Initials for an account without a picture, e.g. "Test Creator" -> "TC". */
function accountInitials(displayName: string): string {
  const parts = displayName.trim().split(/\s+/);
  const firstInitial = parts[0]?.charAt(0) ?? '';
  const secondInitial = parts.length > 1 ? (parts[1]?.charAt(0) ?? '') : '';
  return `${firstInitial}${secondInitial}`.toUpperCase();
}

/** One connected account row: avatar, name, status, select + actions. */
function SocialAccountRow({
  account,
  onSelect,
  onDisconnect,
  onUseAsProfilePicture,
  isBusy,
}: {
  account: SocialAccount;
  onSelect: () => void;
  onDisconnect: () => void;
  onUseAsProfilePicture: () => void;
  isBusy: boolean;
}): ReactElement {
  const { t } = useLanguage();
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2">
      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
        <input
          type="radio"
          name={`publishing-account-${account.platform}`}
          checked={account.isActive}
          disabled={account.status !== 'active' || isBusy}
          onChange={onSelect}
          aria-label={`${account.displayName} — ${t('social.accountActive')}`}
        />
        {account.avatarUrl !== undefined && account.avatarUrl !== '' ? (
          <img
            src={account.avatarUrl}
            alt=""
            className="size-10 shrink-0 rounded-full object-cover"
          />
        ) : (
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
            {accountInitials(account.displayName)}
          </span>
        )}
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium">{account.displayName}</span>
          {account.pageName !== undefined ? (
            <span className="block truncate text-xs text-muted-foreground">
              {t('social.pageLabel', { pageName: account.pageName })}
            </span>
          ) : null}
          <Badge variant={accountStatusBadgeVariant(account.status)}>
            {account.status === 'active'
              ? t('social.accountActive')
              : account.status === 'expired'
                ? t('social.accountExpired')
                : t('social.accountRevoked')}
          </Badge>
        </span>
      </label>
      <div className="flex gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={onUseAsProfilePicture}
          disabled={account.avatarUrl === undefined || isBusy}
        >
          {t('social.useAsProfilePicture')}
        </Button>
        <Button variant="ghost" size="sm" onClick={onDisconnect} disabled={isBusy}>
          {t('social.disconnect')}
        </Button>
      </div>
    </div>
  );
}

/** One history entry: image, caption, date and per-platform outcomes. */
function SocialPostCard({ post }: { post: SocialPost }): ReactElement {
  const { t } = useLanguage();
  return (
    <Card>
      <CardContent className="flex flex-col gap-3 pt-6 sm:flex-row">
        <img
          src={post.imageUrl}
          alt=""
          className="h-24 w-24 shrink-0 rounded-lg object-cover"
        />
        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-sm leading-relaxed">{post.caption}</p>
          {post.hashtags.length > 0 ? (
            <p className="text-sm text-primary">{post.hashtags.join(' ')}</p>
          ) : null}
          <p className="text-xs text-muted-foreground">
            {t('social.publishedAt', { date: new Date(post.createdAt).toLocaleString() })}
          </p>
          <div className="flex flex-wrap gap-2">
            {post.platforms.map((platformResult) => (
              <span key={platformResult.platform} className="flex flex-col gap-1">
                <Badge variant={statusBadgeVariant(platformResult.status)}>
                  {t(platformLabelKey(platformResult.platform))}:{' '}
                  {platformResult.status === 'published'
                    ? t('social.published')
                    : platformResult.status === 'failed'
                      ? t('social.failed')
                      : platformResult.status === 'draft'
                        ? t('social.draft')
                        : t('social.notConfiguredStatus')}
                </Badge>
                {platformResult.externalPostId !== undefined ? (
                  <span className="text-xs text-muted-foreground">
                    {t('social.externalPostId', { postId: platformResult.externalPostId })}
                  </span>
                ) : null}
                {platformResult.error !== undefined ? (
                  <span className="max-w-64 text-xs text-destructive">
                    {platformResult.error}
                  </span>
                ) : null}
              </span>
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

/**
 * Social Publisher (admin only): upload a picture or paste a public
 * image URL, let Gemini write a caption + hashtags, edit the caption,
 * then publish in one click to Instagram, Facebook and TikTok.
 * Platforms that are not configured are shown as such and cannot be
 * selected — publishing never pretends an unconfigured platform worked.
 * Every publish is recorded below in the post history.
 */
export function SocialPublisherPage(): ReactElement {
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [imageUrl, setImageUrl] = useState('');
  const [uploadedImage, setUploadedImage] = useState<{
    fileName: string;
    dataUrl: string;
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  } | null>(null);
  const [context, setContext] = useState('');
  const [caption, setCaption] = useState('');
  const [hashtagsText, setHashtagsText] = useState('');
  const [selectedPlatforms, setSelectedPlatforms] = useState<SocialPlatform[]>([
    'instagram',
    'facebook',
    'tiktok',
  ]);
  const [aiGenerated, setAiGenerated] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [publishNotice, setPublishNotice] = useState<string | null>(null);
  const [accountNotice, setAccountNotice] = useState<string | null>(null);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [pageIdHint, setPageIdHint] = useState('');

  const configQuery = useQuery({
    queryKey: ['social-publisher', 'config'],
    queryFn: getSocialPublisherConfig,
    // The Render backend sleeps after 15 minutes idle, so this request
    // often fails or stalls on a cold start. Retry with backoff instead
    // of giving up once and leaving every checkbox locked.
    retry: 3,
    retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 8000),
    refetchOnWindowFocus: true,
  });
  const historyQuery = useQuery({
    queryKey: ['social-publisher', 'posts'],
    queryFn: () => listSocialPosts(1, 12),
    retry: false,
  });
  const accountsQuery = useQuery({
    queryKey: ['social-accounts'],
    queryFn: listSocialAccounts,
    retry: false,
  });

  /**
   * The OAuth callback redirects back here with ?connected=<platform>
   * or ?connect_error=<message>. Surface it once, then clear the
   * params so a refresh does not repeat the notice.
   */
  useEffect(() => {
    const connectedPlatform = searchParams.get('connected');
    const connectError = searchParams.get('connect_error');
    if (connectedPlatform !== null) {
      setAccountNotice(t('social.accountConnected'));
      setAccountError(null);
      void queryClient.invalidateQueries({ queryKey: ['social-accounts'] });
      void queryClient.invalidateQueries({ queryKey: ['social-publisher', 'config'] });
      void queryClient.invalidateQueries({ queryKey: ['auth', 'me'] });
    } else if (connectError !== null) {
      setAccountError(connectError);
      setAccountNotice(null);
    }
    if (connectedPlatform !== null || connectError !== null) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('connected');
      nextParams.delete('connect_error');
      setSearchParams(nextParams, { replace: true });
    }
  }, [searchParams, setSearchParams, queryClient, t]);

  const invalidateAccountQueries = (): void => {
    void queryClient.invalidateQueries({ queryKey: ['social-accounts'] });
    void queryClient.invalidateQueries({ queryKey: ['social-publisher', 'config'] });
  };

  const connectMutation = useMutation({
    mutationFn: (platform: SocialPlatform) =>
      getSocialConnectUrl(platform, pageIdHint.trim() === '' ? undefined : pageIdHint.trim()),
    onSuccess: (result) => {
      window.location.href = result.authUrl;
    },
    onError: () => {
      setAccountError(t('social.connectFailed'));
      setAccountNotice(null);
    },
  });

  const selectMutation = useMutation({
    mutationFn: (accountId: string) => selectSocialAccount(accountId),
    onSuccess: () => {
      setAccountError(null);
      invalidateAccountQueries();
    },
    onError: (error: unknown) => {
      setAccountError(error instanceof ApiError ? error.message : t('common.somethingWentWrong'));
    },
  });

  const disconnectMutation = useMutation({
    mutationFn: (accountId: string) => disconnectSocialAccount(accountId),
    onSuccess: () => {
      setAccountError(null);
      invalidateAccountQueries();
    },
    onError: (error: unknown) => {
      setAccountError(error instanceof ApiError ? error.message : t('common.somethingWentWrong'));
    },
  });

  const useAvatarMutation = useMutation({
    mutationFn: (accountId: string) => useAccountAsProfilePicture(accountId),
    onSuccess: () => {
      setAccountError(null);
      void queryClient.invalidateQueries({ queryKey: ['auth', 'me'] });
    },
    onError: (error: unknown) => {
      setAccountError(error instanceof ApiError ? error.message : t('common.somethingWentWrong'));
    },
  });

  const refreshMutation = useMutation({
    mutationFn: () => refreshSocialAccounts(),
    onSuccess: () => {
      setAccountError(null);
      invalidateAccountQueries();
    },
    onError: (error: unknown) => {
      setAccountError(error instanceof ApiError ? error.message : t('common.somethingWentWrong'));
    },
  });

  const migrateMutation = useMutation({
    mutationFn: () => migrateEnvSocialTokens(),
    onSuccess: () => {
      setAccountError(null);
      invalidateAccountQueries();
    },
    onError: (error: unknown) => {
      setAccountError(error instanceof ApiError ? error.message : t('common.somethingWentWrong'));
    },
  });

  const configuredPlatforms = configQuery.data?.config.platforms;
  const hasImageSource = imageUrl.trim() !== '' || uploadedImage !== null;

  const captionMutation = useMutation({
    mutationFn: () =>
      generateSocialCaption(
        uploadedImage !== null
          ? {
              imageBase64: uploadedImage.dataUrl,
              imageMimeType: uploadedImage.mimeType,
              context: context.trim() === '' ? undefined : context.trim(),
            }
          : {
              imageUrl: imageUrl.trim(),
              context: context.trim() === '' ? undefined : context.trim(),
            },
      ),
    onSuccess: (result) => {
      setFormError(null);
      setCaption(result.caption.caption);
      setHashtagsText(result.caption.hashtags.join(', '));
      setAiGenerated(true);
    },
    onError: (error: unknown) => {
      setFormError(
        error instanceof ApiError && error.code === 'AI_NOT_CONFIGURED'
          ? t('social.aiUnavailable')
          : error instanceof ApiError
            ? error.message
            : t('common.somethingWentWrong'),
      );
    },
  });

  const publishMutation = useMutation({
    mutationFn: () =>
      publishSocialPost(
        uploadedImage !== null
          ? {
              imageBase64: uploadedImage.dataUrl,
              imageMimeType: uploadedImage.mimeType,
              caption: caption.trim(),
              hashtags: parseHashtags(hashtagsText),
              platforms: selectedPlatforms,
              aiGenerated,
            }
          : {
              imageUrl: imageUrl.trim(),
              caption: caption.trim(),
              hashtags: parseHashtags(hashtagsText),
              platforms: selectedPlatforms,
              aiGenerated,
            },
      ),
    onSuccess: (result) => {
      setFormError(null);
      setPublishNotice(
        result.post.platforms
          .map(
            (platformResult) =>
              `${t(platformLabelKey(platformResult.platform))}: ${platformResult.status}`,
          )
          .join(' · '),
      );
      void queryClient.invalidateQueries({ queryKey: ['social-publisher', 'posts'] });
    },
    onError: (error: unknown) => {
      setPublishNotice(null);
      setFormError(
        error instanceof ApiError ? error.message : t('social.publishFailed'),
      );
    },
  });

  const onFileChange = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0];
    if (file === undefined) {
      return;
    }
    if (file.size > MAX_UPLOAD_FILE_BYTES) {
      setFormError(t('social.uploadTooLarge'));
      return;
    }
    const mimeType = file.type as 'image/jpeg' | 'image/png' | 'image/webp';
    if (mimeType !== 'image/jpeg' && mimeType !== 'image/png' && mimeType !== 'image/webp') {
      setFormError(t('social.uploadTooLarge'));
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setUploadedImage({ fileName: file.name, dataUrl, mimeType });
      setFormError(null);
    } catch {
      setFormError(t('common.somethingWentWrong'));
    }
  };

  const togglePlatform = (platform: SocialPlatform): void => {
    setSelectedPlatforms((current) =>
      current.includes(platform)
        ? current.filter((selected) => selected !== platform)
        : [...current, platform],
    );
  };

  const onPublish = (): void => {
    if (!hasImageSource) {
      setFormError(t('social.imageNeeded'));
      return;
    }
    if (caption.trim() === '') {
      setFormError(t('social.captionNeeded'));
      return;
    }
    if (selectedPlatforms.length === 0) {
      setFormError(t('social.platformNeeded'));
      return;
    }
    setFormError(null);
    publishMutation.mutate();
  };

  const posts = historyQuery.data?.posts ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold tracking-tight">{t('social.title')}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t('social.subtitle')}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t('social.composeTitle')}</CardTitle>
          <CardDescription>{t('social.composeDesc')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <label htmlFor="social-image-url" className="text-sm font-medium">
              {t('social.imageUrlLabel')}
            </label>
            <Input
              id="social-image-url"
              type="url"
              value={imageUrl}
              onChange={(event) => setImageUrl(event.target.value)}
              placeholder={t('social.imageUrlPlaceholder')}
            />
            <p className="text-xs text-muted-foreground">{t('social.imageUrlHint')}</p>
          </div>

          <div className="space-y-2">
            <label htmlFor="social-image-upload" className="text-sm font-medium">
              {t('social.uploadLabel')}
            </label>
            <Input
              id="social-image-upload"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) => void onFileChange(event)}
            />
            <p className="text-xs text-muted-foreground">{t('social.uploadHint')}</p>
            {uploadedImage !== null ? (
              <p className="text-xs text-muted-foreground">
                {t('social.uploadChosen', { fileName: uploadedImage.fileName })}
              </p>
            ) : null}
          </div>

          <div className="space-y-2">
            <label htmlFor="social-context" className="text-sm font-medium">
              {t('social.contextLabel')}
            </label>
            <Input
              id="social-context"
              value={context}
              onChange={(event) => setContext(event.target.value)}
              placeholder={t('social.contextPlaceholder')}
            />
          </div>

          <Button
            variant="outline"
            onClick={() => captionMutation.mutate()}
            disabled={!hasImageSource || captionMutation.isPending}
          >
            {captionMutation.isPending ? t('social.generatingCaption') : t('social.generateCaption')}
          </Button>

          <div className="space-y-2">
            <label htmlFor="social-caption" className="text-sm font-medium">
              {t('social.captionLabel')}
            </label>
            <textarea
              id="social-caption"
              value={caption}
              onChange={(event) => setCaption(event.target.value)}
              placeholder={t('social.captionPlaceholder')}
              rows={4}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            />
            {aiGenerated ? (
              <p className="text-xs text-muted-foreground">{t('social.aiCaptionNote')}</p>
            ) : null}
          </div>

          <div className="space-y-2">
            <label htmlFor="social-hashtags" className="text-sm font-medium">
              {t('social.hashtagsLabel')}
            </label>
            <Input
              id="social-hashtags"
              value={hashtagsText}
              onChange={(event) => setHashtagsText(event.target.value)}
              placeholder={t('social.hashtagsPlaceholder')}
            />
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{t('social.publishTo')}</legend>
            <div className="flex flex-wrap gap-4">
              {ALL_PLATFORMS.map((platform) => {
                const isConfigured = configuredPlatforms?.[platform] ?? false;
                const isCheckingConfig = configQuery.isPending;
                // While the config is still loading, say so — the old code
                // showed "(Not configured)" during the cold-start wait,
                // which made a working page look broken.
                const configNote = isCheckingConfig
                  ? t('common.loading')
                  : isConfigured
                    ? null
                    : t('social.notConfigured');
                return (
                  <label key={platform} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={selectedPlatforms.includes(platform)}
                      disabled={!isConfigured}
                      onChange={() => togglePlatform(platform)}
                    />
                    {t(platformLabelKey(platform))}
                    {configNote !== null ? (
                      <span className="text-xs text-muted-foreground">
                        ({configNote})
                      </span>
                    ) : null}
                  </label>
                );
              })}
            </div>
          </fieldset>

          {configQuery.isSuccess ? (
            <Card className="bg-muted/50">
              <CardContent className="space-y-1 pt-4 text-xs text-muted-foreground">
                <p className="font-semibold text-foreground">{t('social.setupTitle')}</p>
                <p>{t('social.setupDesc')}</p>
                <p>{t('social.setupInstagram')}</p>
                <p>{t('social.setupFacebook')}</p>
                <p>{t('social.setupTiktok')}</p>
              </CardContent>
            </Card>
          ) : null}

          {formError !== null ? (
            <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive">
              {formError}
            </p>
          ) : null}
          {publishNotice !== null ? (
            <p role="status" className="rounded-lg border border-primary/30 bg-primary/10 px-3 py-2 text-sm font-medium text-primary">
              {publishNotice}
            </p>
          ) : null}

          <Button onClick={onPublish} disabled={publishMutation.isPending}>
            <Send className="mr-2 size-4" aria-hidden="true" />
            {publishMutation.isPending ? t('social.publishing') : t('social.publish')}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('social.accountsTitle')}</CardTitle>
          <CardDescription>{t('social.accountsDesc')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {accountNotice !== null ? (
            <p role="status" className="rounded-lg border border-primary/30 bg-primary/10 px-3 py-2 text-sm font-medium text-primary">
              {accountNotice}
            </p>
          ) : null}
          {accountError !== null ? (
            <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive">
              {accountError}
            </p>
          ) : null}
          <div className="space-y-1">
            <label htmlFor="page-id-hint" className="text-sm font-medium">
              {t('social.pageIdHintLabel')}
            </label>
            <Input
              id="page-id-hint"
              value={pageIdHint}
              onChange={(event: ChangeEvent<HTMLInputElement>) => setPageIdHint(event.target.value)}
              placeholder={t('social.pageIdHintPlaceholder')}
              inputMode="numeric"
            />
            <p className="text-xs text-muted-foreground">{t('social.pageIdHintDesc')}</p>
          </div>
          {accountsQuery.isPending ? (
            <div className="space-y-3" aria-label={t('common.loading')}>
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          ) : accountsQuery.isError ? (
            <EmptyState
              icon={Megaphone}
              title={t('social.couldNotLoadAccounts')}
              description={t('common.somethingWentWrong')}
              action={
                <Button onClick={() => void accountsQuery.refetch()}>{t('common.retry')}</Button>
              }
            />
          ) : (
            ALL_PLATFORMS.map((platform) => {
              const platformAccounts =
                accountsQuery.data?.accounts.filter((account) => account.platform === platform) ?? [];
              return (
                <div key={platform} className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-medium">{t(platformLabelKey(platform))}</h3>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => connectMutation.mutate(platform)}
                      disabled={connectMutation.isPending}
                    >
                      {t('social.connect')}
                    </Button>
                  </div>
                  {platformAccounts.length === 0 ? (
                    <p className="text-xs text-muted-foreground">{t('social.noAccounts')}</p>
                  ) : (
                    platformAccounts.map((account) => (
                      <SocialAccountRow
                        key={account.id}
                        account={account}
                        onSelect={() => selectMutation.mutate(account.id)}
                        onDisconnect={() => disconnectMutation.mutate(account.id)}
                        onUseAsProfilePicture={() => useAvatarMutation.mutate(account.id)}
                        isBusy={
                          selectMutation.isPending ||
                          disconnectMutation.isPending ||
                          useAvatarMutation.isPending
                        }
                      />
                    ))
                  )}
                </div>
              );
            })
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => refreshMutation.mutate()}
              disabled={refreshMutation.isPending}
            >
              {t('social.refreshAccounts')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => migrateMutation.mutate()}
              disabled={migrateMutation.isPending}
            >
              {t('social.migrateEnv')}
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="space-y-4">
        <div>
          <h3 className="font-display text-xl font-bold tracking-tight">
            {t('social.historyTitle')}
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">{t('social.historyDesc')}</p>
        </div>
        {historyQuery.isPending ? (
          <div className="space-y-3" aria-label={t('common.loading')}>
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
          </div>
        ) : historyQuery.isError ? (
          <EmptyState
            icon={Megaphone}
            title={t('social.couldNotLoadHistory')}
            description={t('common.somethingWentWrong')}
            action={
              <Button onClick={() => void historyQuery.refetch()}>{t('common.retry')}</Button>
            }
          />
        ) : posts.length === 0 ? (
          <EmptyState
            icon={Megaphone}
            title={t('social.noPosts')}
            description={t('social.noPostsDesc')}
          />
        ) : (
          <div className="space-y-3">
            {posts.map((post) => (
              <SocialPostCard key={post.id} post={post} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
