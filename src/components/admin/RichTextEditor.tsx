'use client';

import { showToast, promptDialog } from '@/components/Toast';

import React, { useEffect, useRef, useState } from 'react';

/**
 * Full WYSIWYG editor for the product description, modelled on the classic
 * Summernote toolbar (as in OpenCart): style + font family/size, text and
 * highlight color, super/subscript, lists, alignment, line height, tables,
 * link / image / video insert, horizontal rule, fullscreen, code view, help.
 * Dependency-free — built on contentEditable + execCommand.
 */

const FONTS = [
  'Helvetica Neue', 'Arial', 'Arial Black', 'Comic Sans MS', 'Courier New',
  'Georgia', 'Impact', 'Tahoma', 'Times New Roman', 'Verdana',
];
const FONT_SIZES = ['12px', '14px', '16px', '18px', '20px', '24px', '28px', '32px', '36px'];
const LINE_HEIGHTS = ['1.0', '1.15', '1.5', '1.75', '2.0', '2.5', '3.0'];
const STYLES: Array<{ label: string; tag: string }> = [
  { label: 'Normal text', tag: 'P' },
  { label: 'Heading 1', tag: 'H1' },
  { label: 'Heading 2', tag: 'H2' },
  { label: 'Heading 3', tag: 'H3' },
  { label: 'Heading 4', tag: 'H4' },
  { label: 'Blockquote', tag: 'BLOCKQUOTE' },
  { label: 'Code block', tag: 'PRE' },
];

