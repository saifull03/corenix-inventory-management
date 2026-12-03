'use client';

import React, { useEffect, useRef, useState } from 'react';

/**
 * Lightweight WYSIWYG editor for the product description (OpenCart-style):
 * a visual writing area with a formatting toolbar, plus a code view for
 * editing the raw HTML. No external dependency — built on contentEditable.
 */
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
  const lastEmitted = useRef<string>('');
  const [codeView, setCodeView] = useState(false);

  // Load external value (initial load, or Generate-from-info) without
  // clobbering the caret while the user is typing.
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

  const cmd = (command: string, arg?: string) => {
    editorRef.current?.focus();
    // execCommand is deprecated but universally supported and is what
    // classic WYSIWYG editors (Summernote-style) are built on.
    document.execCommand(command, false, arg);
    emit();
  };

  const addLink = () => {
    const url = window.prompt('Link URL (https://…)');
    if (url) cmd('createLink', url);
  };

  const btn =
    'px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 font-semibold text-slate-200 text-xs min-w-[30px]';
  const sep = <span className="w-px self-stretch bg-slate-700/70 mx-0.5" />;

  return (
    <div className="rounded-xl border border-slate-700 overflow-hidden">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-1.5 bg-slate-900 px-2.5 py-2 border-b border-slate-700">
        <button type="button" className={`${btn} font-black`} title="Bold" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('bold')}>B</button>
        <button type="button" className={`${btn} italic`} title="Italic" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('italic')}>I</button>
        <button type="button" className={`${btn} underline`} title="Underline" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('underline')}>U</button>
        <button type="button" className={`${btn} line-through`} title="Strikethrough" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('strikeThrough')}>S</button>
        {sep}
        <button type="button" className={btn} title="Heading 2" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('formatBlock', 'H2')}>H2</button>
        <button type="button" className={btn} title="Heading 3" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('formatBlock', 'H3')}>H3</button>
        <button type="button" className={btn} title="Paragraph" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('formatBlock', 'P')}>¶</button>
        {sep}
        <button type="button" className={btn} title="Bullet list" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('insertUnorderedList')}>• List</button>
        <button type="button" className={btn} title="Numbered list" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('insertOrderedList')}>1. List</button>
        {sep}
        <button type="button" className={btn} title="Align left" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('justifyLeft')}>⬅</button>
        <button type="button" className={btn} title="Align center" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('justifyCenter')}>⬌</button>
        <button type="button" className={btn} title="Align right" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('justifyRight')}>➡</button>
        {sep}
        <label className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 cursor-pointer" title="Text color">
          <span className="font-black text-xs border-b-4 border-red-500 leading-none pb-0.5">A</span>
          <input
            type="color"
            defaultValue="#dc2626"
            className="w-5 h-5 bg-transparent cursor-pointer"
            onChange={(e) => cmd('foreColor', e.target.value)}
          />
        </label>
        <button type="button" className={btn} title="Add link" onMouseDown={(e) => e.preventDefault()} onClick={addLink}>🔗 Link</button>
        <button type="button" className={btn} title="Remove link" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('unlink')}>Unlink</button>
        {sep}
        <button type="button" className={btn} title="Clear formatting" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('removeFormat')}>✕ Format</button>
        <button type="button" className={btn} title="Undo" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('undo')}>↩</button>
        <button type="button" className={btn} title="Redo" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('redo')}>↪</button>
        <button
          type="button"
          className={`${btn} ml-auto ${codeView ? 'bg-sky-600 text-white border-sky-500' : ''}`}
          title="Toggle HTML code view"
          onClick={() => setCodeView((v) => !v)}
        >
          {'</>'} Code
        </button>
      </div>

      {/* Writing area (white canvas, like the classic shop editors) */}
      {!codeView ? (
        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          onInput={emit}
          onBlur={emit}
          data-placeholder="Write the full product description here… select text and use the toolbar to format it."
          className="min-h-[320px] max-h-[560px] overflow-y-auto bg-white text-slate-800 text-sm leading-relaxed px-4 py-3 outline-none [&_h2]:text-lg [&_h2]:font-bold [&_h2]:mt-3 [&_h2]:mb-2 [&_h3]:text-base [&_h3]:font-bold [&_h3]:mt-3 [&_h3]:mb-1.5 [&_p]:mb-2.5 [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:mb-2.5 [&_ol]:list-decimal [&_ol]:pl-6 [&_ol]:mb-2.5 [&_a]:text-sky-700 [&_a]:underline empty:before:content-[attr(data-placeholder)] empty:before:text-slate-400"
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
          className="w-full bg-slate-950 text-emerald-300 font-mono text-xs leading-relaxed px-4 py-3 outline-none"
        />
      )}
    </div>
  );
}
