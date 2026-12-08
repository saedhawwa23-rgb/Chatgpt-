import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useState } from 'react';
import { t as translate } from './i18n';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

type ResourceType = 'case' | 'record' | 'startup';
type Attachment = { id: string; fileName: string; contentType: string; byteSize: number; contentHash: string; uploadedBy: string; createdAt: string; downloadUrl: string };
type PendingFile = { uri: string; name: string; type: string; size: number; uploadKey: string; progress: number; state: 'ready' | 'uploading' | 'failed' | 'done'; message?: string };
export type AttachmentQueueHandle = { uploadQueued: (resourceKey: string, resourceQualifier?: string) => Promise<boolean> };

const MAX_BYTES = 10 * 1024 * 1024;
const ACCEPTED = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif', 'pdf', 'doc', 'docx', 'xls', 'xlsx', 'csv', 'ppt', 'pptx', 'txt', 'rtf', 'md', 'zip', 'odt', 'ods', 'odp']);
const PATHS: Record<ResourceType, string> = { case: 'cases', record: 'records', startup: 'startups' };
const extOf = (name: string) => name.split('.').pop()?.toLowerCase() ?? '';
const mimeFor = (name: string, hinted?: string | null) => {
  if (hinted && hinted !== 'application/octet-stream') return hinted;
  const types: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv', ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', txt: 'text/plain', rtf: 'application/rtf', md: 'text/markdown', zip: 'application/zip', odt: 'application/vnd.oasis.opendocument.text', ods: 'application/vnd.oasis.opendocument.spreadsheet', odp: 'application/vnd.oasis.opendocument.presentation' };
  return types[extOf(name)] ?? 'application/octet-stream';
};
const makeUploadKey = () => {
  const hex = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16));
  hex[12] = '4'; hex[16] = ((parseInt(hex[16], 16) & 3) | 8).toString(16);
  const s = hex.join('');
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
};
const sizeLabel = (bytes: number) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
const safeName = (value: string) => value.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-100) || 'attachment';

