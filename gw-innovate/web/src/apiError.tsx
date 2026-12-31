import React from 'react';

const htmlResponse = /^\s*(?:<!doctype\s+html|<html[\s>]|<[a-z][^>]*>)/i;

export function friendlyHttpError(status: number, body?: unknown): string {
  const candidate = typeof body === 'string' ? body : body && typeof body === 'object' && 'error' in body ? String((body as { error?: unknown }).error ?? '') : '';
  if (status === 404) return 'The requested resource was not found.';
  if (status === 500 || status === 502) return 'The service is temporarily unavailable. Please try again.';
  if (candidate && !htmlResponse.test(candidate)) return candidate;
  return `Request failed (${status})`;
}

export function ApiErrorNotice({ message, onDismiss }: { message: string; onDismiss?: () => void }) {
  return <div className="notice error" role="alert">{message}{onDismiss && <button aria-label="Dismiss" onClick={onDismiss}>×</button>}</div>;
}
