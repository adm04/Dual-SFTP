import {
  File,
  FileArchive,
  FileAudio,
  FileCode,
  FileImage,
  FileJson,
  FileKey,
  FileSpreadsheet,
  FileTerminal,
  FileText,
  FileVideo,
  Folder,
  FolderSymlink,
  Link2,
  type LucideIcon,
} from 'lucide-react';
import type { FileItem } from '@/types';

const EXT: Record<string, LucideIcon> = {};
const add = (icon: LucideIcon, exts: string) => exts.split(' ').forEach((e) => (EXT[e] = icon));
add(FileCode, 'js mjs cjs ts tsx jsx py rb go rs java kt c h cpp hpp cs php swift scala lua html css scss vue svelte sql');
add(FileJson, 'json yaml yml toml xml ini conf env');
add(FileText, 'txt md rst log csv tsv pdf doc docx rtf');
add(FileImage, 'png jpg jpeg gif webp svg avif bmp ico tiff');
add(FileVideo, 'mp4 mov mkv webm avi');
add(FileAudio, 'mp3 wav flac ogg m4a aac');
add(FileArchive, 'zip tar gz tgz bz2 xz 7z rar zst');
add(FileSpreadsheet, 'xls xlsx ods numbers');
add(FileTerminal, 'sh bash zsh fish ps1 bat');
add(FileKey, 'pem key crt cer pub p12 pfx gpg asc');

export function isDirLike(item: Pick<FileItem, 'type' | 'targetType'>): boolean {
  return item.type === 'dir' || (item.type === 'symlink' && item.targetType === 'dir');
}

export function iconFor(item: FileItem): LucideIcon {
  if (item.type === 'dir') return Folder;
  if (item.type === 'symlink') return item.targetType === 'dir' ? FolderSymlink : Link2;
  const dot = item.name.lastIndexOf('.');
  const ext = dot > 0 ? item.name.slice(dot + 1).toLowerCase() : '';
  return EXT[ext] ?? File;
}

export function parentOf(path: string): string {
  if (path === '/') return '/';
  const i = path.lastIndexOf('/');
  return i <= 0 ? '/' : path.slice(0, i);
}

export function joinPath(dir: string, name: string): string {
  return dir === '/' ? `/${name}` : `${dir}/${name}`;
}

/** Breadcrumb segments from the connection root down to `path`. */
export function crumbs(root: string, path: string): { label: string; path: string }[] {
  const out = [{ label: root === '/' ? '/' : root, path: root }];
  const rest = path === root ? '' : path.slice(root === '/' ? 1 : root.length + 1);
  let cur = root;
  for (const part of rest.split('/').filter(Boolean)) {
    cur = joinPath(cur, part);
    out.push({ label: part, path: cur });
  }
  return out;
}