export default function RichTextEditor({
  value,
  onChange,
  externalVersion = 0,
}: {
  value: string;
  onChange: (html: string) => void;
  externalVersion?: number;
}) {
  const editorRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const lastEmitted = useRef<string>('');
  const savedRange = useRef<Range | null>(null);
  const [codeView, setCodeView] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    try { document.execCommand('styleWithCSS', false, 'true'); } catch { /* noop */ }
  }, []);

  // Load external value (initial load / Generate) without clobbering the caret.
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    if (document.activeElement !== el && value !== lastEmitted.current) {
      el.innerHTML = value || '';
      lastEmitted.current = value || '';
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, externalVersion]);

  const emit = () => {
    const html = editorRef.current?.innerHTML || '';
    lastEmitted.current = html;
    onChange(html);
  };

  const saveSelection = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && editorRef.current?.contains(sel.anchorNode)) {
      savedRange.current = sel.getRangeAt(0).cloneRange();
    }
  };

  const restoreSelection = () => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    if (savedRange.current) {
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(savedRange.current);
    }
  };

  const cmd = (command: string, arg?: string) => {
    restoreSelection();
    document.execCommand(command, false, arg);
    saveSelection();
    emit();
  };

  const insertHTML = (html: string) => {
    restoreSelection();
    document.execCommand('insertHTML', false, html);
    saveSelection();
    emit();
  };

  /** Wrap the current selection in a span with the given CSS (font size etc.). */
  const wrapSelectionWithStyle = (cssText: string) => {
    restoreSelection();
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    const span = document.createElement('span');
    span.style.cssText = cssText;
    try {
      range.surroundContents(span);
    } catch {
      span.appendChild(range.extractContents());
      range.insertNode(span);
    }
    sel.removeAllRanges();
    saveSelection();
    emit();
  };

  /** Apply line-height to the block element(s) the selection touches. */
  const applyLineHeight = (lh: string) => {
    restoreSelection();
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    let node: Node | null = sel.anchorNode;
    const editor = editorRef.current;
    while (node && node !== editor && (node as HTMLElement).nodeType !== 1) node = node.parentNode;
    while (
      node && node !== editor &&
      !/^(P|DIV|H1|H2|H3|H4|H5|H6|LI|BLOCKQUOTE|PRE|TD)$/.test((node as HTMLElement).tagName || '')
    ) {
      node = node.parentNode;
    }
    if (node && node !== editor) (node as HTMLElement).style.lineHeight = lh;
    emit();
  };

  const addLink = async () => {
    const url = await promptDialog('Link URL (https://…)');
    if (url) cmd('createLink', url);
  };

  const insertTable = async () => {
    const rows = Math.min(10, Math.max(1, Number(await promptDialog('Table rows', '3')) || 0));
    if (!rows) return;
    const cols = Math.min(8, Math.max(1, Number(await promptDialog('Table columns', '3')) || 0));
    if (!cols) return;
    let html = '<table style="border-collapse:collapse;width:100%;margin:12px 0;">';
    for (let r = 0; r < rows; r++) {
      html += '<tr>';
      for (let c = 0; c < cols; c++) {
        html += '<td style="border:1px solid #cbd5e1;padding:6px 10px;">Cell</td>';
      }
      html += '</tr>';
    }
    html += '</table><p></p>';
    insertHTML(html);
  };

  const insertVideo = async () => {
    const url = await promptDialog('YouTube or Vimeo URL');
    if (!url) return;
    let embed = '';
    const yt = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,})/);
    const vm = url.match(/vimeo\.com\/(\d+)/);
    if (yt) embed = `https://www.youtube.com/embed/${yt[1]}`;
    else if (vm) embed = `https://player.vimeo.com/video/${vm[1]}`;
    if (!embed) { showToast('That does not look like a YouTube or Vimeo link.', 'warning'); return; }
    insertHTML(
      `<p style="margin:12px 0;"><iframe src="${embed}" style="width:100%;aspect-ratio:16/9;border:0;" allowfullscreen="allowfullscreen"></iframe></p><p></p>`
    );
  };

  const insertImageFromUrl = async () => {
    const url = await promptDialog('Image URL (https://…)');
    if (url) insertHTML(`<img src="${url}" alt="" style="max-width:100%;height:auto;" />`);
  };

  const onPickImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('folder', 'products');
      const res = await fetch('/api/admin/upload', { method: 'POST', body: fd });
      const data = await res.json();
      if (data?.success && data?.url) {
        insertHTML(`<img src="${data.url}" alt="${file.name}" style="max-width:100%;height:auto;" />`);
      } else {
        showToast(data?.error || 'Image upload failed.', 'error');
      }
    } catch {
      showToast('Image upload failed.', 'error');
    } finally {
      setUploading(false);
    }
  };

  const btn =
    'px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 font-semibold text-slate-200 text-xs min-w-[30px] cursor-pointer';
  const sep = <span className="w-px self-stretch bg-slate-700/70 mx-0.5" />;
  const menuBox =
    'absolute left-0 top-full mt-1 z-30 min-w-[170px] rounded-xl bg-slate-900 border border-slate-700 shadow-2xl p-1.5 space-y-0.5';
  const menuItem =
    'block w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-700 text-slate-200 text-xs font-medium cursor-pointer';

  const Dropdown = ({
    id,
    label,
    children,
    title,
  }: {
    id: string;
    label: React.ReactNode;
    children: React.ReactNode;
    title?: string;
  }) => (
    <div className="relative">
      <button
        type="button"
        title={title}
        className={btn}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => { saveSelection(); setOpenMenu(openMenu === id ? null : id); }}
      >
        {label} ▾
      </button>
      {openMenu === id && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setOpenMenu(null)} />
          <div className={menuBox}>{children}</div>
        </>
      )}
    </div>
  );

  return (
    <div className={`rounded-xl border border-slate-700 ${fullscreen ? 'fixed inset-0 z-[100] bg-slate-950 p-3 overflow-y-auto' : 'overflow-visible'}`}>
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onPickImageFile} />

      {/* ── Toolbar (Summernote-style, two rows) ── */}
      <div className="flex flex-wrap items-center gap-1.5 bg-slate-900 px-2.5 py-2 border-b border-slate-700 rounded-t-xl">
        <Dropdown id="style" label="✎ Style" title="Paragraph style">
          {STYLES.map((st) => (
            <button key={st.tag} type="button" className={menuItem} onClick={() => { setOpenMenu(null); cmd('formatBlock', st.tag); }}>
              <span style={st.tag.startsWith('H') ? { fontWeight: 800, fontSize: st.tag === 'H1' ? 16 : st.tag === 'H2' ? 15 : 13 } : undefined}>{st.label}</span>
            </button>
          ))}
        </Dropdown>
        {sep}
        <button type="button" className={`${btn} font-black`} title="Bold (Ctrl+B)" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('bold')}>B</button>
        <button type="button" className={`${btn} italic`} title="Italic (Ctrl+I)" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('italic')}>I</button>
        <button type="button" className={`${btn} underline`} title="Underline (Ctrl+U)" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('underline')}>U</button>
        <button type="button" className={btn} title="Superscript" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('superscript')}>x²</button>
        <button type="button" className={btn} title="Subscript" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('subscript')}>x₂</button>
        <button type="button" className={`${btn} line-through`} title="Strikethrough" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('strikeThrough')}>S</button>
        <button type="button" className={btn} title="Clear formatting" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('removeFormat')}>⌫</button>
        {sep}
        <select
          title="Font family"
          defaultValue="Helvetica Neue"
          className="bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-200 cursor-pointer max-w-[150px]"
          onMouseDown={saveSelection}
          onChange={(e) => cmd('fontName', e.target.value)}
        >
          {FONTS.map((f) => (
            <option key={f} value={f} style={{ fontFamily: f }}>{f}</option>
          ))}
        </select>
        <select
          title="Font size"
          defaultValue=""
          className="bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-200 cursor-pointer"
          onMouseDown={saveSelection}
          onChange={(e) => { if (e.target.value) wrapSelectionWithStyle(`font-size:${e.target.value}`); e.target.value = ''; }}
        >
          <option value="" disabled>Size</option>
          {FONT_SIZES.map((sz) => (
            <option key={sz} value={sz}>{sz}</option>
          ))}
        </select>
        {sep}
        <label className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 cursor-pointer" title="Text color">
          <span className="font-black text-xs border-b-4 border-yellow-400 leading-none pb-0.5">A</span>
          <input type="color" defaultValue="#dc2626" className="w-5 h-5 bg-transparent cursor-pointer" onMouseDown={saveSelection} onChange={(e) => cmd('foreColor', e.target.value)} />
        </label>
        <label className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 cursor-pointer" title="Highlight / background color">
          <span className="font-black text-xs bg-yellow-300 text-slate-900 px-0.5 leading-none">A</span>
          <input type="color" defaultValue="#fde047" className="w-5 h-5 bg-transparent cursor-pointer" onMouseDown={saveSelection} onChange={(e) => cmd('hiliteColor', e.target.value)} />
        </label>
        {sep}
        <button type="button" className={btn} title="Bullet list" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('insertUnorderedList')}>☰•</button>
        <button type="button" className={btn} title="Numbered list" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('insertOrderedList')}>☰1</button>
        <button type="button" className={btn} title="Align left" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('justifyLeft')}>⬅</button>
        <button type="button" className={btn} title="Align center" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('justifyCenter')}>⬌</button>
        <button type="button" className={btn} title="Align right" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('justifyRight')}>➡</button>
        <button type="button" className={btn} title="Justify" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('justifyFull')}>☰</button>
        <Dropdown id="lh" label="↕ Height" title="Line height">
          {LINE_HEIGHTS.map((lh) => (
            <button key={lh} type="button" className={menuItem} onClick={() => { setOpenMenu(null); applyLineHeight(lh); }}>
              Line height {lh}
            </button>
          ))}
        </Dropdown>
        {sep}
        <button type="button" className={btn} title="Insert table" onMouseDown={(e) => e.preventDefault()} onClick={insertTable}>▦ Table</button>
        <button type="button" className={btn} title="Insert link" onMouseDown={(e) => e.preventDefault()} onClick={addLink}>🔗</button>
        <button type="button" className={btn} title="Remove link" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('unlink')}>🔗̸</button>
        <Dropdown id="img" label="🖼 Image" title="Insert image">
          <button type="button" className={menuItem} onClick={() => { setOpenMenu(null); fileRef.current?.click(); }}>
            {uploading ? 'Uploading…' : 'Upload image'}
          </button>
          <button type="button" className={menuItem} onClick={() => { setOpenMenu(null); insertImageFromUrl(); }}>
            Image from URL
          </button>
        </Dropdown>
        <button type="button" className={btn} title="Insert video (YouTube / Vimeo)" onMouseDown={(e) => e.preventDefault()} onClick={insertVideo}>▶ Video</button>
        <button type="button" className={btn} title="Horizontal line" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('insertHorizontalRule')}>―</button>
        {sep}
        <button type="button" className={btn} title="Undo" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('undo')}>↩</button>
        <button type="button" className={btn} title="Redo" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('redo')}>↪</button>
        <button type="button" className={`${btn} ${fullscreen ? 'bg-sky-600 text-white border-sky-500' : ''}`} title="Fullscreen" onClick={() => setFullscreen((v) => !v)}>⛶</button>
        <button type="button" className={`${btn} ${codeView ? 'bg-sky-600 text-white border-sky-500' : ''}`} title="HTML code view" onClick={() => setCodeView((v) => !v)}>{'</>'}</button>
        <button type="button" className={`${btn} ${showHelp ? 'bg-sky-600 text-white border-sky-500' : ''}`} title="Help" onClick={() => setShowHelp((v) => !v)}>?</button>
      </div>

      {showHelp && (
        <div className="bg-slate-900 border-b border-slate-700 px-4 py-3 text-xs text-slate-300 leading-relaxed">
          <strong className="text-white">How to write:</strong> select any text, then use the toolbar to style it.
          Shortcuts: <strong>Ctrl+B</strong> bold, <strong>Ctrl+I</strong> italic, <strong>Ctrl+U</strong> underline, <strong>Ctrl+Z</strong> undo.
          Use <em>Style</em> for headings, the <em>Image</em> button to add pictures (they are saved to your Image Manager),
          <em> ▶ Video</em> for a YouTube link, and <em>{'</>'}</em> to edit the raw HTML. Everything is saved when you save the product.
        </div>
      )}

      {/* Writing area (white canvas, like the classic shop editors) */}
      {!codeView ? (
        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          onInput={emit}
          onBlur={() => { saveSelection(); emit(); }}
          onMouseUp={saveSelection}
          onKeyUp={saveSelection}
          data-placeholder="Write the full product description here… select text and use the toolbar to format it."
          className={`bg-white text-slate-800 text-sm leading-relaxed px-4 py-3 outline-none overflow-y-auto [&_h1]:text-2xl [&_h1]:font-bold [&_h1]:mt-4 [&_h1]:mb-2 [&_h2]:text-lg [&_h2]:font-bold [&_h2]:mt-3 [&_h2]:mb-2 [&_h3]:text-base [&_h3]:font-bold [&_h3]:mt-3 [&_h3]:mb-1.5 [&_h4]:text-sm [&_h4]:font-bold [&_h4]:mt-2 [&_h4]:mb-1 [&_p]:mb-2.5 [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:mb-2.5 [&_ol]:list-decimal [&_ol]:pl-6 [&_ol]:mb-2.5 [&_a]:text-sky-700 [&_a]:underline [&_blockquote]:border-l-4 [&_blockquote]:border-slate-300 [&_blockquote]:pl-4 [&_blockquote]:italic [&_blockquote]:my-3 [&_pre]:bg-slate-100 [&_pre]:rounded-lg [&_pre]:p-3 [&_pre]:font-mono [&_pre]:text-xs [&_pre]:my-3 [&_img]:max-w-full [&_img]:h-auto [&_iframe]:max-w-full empty:before:content-[attr(data-placeholder)] empty:before:text-slate-400 ${fullscreen ? 'min-h-[calc(100vh-140px)]' : 'min-h-[320px] max-h-[560px] rounded-b-xl'}`}
        />
      ) : (
        <textarea
          rows={16}
          value={value}
          onChange={(e) => {
            lastEmitted.current = e.target.value;
            onChange(e.target.value);
          }}
          spellCheck={false}
          className="w-full bg-slate-950 text-emerald-300 font-mono text-xs leading-relaxed px-4 py-3 outline-none rounded-b-xl"
        />
      )}
    </div>
  );
}
