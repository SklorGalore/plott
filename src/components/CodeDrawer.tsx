import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  Upload,
  X,
} from 'lucide-react';
import { downloadTextFile } from '@/core/export';
import {
  exportToJson,
  exportToYaml,
  parseFromJson,
  parseFromYaml,
  parseProjectAuto,
} from '@/core/serialization';
import { THEME_TOKENS } from '@/core/themes';
import { useGanttStore } from '@/store/useGanttStore';

const LARGE_PROJECT_CODE_THRESHOLD = 500;

export function CodeDrawer() {
  const { project, itemCount, drawer, setDrawer, setProject } = useGanttStore();
  const isDark = project.settings.theme === 'dark';
  const theme = THEME_TOKENS[project.settings.theme];
  const isLargeProject = itemCount > LARGE_PROJECT_CODE_THRESHOLD;

  const [format, setFormat] = useState<'yaml' | 'json'>('yaml');
  const [source, setSource] = useState('');
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const wasOpenRef = useRef(false);

  // When opening on a large project (> 500 items), default to JSON (much faster than YAML)
  useEffect(() => {
    if (drawer === 'code' && !wasOpenRef.current) {
      wasOpenRef.current = true;
      if (isLargeProject && format === 'yaml') {
        setFormat('json');
      }
    } else if (drawer !== 'code') {
      wasOpenRef.current = false;
    }
  }, [drawer, isLargeProject, format]);

  // Re-sync code text from visual project when not actively editing invalid syntax
  useEffect(() => {
    if (drawer !== 'code') return;
    if (!dirty) {
      setSource(format === 'yaml' ? exportToYaml(project) : exportToJson(project));
      setError(null);
    }
  }, [drawer, format, project, dirty]);

  if (drawer !== 'code') return null;

  const handleFormatSwitch = (nextFmt: 'yaml' | 'json') => {
    setFormat(nextFmt);
    setDirty(false);
    setError(null);
    setSource(nextFmt === 'yaml' ? exportToYaml(project) : exportToJson(project));
  };

  const applySource = (val: string) => {
    const result = format === 'yaml' ? parseFromYaml(val) : parseFromJson(val);
    if (result.ok) {
      setError(null);
      setDirty(false);
      setProject(result.project, true);
    } else {
      setError(result.error);
    }
  };

  const handleTextChange = (val: string) => {
    setSource(val);
    setDirty(true);
    // For large projects, avoid blocking the main thread on every keystroke; user clicks Apply
    if (isLargeProject) return;
    const result = format === 'yaml' ? parseFromYaml(val) : parseFromJson(val);
    if (result.ok) {
      setError(null);
      setProject(result.project, true);
    } else {
      setError(result.error);
    }
  };

  const handleCopy = async () => {
    await navigator.clipboard.writeText(source);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = () => {
    const slug =
      project.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'gantt-project';
    if (format === 'yaml') {
      downloadTextFile(exportToYaml(project), `${slug}.yaml`, 'text/yaml;charset=utf-8');
    } else {
      downloadTextFile(exportToJson(project), `${slug}.json`, 'application/json;charset=utf-8');
    }
  };

  const handleFileImport = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    const res = parseProjectAuto(text, file.name);
    if (res.ok) {
      setProject(res.project, true);
      setDirty(false);
      setError(null);
      if (file.name.toLowerCase().endsWith('.json')) setFormat('json');
      else setFormat('yaml');
    } else {
      setError(`Import failed: ${res.error}`);
    }
  };

  return (
    <div
      className="fixed inset-y-14 right-0 w-full max-w-xl border-l shadow-2xl z-40 flex flex-col"
      style={{
        backgroundColor: theme.sidebarBg,
        borderColor: theme.divider,
        color: theme.textPrimary,
      }}
    >
      {/* Header */}
      <div
        className="h-12 px-4 border-b flex items-center justify-between gap-2 shrink-0"
        style={{
          backgroundColor: theme.headerBg,
          borderColor: theme.divider,
        }}
      >
        <div className="flex items-center gap-2">
          <div
            className={`inline-flex items-center p-0.5 rounded-lg border ${
              isDark ? 'bg-[#090B0E] border-[#252D3C]' : 'bg-zinc-100 border-zinc-200'
            }`}
          >
            {(['yaml', 'json'] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => handleFormatSwitch(fmt)}
                className={`px-2.5 py-1 text-[11px] font-semibold uppercase rounded-md cursor-pointer transition-colors ${
                  format === fmt
                    ? isDark
                      ? 'bg-[#1D2432] text-white'
                      : 'bg-white text-zinc-900 shadow-xs'
                    : isDark
                      ? 'text-zinc-400 hover:text-zinc-200'
                      : 'text-zinc-500 hover:text-zinc-900'
                }`}
              >
                {fmt}
              </button>
            ))}
          </div>

          {isLargeProject && dirty ? (
            <button
              type="button"
              onClick={() => applySource(source)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer"
            >
              <Check className="w-3 h-3" />
              Apply changes
            </button>
          ) : !error ? (
            <span className="inline-flex items-center gap-1 text-[11px] text-emerald-500 font-medium">
              <Check className="w-3.5 h-3.5" />
              {isLargeProject ? 'Manual apply mode' : 'Live synced'}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] text-rose-500 font-medium">
              <AlertCircle className="w-3.5 h-3.5" />
              Validation issue
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          <input
            ref={fileInputRef}
            type="file"
            accept=".yaml,.yml,.json,text/yaml,application/json"
            className="hidden"
            onChange={(e) => {
              void handleFileImport(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium cursor-pointer ${
              isDark ? 'hover:bg-white/10 text-zinc-300' : 'hover:bg-zinc-200/70 text-zinc-700'
            }`}
            title="Import .yaml or .json file"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import</span>
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium cursor-pointer ${
              isDark ? 'hover:bg-white/10 text-zinc-300' : 'hover:bg-zinc-200/70 text-zinc-700'
            }`}
            title={`Download .${format}`}
          >
            <Download className="w-3.5 h-3.5" />
            <span>Save</span>
          </button>
          <button
            type="button"
            onClick={() => void handleCopy()}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium cursor-pointer ${
              isDark ? 'hover:bg-white/10 text-zinc-300' : 'hover:bg-zinc-200/70 text-zinc-700'
            }`}
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setDirty(false);
              setDrawer('none');
            }}
            className={`p-1 rounded-md cursor-pointer ml-1 ${
              isDark ? 'hover:bg-white/10 text-zinc-400' : 'hover:bg-zinc-200/70 text-zinc-500'
            }`}
            aria-label="Close code drawer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Inline error banner */}
      {error && (
        <div
          className={`px-4 py-2 text-xs border-b flex items-start gap-2 ${
            isDark
              ? 'bg-rose-950/50 border-rose-500/30 text-rose-200'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
          <span className="font-mono-code text-[11px] leading-relaxed break-words">
            {error}
          </span>
        </div>
      )}

      {/* Code editor */}
      <textarea
        value={source}
        onChange={(e) => handleTextChange(e.target.value)}
        onBlur={() => {
          if (!error && !isLargeProject) setDirty(false);
        }}
        spellCheck={false}
        className={`flex-1 w-full p-4 font-mono-code text-xs leading-relaxed resize-none focus:outline-none ${
          isDark ? 'bg-[#090B0E] text-zinc-200' : 'bg-[#FAFBFD] text-zinc-800'
        }`}
      />
    </div>
  );
}