export const AttachmentPanel = forwardRef<AttachmentQueueHandle, { base: string; token: string; resourceType: ResourceType; resourceKey?: string; resourceQualifier?: string; title?: string; autoUploadOnSave?: boolean }>(function AttachmentPanel({ base, token, resourceType, resourceKey, resourceQualifier, title = 'Attachments', autoUploadOnSave = false }, ref) {
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [pending, setPending] = useState<PendingFile[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const pathFor = (key?: string, qualifier = resourceQualifier) => !key ? '' : resourceType === 'case' || resourceType === 'record'
    ? `/api/attachments/${PATHS[resourceType]}/${encodeURIComponent(qualifier ?? '')}/${encodeURIComponent(key)}`
    : `/api/attachments/${PATHS[resourceType]}/${encodeURIComponent(key)}`;
  const parentPath = pathFor(resourceKey);

  const load = useCallback(async () => {
    if (!parentPath) return;
    setLoading(true);
    try {
      const response = await fetch(`${base.replace(/\/+$/, '')}${parentPath}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error ?? `Could not load attachments (${response.status})`);
      setAttachments(body.attachments as Attachment[]);
      setError('');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not load attachments'); }
    finally { setLoading(false); }
  }, [base, parentPath, token]);
  useEffect(() => { const timer = setTimeout(() => { void load(); }, 0); return () => clearTimeout(timer); }, [load]);

  const queueFiles = (files: Omit<PendingFile, 'uploadKey' | 'progress' | 'state'>[]) => {
    setError(''); setNotice('');
    const valid = files.filter(file => ACCEPTED.has(extOf(file.name)) && file.size > 0 && file.size <= MAX_BYTES);
    if (valid.length !== files.length) setError('Only supported attachments from 1 byte through 10 MiB can be uploaded. Unsupported or oversized files were skipped.');
    if (valid.length) setPending(current => [...current, ...valid.map(file => ({ ...file, uploadKey: makeUploadKey(), progress: 0, state: 'ready' as const }))]);
  };

  const chooseDocuments = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: '*/*', multiple: true, copyToCacheDirectory: true });
      if (!result.canceled) queueFiles(result.assets.map(file => ({ uri: file.uri, name: file.name, type: mimeFor(file.name, file.mimeType), size: file.size ?? new File(file.uri).size })));
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not open the system document picker'); }
  };
  const choosePhotos = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, quality: 1 });
      if (!result.canceled) queueFiles(result.assets.map(file => { const name = file.fileName || `photo-${Date.now()}.${file.mimeType?.split('/')[1] || 'jpg'}`; return { uri: file.uri, name, type: mimeFor(name, file.mimeType), size: file.fileSize ?? new File(file.uri).size }; }));
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not open the photo picker'); }
  };

  const upload = (item: PendingFile, uploadPath = parentPath): Promise<boolean> => new Promise(resolve => {
    if (!uploadPath) { setPending(rows => rows.map(row => row.uploadKey === item.uploadKey ? { ...row, state: 'failed', message: 'Save the draft before uploading this file.' } : row)); resolve(false); return; }
    setPending(rows => rows.map(row => row.uploadKey === item.uploadKey ? { ...row, state: 'uploading', progress: 0, message: '' } : row));
    setError(''); setNotice('');
    const body = new FormData();
    body.append('file', { uri: item.uri, name: item.name, type: item.type } as unknown as Blob);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${base.replace(/\/+$/, '')}${uploadPath}`);
    xhr.timeout = 120000;
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('Idempotency-Key', item.uploadKey);
    xhr.upload.onprogress = event => {
      if (event.lengthComputable) setPending(rows => rows.map(row => row.uploadKey === item.uploadKey ? { ...row, progress: Math.round(event.loaded * 100 / event.total) } : row));
    };
    xhr.onload = () => {
      let result: any = {};
      try { result = JSON.parse(xhr.responseText); } catch { /* unexpected body is reported by status below */ }
      if (xhr.status >= 200 && xhr.status < 300) {
        setPending(rows => rows.map(row => row.uploadKey === item.uploadKey ? { ...row, state: 'done', progress: 100, message: 'Uploaded successfully' } : row));
        setNotice(`${item.name} uploaded successfully.`); resolve(true);
      } else {
        const message = result.error ?? `Upload failed (${xhr.status || 'network error'})`;
        setPending(rows => rows.map(row => row.uploadKey === item.uploadKey ? { ...row, state: 'failed', message } : row)); setError(message); resolve(false);
      }
    };
    xhr.onerror = () => {
      const message = 'Network error during upload. Retry is safe; the same idempotency key prevents duplicate files.';
      setPending(rows => rows.map(row => row.uploadKey === item.uploadKey ? { ...row, state: 'failed', message } : row)); setError(message); resolve(false);
    };
    xhr.ontimeout = () => {
      const message = 'Upload timed out. Retry is safe; the same idempotency key prevents duplicate files.';
      setPending(rows => rows.map(row => row.uploadKey === item.uploadKey ? { ...row, state: 'failed', message } : row)); setError(message); resolve(false);
    };
    xhr.send(body);
  });

  useImperativeHandle(ref, () => ({ async uploadQueued(key, qualifier) {
    const targetPath = pathFor(key, qualifier);
    const queued = pending.filter(item => item.state === 'ready' || item.state === 'failed');
    if (!queued.length) return true;
    setError(''); setNotice('');
    const results = await Promise.all(queued.map(item => upload(item, targetPath)));
    return results.every(Boolean);
  } }), [pending, resourceQualifier, resourceType, base, token]);

  const download = async (item: Attachment) => {
    setOpening(item.id); setError('');
    try {
      const destination = new File(Paths.cache, `${item.id}-${safeName(item.fileName)}`);
      const file = await File.downloadFileAsync(`${base.replace(/\/+$/, '')}${item.downloadUrl}`, destination, { headers: { Authorization: `Bearer ${token}` }, idempotent: true });
      if (!(await Sharing.isAvailableAsync())) throw new Error('No compatible Android file viewer is available on this device.');
      await Sharing.shareAsync(file.uri, { mimeType: item.contentType, dialogTitle: item.fileName });
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not download or open this attachment'); }
    finally { setOpening(null); }
  };

  return <View style={styles.panel}>
    <View style={styles.heading}><View style={{ flex: 1 }}><Text style={styles.title}>{title}</Text><Text style={styles.hint}>{translate("Photos, PDF, Word, Excel and common project files · max 10 MiB each")}</Text></View></View>
    <View style={styles.pickerRow}><Pressable accessibilityRole="button" onPress={() => void choosePhotos()} style={styles.secondaryButton}><Text style={styles.buttonText}>{translate("Choose photos")}</Text></Pressable><Pressable accessibilityRole="button" onPress={() => void chooseDocuments()} style={styles.secondaryButton}><Text style={styles.buttonText}>{translate("Browse files")}</Text></Pressable></View>
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{translate(error)}</Text>}{!!notice && <Text accessibilityRole="status" style={styles.success}>{translate(notice)}</Text>}
    {pending.map(item => <View key={item.uploadKey} style={styles.row}><View style={{ flex: 1 }}><Text numberOfLines={1} style={styles.fileName}>{item.name}</Text><Text style={styles.meta}>{sizeLabel(item.size)} {translate("·") + ' '}{item.state === 'uploading' ? `Uploading ${item.progress}%` : item.message ?? item.state}</Text>{item.state === 'uploading' && <View style={styles.track}><View style={[styles.fill, { width: `${Math.max(1, item.progress)}%` }]} /></View>}</View>{item.state === 'uploading' ? <ActivityIndicator color="#246BFD" /> : item.state === 'done' ? <Text style={styles.success}>{translate("Uploaded")}</Text> : resourceKey ? <Pressable accessibilityRole="button" onPress={() => upload(item)} style={styles.uploadButton}><Text style={styles.uploadText}>{translate(item.state === 'failed' ? 'Retry' : 'Upload')}</Text></Pressable> : <Text style={styles.meta}>{translate('Queued')}</Text>}</View>)}
    {resourceKey && <><View style={styles.listHead}><Text style={styles.listTitle}>{translate("Saved attachments")}</Text><Pressable accessibilityRole="button" disabled={loading} onPress={() => void load()}><Text style={styles.refresh}>{loading ? 'Refreshing…' : 'Refresh'}</Text></Pressable></View>
    {loading && !attachments.length ? <ActivityIndicator color="#246BFD" /> : attachments.length ? attachments.map(item => <View key={item.id} style={styles.row}><View style={{ flex: 1 }}><Text numberOfLines={2} style={styles.fileName}>{item.fileName}</Text><Text style={styles.meta}>{sizeLabel(item.byteSize)} {translate("·") + ' '}{item.contentType} {translate("·") + ' '}{new Date(item.createdAt).toLocaleDateString()}</Text></View><Pressable accessibilityRole="button" disabled={opening === item.id} onPress={() => void download(item)} style={styles.uploadButton}>{opening === item.id ? <ActivityIndicator color="#FFFFFF" size="small" /> : <Text style={styles.uploadText}>{translate("Open")}</Text>}</Pressable></View>) : <Text style={styles.empty}>{translate(loading ? 'Loading saved files…' : 'No files are attached to this record yet.')}</Text>}</>}
  </View>;
});

const styles = StyleSheet.create({
  panel: { backgroundColor: '#FFFFFF', borderColor: '#DDE5EF', borderWidth: 1, borderRadius: 16, padding: 14, gap: 10 }, heading: { flexDirection: 'row', alignItems: 'center' }, title: { color: '#1F2B3A', fontSize: 14, fontWeight: '800' }, hint: { color: '#65758B', fontSize: 10, lineHeight: 15, marginTop: 3 }, pickerRow: { flexDirection: 'row', gap: 8 }, secondaryButton: { flex: 1, minHeight: 40, borderRadius: 11, backgroundColor: '#EAF1FF', borderColor: '#D4E2FF', borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 }, buttonText: { color: '#1F2B3A', fontSize: 10, fontWeight: '800' }, row: { flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: 1, borderColor: '#EDF1F5', paddingTop: 9 }, fileName: { color: '#1F2B3A', fontSize: 11, fontWeight: '700' }, meta: { color: '#65758B', fontSize: 9, lineHeight: 14, marginTop: 2 }, track: { height: 5, borderRadius: 4, backgroundColor: '#EAF1FF', overflow: 'hidden', marginTop: 5 }, fill: { height: 5, backgroundColor: '#246BFD' }, uploadButton: { minWidth: 62, height: 34, borderRadius: 10, backgroundColor: '#246BFD', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 9 }, uploadText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' }, listHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, borderColor: '#EDF1F5', paddingTop: 9, marginTop: 2 }, listTitle: { color: '#1F2B3A', fontSize: 11, fontWeight: '800' }, refresh: { color: '#246BFD', fontSize: 10, fontWeight: '700' }, empty: { color: '#65758B', fontSize: 10 }, error: { color: '#B83C44', fontSize: 10 }, success: { color: '#0C8C86', fontSize: 10, fontWeight: '700' },
});
