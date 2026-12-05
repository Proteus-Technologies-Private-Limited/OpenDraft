/**
 * Importing files shared by link: which links are read and how, the name a
 * download carries, a shared folder's files, and what the writer is told when
 * a link does not lead to a file.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import JSZip from 'jszip';
import { dispositionFileName, downloadName, filesFromLinks, linksIn, parseShareLink, zipFolderFiles } from './sharedLinks';
import { batchItems } from './batchImport';
import { projectImportExtensions } from './importScreenplay';

const bytes = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;
const text = (buffer: ArrayBuffer | null) => new TextDecoder().decode(buffer!);

describe('share links', () => {
  it('downloads a Dropbox file or folder, keeping its key', () => {
    expect(parseShareLink('https://www.dropbox.com/scl/fi/abc123/Night%20Swim.fdx?rlkey=k1&st=s&dl=0')).toEqual({
      url: 'https://www.dropbox.com/scl/fi/abc123/Night%20Swim.fdx?rlkey=k1&st=s&dl=1', folder: false, name: 'Night Swim.fdx',
    });
    expect(parseShareLink('https://dropbox.com/s/abc123/Pilot.fountain')).toMatchObject({ url: 'https://www.dropbox.com/s/abc123/Pilot.fountain?dl=1', folder: false });
    expect(parseShareLink('https://www.dropbox.com/scl/fo/xyz789/Season%201?rlkey=k2&dl=0')).toEqual({
      url: 'https://www.dropbox.com/scl/fo/xyz789/Season%201?rlkey=k2&dl=1', folder: true, name: 'Season 1.zip',
    });
  });

  it('downloads a Google Drive file, past its warning about large files, and a Google Doc as Word', () => {
    const id = '1aBcD_eFgHiJkLmNoPqRsTuVwXyZ';
    const drive = { url: `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`, folder: false, name: id };
    expect(parseShareLink(`https://drive.google.com/file/d/${id}/view?usp=sharing`)).toEqual(drive);
    expect(parseShareLink(`https://drive.google.com/open?id=${id}`)).toEqual(drive);
    expect(parseShareLink(`https://docs.google.com/document/d/${id}/edit?usp=sharing`)).toEqual({
      url: `https://docs.google.com/document/d/${id}/export?format=docx`, folder: false, name: `${id}.docx`,
    });
  });

  it('refuses a Drive folder with a way round, and anything that is not one of these links', () => {
    expect(parseShareLink('https://drive.google.com/drive/folders/1aBcDeFgHiJkLmNo?usp=sharing')).toBe('driveFolder');
    expect(parseShareLink('https://drive.google.com/drive/u/0/folders/1aBcDeFgHiJkLmNo')).toBe('driveFolder');
    for (const link of [
      'https://example.com/Pilot.fdx', 'http://www.dropbox.com/s/abc/Pilot.fdx', 'https://www.dropbox.com/home',
      'https://docs.google.com/spreadsheets/d/1aBcDeFgHiJkLmNo/edit', 'https://drive.google.com/file/d/x/view', 'not a link',
    ]) expect(parseShareLink(link)).toBe('unsupported');
  });

  it('takes links pasted one per line or run together, once each', () => {
    expect(linksIn(' https://a.example/1\nhttps://a.example/2  https://a.example/1\n\n')).toEqual(['https://a.example/1', 'https://a.example/2']);
  });

  it('names the file as the download does', () => {
    expect(dispositionFileName('attachment; filename="Pilot.fdx"; filename*=UTF-8\'\'Pil%C3%B4t%20%E2%80%93%20v2.fdx')).toBe('Pilôt – v2.fdx');
    expect(dispositionFileName('attachment; filename="Night Swim.fountain"')).toBe('Night Swim.fountain');
    expect(dispositionFileName('attachment; filename=draft.pdf')).toBe('draft.pdf');
    expect(dispositionFileName('attachment; filename="../../etc/passwd"')).toBe('passwd');
    expect(dispositionFileName(null)).toBeNull();
  });

  it('gives a download that names nothing an extension by its type', () => {
    expect(downloadName(null, 'application/pdf', '1aBcD')).toBe('1aBcD.pdf');
    expect(downloadName(null, 'text/plain; charset=utf-8', '1aBcD')).toBe('1aBcD.txt');
    expect(downloadName(null, 'application/octet-stream', '1aBcD')).toBe('1aBcD');
    expect(downloadName('attachment; filename="Pilot.fdx"', 'application/octet-stream', '1aBcD')).toBe('Pilot.fdx');
  });
});

describe('a shared folder', () => {
  it('brings in the files directly in it, not its subfolders or hidden files', async () => {
    const zip = new JSZip();
    zip.file('Pilot.fdx', '<FinalDraft/>');
    zip.file('Episode 2.fountain', 'INT. A');
    zip.file('notes.txt', 'ideas');
    zip.file('Old/Pilot v1.fdx', 'old');
    zip.file('.DS_Store', 'x');
    const files = await zipFolderFiles(await zip.generateAsync({ type: 'arraybuffer' }));
    expect(files.map((f) => f.name)).toEqual(['Episode 2.fountain', 'notes.txt', 'Pilot.fdx']);
    expect(text(files[2].bytes)).toBe('<FinalDraft/>');
    // Plain text from a folder waits for the writer, as a picked folder's does.
    const items = batchItems(files, projectImportExtensions(), [], () => Math.random().toString());
    expect(items.find((i) => i.name === 'notes.txt')?.status).toBe('review');
  });

  it('looks inside a ZIP that keeps everything under the folder’s own name', async () => {
    const zip = new JSZip();
    zip.file('Season 1/Pilot.fdx', 'x');
    zip.file('Season 1/Drafts/Old.fdx', 'y');
    const files = await zipFolderFiles(await zip.generateAsync({ type: 'arraybuffer' }));
    expect(files.map((f) => f.name)).toEqual(['Pilot.fdx']);
  });
});

describe('downloading (the web app, through its server)', () => {
  afterEach(() => vi.unstubAllGlobals());

  const DRIVE = 'https://drive.google.com/file/d/1aBcD_eFgHiJkLmNoPqRsTuVwXyZ/view';

  it('asks the server for the file and names it as the download does', async () => {
    const fetch = vi.fn(async () => new Response(bytes('Title: Night Swim'), {
      status: 200, headers: { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="Night Swim.fountain"' },
    }));
    vi.stubGlobal('fetch', fetch);
    const [file] = await filesFromLinks(DRIVE);
    expect(file).toMatchObject({ name: 'Night Swim.fountain' });
    expect(text(file.bytes)).toBe('Title: Night Swim');
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/import\/link$/);
    expect(JSON.parse(String(init.body))).toEqual({ url: 'https://drive.usercontent.google.com/download?id=1aBcD_eFgHiJkLmNoPqRsTuVwXyZ&export=download&confirm=t' });
  });

  it('lists a link that leads nowhere as failed, with why, and keeps the others', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      const { url } = JSON.parse(String(init.body)) as { url: string };
      if (url.includes('dropbox')) return new Response(JSON.stringify({ detail: { error: 'not_shared' } }), { status: 422 });
      return new Response(bytes('INT. A'), { status: 200, headers: { 'Content-Type': 'text/plain' } });
    }));
    const files = await filesFromLinks(`https://www.dropbox.com/s/abc/Private.fdx\n${DRIVE}\nhttps://drive.google.com/drive/folders/1aBcDeFgHiJkLmNo\nhttps://example.com/x.fdx`);
    expect(files.map((f) => [f.name, f.error ?? null])).toEqual([
      ['https://www.dropbox.com/s/abc/Private.fdx', 'Couldn’t download this. Check that it’s shared with anyone who has the link.'],
      ['1aBcD_eFgHiJkLmNoPqRsTuVwXyZ.txt', null],
      ['https://drive.google.com/drive/folders/1aBcDeFgHiJkLmNo', 'Google Drive folders can’t be imported. Share the files in it, or a ZIP of them, instead.'],
      ['https://example.com/x.fdx', 'Not a Dropbox, Google Drive or Google Docs link.'],
    ]);
    expect(batchItems(files, projectImportExtensions(), [], () => Math.random().toString()).map((i) => i.status))
      .toEqual(['failed', 'waiting', 'failed', 'failed']);
  });

  it('opens a shared ZIP like a folder', async () => {
    const zip = new JSZip();
    zip.file('Pilot.fdx', '<FinalDraft/>');
    zip.file('Episode 2.fountain', 'INT. A');
    const data = await zip.generateAsync({ type: 'arraybuffer' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(data, {
      status: 200, headers: { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="Season 1.zip"' },
    })));
    expect((await filesFromLinks(DRIVE)).map((f) => f.name)).toEqual(['Episode 2.fountain', 'Pilot.fdx']);
  });

  it('treats a page in place of the file as not shared', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>Sign in</html>', { status: 200, headers: { 'Content-Type': 'text/html' } })));
    const [file] = await filesFromLinks(DRIVE);
    expect(file.error).toMatch(/shared with anyone/);
  });
});
