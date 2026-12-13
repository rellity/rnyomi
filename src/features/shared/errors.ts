/**
 * Maps failures to localised user-facing text (PLG-25). Plugin-provided text
 * is returned separately as `detail` and is only for a "Details" row or logs.
 */
import type { TFunction } from 'i18next';

import { InstallError, RepoValidationError } from '../../domain/plugins/types';
import { toSourceError } from '../../domain/sources/errors';

export interface UserError {
  message: string;
  detail?: string;
  /** Code-specific next step the screen can offer. */
  action?: 'retry' | 'webview' | 'logs';
}

export function describeError(t: TFunction, e: unknown, sourceName?: string): UserError {
  if (e instanceof RepoValidationError) {
    return { message: t('error.repo.invalid'), detail: e.problems.join('\n') };
  }
  if (e instanceof InstallError) {
    return { message: t(`error.install.${e.reason}`), detail: e.message, action: e.reason === 'download' ? 'retry' : undefined };
  }
  const se = toSourceError(e);
  const name = sourceName ?? t('error.thisSource');
  const detail = se.detail;
  switch (se.code) {
    case 'NETWORK':
      return { message: t('error.NETWORK', { source: name }), detail, action: 'retry' };
    case 'HTTP':
    case 'RATE_LIMITED':
      return { message: t(`error.${se.code}`), detail, action: 'retry' };
    case 'CHALLENGE':
    case 'LOGIN_REQUIRED':
      return { message: t(`error.${se.code}`), detail, action: 'webview' };
    case 'PARSE':
    case 'TIMEOUT':
    case 'OUT_OF_MEMORY':
    case 'PLUGIN_ERROR':
      return { message: t(`error.${se.code}`), detail, action: 'logs' };
    default:
      return { message: t(`error.${se.code}`), detail };
  }
}
