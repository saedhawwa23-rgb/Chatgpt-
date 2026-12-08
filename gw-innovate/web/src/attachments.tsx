import React, { ChangeEvent, forwardRef, useCallback, useEffect, useImperativeHandle, useState } from 'react';
import { t as translate } from './i18n';

type ResourceType = 'case' | 'record' | 'startup';
type Attachment = { id: string; fileName: string; contentType: string; byteSize: number; contentHash: string; uploadedBy: string; createdAt: string; downloadUrl: string };
type Pending = { file: File; uploadKey: string; progress: number; state: 'ready' | 'uploading' | 'failed' | 'done'; message?: string };
export type AttachmentQueueHandle = { uploadQueued: (resourceKey: string, resourceQualifier?: string) => Promise<boolean> };
const MAX_BYTES = 10 * 1024 * 1024;
const ACCEPT = '.jpg,.jpeg,.png,.gif,.webp,.heic,.heif,.pdf,.doc,.docx,.xls,.xlsx,.csv,.ppt,.pptx,.txt,.rtf,.md,.zip,.odt,.ods,.odp';
const API_ORIGIN = ((import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env?.VITE_GW_API_BASE ?? '').replace(/\/$/, '');
const API_ROOT = `${API_ORIGIN}/api`;
const pathFor = (type: ResourceType, key: string, qualifier?: string) => type === 'case'
  ? `/attachments/cases/${encodeURIComponent(qualifier ?? '')}/${encodeURIComponent(key)}`
  : type === 'record'
    ? `/attachments/records/${encodeURIComponent(qualifier ?? '')}/${encodeURIComponent(key)}`
    : `/attachments/startups/${encodeURIComponent(key)}`;
const idempotencyKey = () => crypto.randomUUID();
const sizeLabel = (bytes: number) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

export const AttachmentPanel = forwardRef<AttachmentQueueHandle, { token: string; resourceType: ResourceType; resourceKey?: string; resourceQualifier?: string; title?: string; autoUploadOnSave?: boolean }>(function AttachmentPanel({ token, resourceType, resourceKey, resourceQualifier, title = 'Attachments', autoUploadOnSave = false }, ref) {
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [pending, setPending] = useState<Pending[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const parentPath = resourceKey ? pathFor(resourceType, resourceKey, resourceQualifier) : '';
  const load = useCallback(async () => {
    if (!parentPath) return;
    setLoading(true);
    try {
      const response = await fetch(`${API_ROOT}${parentPath}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error ?? `Could not load attachments (${response.status})`);
      setAttachments(body.attachments as Attachment[]); setError('');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not load attachments'); }
    finally { setLoading(false); }
  }, [parentPath, token]);
  useEffect(() => { void load(); }, [load]);

  const choose = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = '';
    setError(''); setNotice('');
    const valid = files.filter(file => file.size > 0 && file.size <= MAX_BYTES);
    if (valid.length !== files.length) setError('Each file must be between 1 byte and 10 MiB. Unsupported or oversized items were skipped.');
    setPending(current => [...current, ...valid.map(file => ({ file, uploadKey: idempotencyKey(), progress: 0, state: 'ready' as const }))]);
  };

  const upload = (item: Pending, uploadPath = parentPath): Promise<boolean> => new Promise(resolve => {
    if (!uploadPath) { setPending(current => current.map(row => row.uploadKey === item.uploadKey ? { ...row, state: 'failed', message: 'Save the draft before uploading this file.' } : row)); resolve(false); return; }
    setPending(current => current.map(row => row.uploadKey === item.uploadKey ? { ...row, state: 'uploading', progress: 0, message: '' } : row));
    const data = new FormData(); data.append('file', item.file, item.file.name);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_ROOT}${uploadPath}`);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('Idempotency-Key', item.uploadKey);
    xhr.upload.onprogress = event => { if (event.lengthComputable) setPending(current => current.map(row => row.uploadKey === item.uploadKey ? { ...row, progress: Math.round(event.loaded * 100 / event.total) } : row)); };
    xhr.onload = () => {
      let body: any = {}; try { body = JSON.parse(xhr.responseText); } catch { /* handled below */ }
      if (xhr.status >= 200 && xhr.status < 300) {
        setPending(current => current.map(row => row.uploadKey === item.uploadKey ? { ...row, state: 'done', progress: 100, message: 'Uploaded successfully' } : row));
        setNotice(`${item.file.name} uploaded.`); setError(''); resolve(true);
      } else {
        const message = body.error ?? `Upload failed (${xhr.status || 'network error'})`;
        setPending(current => current.map(row => row.uploadKey === item.uploadKey ? { ...row, state: 'failed', message } : row)); setError(message); resolve(false);
      }
    };
    xhr.onerror = () => { const message = 'Network error during upload. Retry is safe; the same upload key prevents duplicate files.'; setPending(current => current.map(row => row.uploadKey === item.uploadKey ? { ...row, state: 'failed', message } : row)); setError(message); resolve(false); };
    xhr.ontimeout = () => { const message = 'Upload timed out. Retry is safe; the same upload key prevents duplicate files.'; setPending(current => current.map(row => row.uploadKey === item.uploadKey ? { ...row, state: 'failed', message } : row)); setError(message); resolve(false); };
    xhr.send(data);
  });

  useImperativeHandle(ref, () => ({ async uploadQueued(key, qualifier) {
    const targetPath = pathFor(resourceType, key, qualifier ?? resourceQualifier);
    const queued = pending.filter(item => item.state === 'ready' || item.state === 'failed');
    if (!queued.length) return true;
    setError(''); setNotice('');
    const results = await Promise.all(queued.map(item => upload(item, targetPath)));
    return results.every(Boolean);
  } }), [pending, resourceType, resourceQualifier]);

  const download = async (item: Attachment) => {
    try {
      const response = await fetch(`${API_ORIGIN}${item.downloadUrl}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error(body.error ?? `Download failed (${response.status})`); }
      const blob = await response.blob(); const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = item.fileName; anchor.rel = 'noopener'; anchor.click(); URL.revokeObjectURL(url); setError('');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not download attachment'); }
  };

  return <section className="attachment-panel" aria-label={translate(title)}>
    <div className="attachment-heading"><div><h4>{title}</h4><small>{translate("Photos, PDFs, Word, Excel, PowerPoint and common project files · max 10 MiB each")}</small></div><label className="attachment-pick">{translate("Choose files")}<input type="file" accept={ACCEPT} multiple onChange={choose} /></label></div>
    {error && <p className="attachment-message error" role="alert">{translate(error)}</p>}{notice && <p className="attachment-message success" role="status">{translate(notice)}</p>}
    {pending.map(item => <div className="attachment-item" key={item.uploadKey}><span><strong>{item.file.name}</strong><small>{sizeLabel(item.file.size)} {translate("·") + ' '}{item.state === 'uploading' ? `${item.progress}%` : item.message ?? item.state}</small></span><div className="attachment-actions">{item.state === 'uploading' ? <progress max="100" value={item.progress} aria-label={`Uploading ${item.file.name}`} /> : item.state === 'done' ? <span className="upload-success">{translate("Uploaded")}</span> : resourceKey ? <button type="button" onClick={() => upload(item)}>{translate(item.state === 'failed' ? 'Retry' : 'Upload')}</button> : <span>{translate('Queued')}</span>}</div></div>)}
    {resourceKey && <><div className="attachment-list-heading"><strong>{translate("Saved attachments")}</strong><button type="button" onClick={() => void load()} disabled={loading}>{translate(loading ? 'Refreshing…' : 'Refresh')}</button></div>
    {attachments.length ? attachments.map(item => <div className="attachment-item saved" key={item.id}><span><strong>{item.fileName}</strong><small>{sizeLabel(item.byteSize)} {translate("·") + ' '}{item.contentType} {translate("·") + ' '}{new Date(item.createdAt).toLocaleString()}</small></span><button type="button" onClick={() => void download(item)}>{translate("Download")}</button></div>) : <p className="attachment-empty">{translate(loading ? 'Loading saved files…' : 'No files are attached to this record yet.')}</p>}</>}
  </section>;
});
