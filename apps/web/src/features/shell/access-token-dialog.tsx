/**
 * Access-token dialog for LAN-shared GitDeck servers.
 *
 * `api/client.ts` dispatches `gitdeck:auth-required` on HTTP 401; this dialog
 * listens for it, asks for the server's `GITDECK_TOKEN`, stores it in
 * localStorage and refetches the queries that failed without a token.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import {
  AUTH_REQUIRED_EVENT,
  getAccessToken,
  hasPendingAuthRequirement,
  setAccessToken,
  type AuthRequiredDetail,
} from '@/api/client';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/cn';

export function AccessTokenDialog(): JSX.Element {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState('');
  const [rejected, setRejected] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const formId = useId();
  const noteId = useId();

  // Listen for 401s from the API client for the whole app lifetime.
  useEffect(() => {
    const onAuthRequired = (event: Event): void => {
      const detail = (event as CustomEvent<AuthRequiredDetail | undefined>).detail;
      setRejected(detail?.rejectedToken ?? getAccessToken() !== null);
      setOpen(true);
    };
    window.addEventListener(AUTH_REQUIRED_EVENT, onAuthRequired);
    // The initial data fetch may 401 before this effect runs; pick that up too.
    if (hasPendingAuthRequirement()) {
      setRejected(getAccessToken() !== null);
      setOpen(true);
    }
    return () => window.removeEventListener(AUTH_REQUIRED_EVENT, onAuthRequired);
  }, []);

  useEffect(() => {
    if (!open) return;
    setToken('');
    // The modal focuses its own panel on open, so take input focus after it.
    const timer = window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 50);
    return () => window.clearTimeout(timer);
  }, [open]);

  const close = (): void => setOpen(false);

  const submit = (): void => {
    const next = token.trim();
    if (!next) return;
    setAccessToken(next);
    setOpen(false);
    // Retry every query that failed while the token was missing.
    void queryClient.invalidateQueries();
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title={t('auth.title', 'Access token required')}
      description={t(
        'auth.description',
        'This GitDeck server is shared on the network and requires an access token. Ask the person running the server for GITDECK_TOKEN.',
      )}
      size="sm"
      closeLabel={t('common.close', 'Close')}
      footer={
        <>
          <Button variant="ghost" size="md" onClick={close}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button type="submit" form={formId} variant="primary" size="md" disabled={!token.trim()}>
            {t('auth.submit', 'Unlock')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        className="space-y-2.5"
      >
        <Field label={t('auth.tokenLabel', 'Access token')}>
          <Input
            ref={inputRef}
            type="password"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                submit();
              }
            }}
            placeholder={t('auth.tokenPlaceholder', 'Paste the token…')}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            invalid={rejected}
            aria-describedby={noteId}
          />
        </Field>
        <p
          id={noteId}
          role={rejected ? 'alert' : 'status'}
          className={cn('text-xs leading-4', rejected ? 'text-danger' : 'text-fg-muted')}
        >
          {rejected
            ? t('auth.invalid', 'The token was rejected by the server. Check GITDECK_TOKEN and try again.')
            : t('auth.required', 'A valid access token is required to use this server.')}
        </p>
      </form>
    </Modal>
  );
}
