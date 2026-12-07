import { createHash } from 'node:crypto';

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const types: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif',
  pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain', rtf: 'application/rtf', md: 'text/markdown', zip: 'application/zip', odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet', odp: 'application/vnd.oasis.opendocument.presentation'
};

export function normalizeAttachmentName(name: string) {
  const basename = name.replaceAll('\\', '/').split('/').at(-1) ?? '';
  return basename.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 240);
}

export function validateAttachment(file: { originalname: string; mimetype: string; buffer: Buffer; size: number }) {
  if (!file.size || file.size > MAX_ATTACHMENT_BYTES || file.buffer.length !== file.size) throw new Error('INVALID_ATTACHMENT_SIZE');
  const fileName = normalizeAttachmentName(file.originalname);
  const extension = fileName.split('.').at(-1)?.toLowerCase() ?? '';
  const contentType = types[extension];
  if (!fileName || !contentType) throw new Error('INVALID_ATTACHMENT_TYPE');
  const claimed = file.mimetype.toLowerCase().split(';')[0].trim();
  if (claimed && claimed !== contentType && claimed !== 'application/octet-stream' && !(extension === 'csv' && claimed === 'text/plain')) throw new Error('INVALID_ATTACHMENT_TYPE');
  const data = file.buffer;
  const begins = (...bytes: number[]) => bytes.every((value, index) => data[index] === value);
  const has = (text: string) => data.subarray(0, 64).includes(Buffer.from(text));
  let valid = false;
  if (['png'].includes(extension)) valid = begins(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
  else if (['jpg', 'jpeg'].includes(extension)) valid = begins(0xff, 0xd8, 0xff);
  else if (extension === 'gif') valid = has('GIF87a') || has('GIF89a');
  else if (extension === 'webp') valid = data.subarray(0, 4).toString() === 'RIFF' && data.subarray(8, 12).toString() === 'WEBP';
  else if (['heic', 'heif'].includes(extension)) valid = data.subarray(4, 12).toString().includes('ftyp');
  else if (extension === 'pdf') valid = has('%PDF-');
  else if (['doc', 'xls', 'ppt'].includes(extension)) valid = begins(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1);
  else if (['docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp', 'zip'].includes(extension)) valid = begins(0x50, 0x4b, 0x03, 0x04) || begins(0x50, 0x4b, 0x05, 0x06) || begins(0x50, 0x4b, 0x07, 0x08);
  else if (extension === 'rtf') valid = has('{\\rtf');
  else valid = !data.includes(0);
  if (!valid) throw new Error('INVALID_ATTACHMENT_CONTENT');
  return { fileName, contentType, byteSize: file.size, contentHash: createHash('sha256').update(data).digest('hex') };
}
