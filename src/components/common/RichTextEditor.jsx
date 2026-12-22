import { useRef, useEffect, useState } from 'react';
import {
  Bold,
  Italic,
  Underline,
  AlignLeft,
  AlignCenter,
  AlignRight,
  List,
  ListOrdered,
  RemoveFormatting,
  Link as LinkIcon
} from 'lucide-react';
import { sanitizeTaskHtml } from '../../utils/taskHtmlUtils';

/**
 * HubSpot-style compact Rich Text Editor for Task notes (`hs_task_body`).
 */
export default function RichTextEditor({ value = '', onChange, placeholder = 'Add task notes...' }) {
  const editorRef = useRef(null);
  const lastHtmlRef = useRef('');
  const [fontSize, setFontSize] = useState('3');
  const [textColor, setTextColor] = useState('#1e293b');

  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    const clean = sanitizeTaskHtml(value || '');
    if (clean !== lastHtmlRef.current && el.innerHTML !== clean) {
      el.innerHTML = clean;
      lastHtmlRef.current = clean;
    }
  }, [value]);

  const emitChange = () => {
    const el = editorRef.current;
    if (!el) return;
    const clean = sanitizeTaskHtml(el.innerHTML);
    lastHtmlRef.current = clean;
    const plain = (el.textContent || '').trim();
    onChange(plain || /<img|<a|<ul|<ol/i.test(clean) ? clean : '');
  };

  const exec = (cmd, arg = null) => {
    editorRef.current?.focus();
    try {
      document.execCommand(cmd, false, arg);
    } catch {
      // Ignore unsupported browser commands
    }
    emitChange();
  };

  const handleLink = () => {
    const url = window.prompt('Enter URL (https://...)');
    if (url && /^https?:\/\//i.test(url.trim())) {
      exec('createLink', url.trim());
    }
  };

  return (
    <div className="border border-slate-300 rounded-xl bg-white overflow-hidden focus-within:ring-2 focus-within:ring-[#00A389]/20 focus-within:border-[#00A389] transition-all">
      {/* Formatting Toolbar */}
      <div className="flex flex-wrap items-center gap-1 px-2.5 py-2 bg-slate-50 border-b border-slate-200 text-slate-700">
        <select
          aria-label="Font family"
          defaultValue="sans-serif"
          onChange={(e) => exec('fontName', e.target.value)}
          className="px-2 py-1 text-xs font-semibold bg-white border border-slate-200 rounded-lg cursor-pointer focus:outline-none"
        >
          <option value="sans-serif">Sans Serif</option>
          <option value="serif">Serif</option>
          <option value="monospace">Monospace</option>
        </select>

        <select
          aria-label="Font size"
          value={fontSize}
          onChange={(e) => {
            setFontSize(e.target.value);
            exec('fontSize', e.target.value);
          }}
          className="px-2 py-1 text-xs font-semibold bg-white border border-slate-200 rounded-lg cursor-pointer focus:outline-none"
        >
          <option value="2">11</option>
          <option value="3">13</option>
          <option value="4">16</option>
          <option value="5">18</option>
        </select>

        <div className="w-px h-4 bg-slate-200 mx-0.5" />

        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => exec('bold')}
          title="Bold"
          className="p-1.5 rounded-lg hover:bg-slate-200/70 cursor-pointer"
        >
          <Bold className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => exec('italic')}
          title="Italic"
          className="p-1.5 rounded-lg hover:bg-slate-200/70 cursor-pointer"
        >
          <Italic className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => exec('underline')}
          title="Underline"
          className="p-1.5 rounded-lg hover:bg-slate-200/70 cursor-pointer"
        >
          <Underline className="w-3.5 h-3.5" />
        </button>

        <label
          title="Text color"
          className="p-1 rounded-lg hover:bg-slate-200/70 cursor-pointer inline-flex items-center gap-0.5"
        >
          <span className="text-xs font-extrabold px-0.5" style={{ color: textColor }}>A</span>
          <input
            type="color"
            value={textColor}
            onChange={(e) => {
              setTextColor(e.target.value);
              exec('foreColor', e.target.value);
            }}
            className="w-3.5 h-3.5 p-0 border-0 bg-transparent cursor-pointer"
          />
        </label>

        <div className="w-px h-4 bg-slate-200 mx-0.5" />

        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => exec('justifyLeft')}
          title="Align left"
          className="p-1.5 rounded-lg hover:bg-slate-200/70 cursor-pointer"
        >
          <AlignLeft className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => exec('justifyCenter')}
          title="Align center"
          className="p-1.5 rounded-lg hover:bg-slate-200/70 cursor-pointer"
        >
          <AlignCenter className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => exec('justifyRight')}
          title="Align right"
          className="p-1.5 rounded-lg hover:bg-slate-200/70 cursor-pointer"
        >
          <AlignRight className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-4 bg-slate-200 mx-0.5" />

        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => exec('insertUnorderedList')}
          title="Bullet list"
          className="p-1.5 rounded-lg hover:bg-slate-200/70 cursor-pointer"
        >
          <List className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => exec('insertOrderedList')}
          title="Numbered list"
          className="p-1.5 rounded-lg hover:bg-slate-200/70 cursor-pointer"
        >
          <ListOrdered className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => exec('removeFormat')}
          title="Clear formatting"
          className="p-1.5 rounded-lg hover:bg-slate-200/70 cursor-pointer"
        >
          <RemoveFormatting className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleLink}
          title="Insert link"
          className="p-1.5 rounded-lg hover:bg-slate-200/70 cursor-pointer"
        >
          <LinkIcon className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Editable Content Area */}
      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        onInput={emitChange}
        onBlur={emitChange}
        data-placeholder={placeholder}
        className="min-h-[140px] max-h-[260px] overflow-y-auto px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 focus:outline-none [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_a]:text-[#0091ae] [&_a]:underline empty:before:content-[attr(data-placeholder)] empty:before:text-slate-400"
      />
    </div>
  );
}
