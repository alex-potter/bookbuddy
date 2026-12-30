'use client';

import { useBackToClose } from '@/lib/use-back-to-close';
import { useState, useEffect, useRef } from 'react';
import GeminiKeySetup from './GeminiKeySetup';
import { loadAiSettings, saveAiSettings, testConnection, diagnoseOllamaConnection, type AiSettings } from '@/lib/ai-client';
import type { ModelInfo, DownloadProgress } from '@/lib/llama-plugin';
import type { ModelEntry } from '@/lib/local-llm';
import ReadMoreSheet from './ReadMoreSheet';
import { VersionLine } from './UpdateNotice';
import { canUpdate } from '@/lib/app-update';
import { forgetLimits } from '@/lib/gemini-usage';
import { GEMINI_MODELS } from '@/lib/llm-requests';
import { OLLAMA_PREFERRED_CTX } from '@/lib/text-budget';
import InstallButton from '@/components/pwa/InstallButton';

const IS_MOBILE = process.env.NEXT_PUBLIC_MOBILE === 'true';

interface Props {
  onClose: () => void;
}

const OLLAMA_MODELS = ['qwen3.5:9b', 'qwen3.5:4b', 'gemma4:e4b', 'gemma4:12b', 'qwen2.5:14b', 'qwen2.5:7b'];
const ANTHROPIC_MODELS = [
  { id: 'claude-haiku-4-5-20251001', label: 'Haiku 4.5 (fast, cheap)' },
  { id: 'claude-sonnet-4-5-20251022', label: 'Sonnet 4.5 (smarter)' },
  { id: 'claude-opus-4-5-20251101', label: 'Opus 4.5 (best)' },
];

type TestState = 'idle' | 'testing' | 'ok' | 'error' | 'cors-error' | 'unreachable';

export default function SettingsModal({ onClose }: Props) {
  useBackToClose(onClose);
  const [settings, setSettings] = useState<AiSettings>(loadAiSettings);
  const [saved, setSaved] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [testState, setTestState] = useState<TestState>('idle');
  const [testMsg, setTestMsg] = useState('');
  const [guideOpen, setGuideOpen] = useState(false);
  const [detectedCtx, setDetectedCtx] = useState<number | null>(null);
  const [detectingCtx, setDetectingCtx] = useState(false);
  const [detectError, setDetectError] = useState(false);
  const detectDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [localModels, setLocalModels] = useState<ModelInfo[]>([]);
  const [availableModels, setAvailableModels] = useState<ModelEntry[]>([]);
  const [downloading, setDownloading] = useState<string | null>(null); // fileName
  const [downloadProgress, setDownloadProgress] = useState<DownloadProgress | null>(null);
  const [freeSpace, setFreeSpace] = useState<number | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  function set<K extends keyof AiSettings>(key: K, value: AiSettings[K]) {
    setSettings((prev) => ({ ...prev, [key]: value }));
    setSaved(false);
    setTestState('idle');
  }

  function handleSave() {
    saveAiSettings(settings);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  async function handleTest() {
    setTestState('testing');
    setTestMsg('');
    try {
      // Run Ollama-specific diagnostics first
      if (settings.provider === 'ollama' && settings.ollamaUrl) {
        const diag = await diagnoseOllamaConnection(settings.ollamaUrl);
        if (!diag.reachable) {
          setTestState('unreachable');
          setTestMsg(diag.hint ?? 'Cannot reach Ollama.');
          return;
        }
        if (!diag.corsOk) {
          setTestState('cors-error');
          setTestMsg(diag.hint ?? 'CORS blocked.');
          setGuideOpen(true);
          return;
        }
      }
      const reply = await testConnection(settings);
      setTestState('ok');
      setTestMsg(reply.slice(0, 80));
      // After successful connection, detect context window
      if (settings.provider === 'ollama') {
        detectContextLength();
      }
    } catch (err) {
      setTestState('error');
      setTestMsg(err instanceof Error ? err.message : 'Connection failed');
    }
  }

  async function detectContextLength(url?: string, model?: string) {
    const baseUrl = url ?? settings.ollamaUrl;
    const modelName = model ?? settings.model;
    if (!baseUrl || !modelName) return;
    setDetectingCtx(true);
    setDetectError(false);
    try {
      const { detectOllamaContextWindow } = await import('@/lib/ai-client');
      const detected = await detectOllamaContextWindow(baseUrl, modelName);
      if (detected) {
        setDetectedCtx(detected);
      } else {
        setDetectedCtx(null);
        setDetectError(true);
      }
    } catch {
      setDetectedCtx(null);
      setDetectError(true);
    } finally {
      setDetectingCtx(false);
    }
  }

  // Auto-detect context length when modal opens with Ollama selected
  useEffect(() => {
    if (settings.provider === 'ollama' && settings.ollamaUrl && settings.model && !detectedCtx) {
      detectContextLength();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (settings.provider !== 'local') return;
    let cancelled = false;
    (async () => {
      try {
        const { listModels, getFreeDiskSpace, AVAILABLE_MODELS } = await import('@/lib/local-llm');
        const models = await listModels();
        const space = await getFreeDiskSpace();
        if (!cancelled) {
          setLocalModels(models);
          setAvailableModels(AVAILABLE_MODELS);
          setFreeSpace(space);
        }
      } catch { /* plugin not available in web */ }
    })();
    return () => { cancelled = true; };
  }, [settings.provider]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70" onClick={onClose}>
      <div
        className="bg-paper-raised border border-border rounded-2xl w-full max-w-md p-6 space-y-5 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-ink text-base">AI Settings</h2>
          <button onClick={onClose} className="flex h-11 w-11 items-center justify-center text-ink-dim hover:text-ink transition-colors text-lg ">✕</button>
        </div>

        <InstallButton />

        {/* Provider toggle */}
        <div>
          <label className="block text-xs font-medium text-ink-dim mb-2">Provider</label>
          <div className={`grid gap-1 rounded-lg border border-border p-1 ${IS_MOBILE ? 'grid-cols-3' : 'grid-cols-2'}`}>
            {([
              { value: 'ollama' as const, label: 'Ollama (local)' },
              { value: 'anthropic' as const, label: 'Anthropic' },
              { value: 'gemini' as const, label: 'Gemini (free)' },
              { value: 'openai-compatible' as const, label: settings.openaiCompatibleName || 'OpenAI-compat' },
              ...(IS_MOBILE ? [{ value: 'local' as const, label: 'On-device (free)' }] : []),
            ] as const).map((opt) => (
              <button
                key={opt.value}
                onClick={() => set('provider', opt.value)}
                className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                  settings.provider === opt.value
                    ? 'bg-paper-dark text-ink'
                    : 'text-ink-dim hover:text-ink'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Ollama config */}
        {settings.provider === 'ollama' && (
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-ink-dim mb-1.5">Ollama Base URL</label>
              <input
                type="url"
                value={settings.ollamaUrl}
                onChange={(e) => set('ollamaUrl', e.target.value)}
                placeholder="http://localhost:11434/v1"
                className="w-full bg-paper border border-border rounded-lg px-3 py-2 text-sm text-ink focus:outline-none focus:border-rust"
              />
              <p className="mt-1 text-xs text-ink-dim">
                On mobile, use your PC&apos;s local IP. Requires <code className="text-ink-soft">OLLAMA_ORIGINS=*</code> — see setup guide below.
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-ink-dim mb-1.5">Model</label>
              <input
                type="text"
                value={settings.model}
                onChange={(e) => {
                  const val = e.target.value;
                  setSettings((prev) => ({ ...prev, model: val, ollamaContextLength: undefined }));
                  setSaved(false);
                  setTestState('idle');
                  setDetectedCtx(null);
                  if (detectDebounceRef.current) clearTimeout(detectDebounceRef.current);
                  detectDebounceRef.current = setTimeout(() => detectContextLength(undefined, val), 400);
                }}
                placeholder="qwen2.5:14b"
                className="w-full bg-paper border border-border rounded-lg px-3 py-2 text-sm text-ink focus:outline-none focus:border-rust"
              />
              <div className="flex flex-wrap gap-1.5 mt-2">
                {OLLAMA_MODELS.map((m) => (
                  <button
                    key={m}
                    onClick={() => {
                      setSettings((prev) => ({ ...prev, model: m, ollamaContextLength: undefined }));
                      setSaved(false);
                      setTestState('idle');
                      setDetectedCtx(null);
                      detectContextLength(undefined, m);
                    }}
                    className={`px-2 py-0.5 rounded text-[11px] font-mono border transition-colors ${settings.model === m ? 'border-rust/50 bg-rust/10 text-rust' : 'border-border text-ink-dim hover:border-ink-soft hover:text-ink-soft'}`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            {/* Context Length */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-medium text-ink-dim">Context Length (tokens)</label>
                {settings.ollamaContextLength && detectedCtx && settings.ollamaContextLength !== detectedCtx && (
                  <button
                    onClick={() => {
                      setSettings((prev) => ({ ...prev, ollamaContextLength: undefined }));
                      setSaved(false);
                    }}
                    className="text-[11px] text-rust hover:text-rust transition-colors"
                  >
                    Reset to default
                  </button>
                )}
              </div>
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min={4096}
                  max={131072}
                  step={1024}
                  value={settings.ollamaContextLength ?? detectedCtx ?? OLLAMA_PREFERRED_CTX}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    setSettings((prev) => ({ ...prev, ollamaContextLength: val }));
                    setSaved(false);
                  }}
                  className="flex-1 accent-rust"
                />
                <input
                  type="number"
                  min={4096}
                  max={131072}
                  step={1024}
                  value={settings.ollamaContextLength ?? detectedCtx ?? OLLAMA_PREFERRED_CTX}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    if (!isNaN(val) && val >= 4096) {
                      setSettings((prev) => ({ ...prev, ollamaContextLength: val }));
                      setSaved(false);
                    }
                  }}
                  className="w-24 bg-paper border border-border rounded-lg px-2 py-1.5 text-xs text-ink text-right font-mono focus:outline-none focus:border-rust"
                />
              </div>
              <p className="mt-1 text-[11px] text-ink-dim">
                {detectingCtx ? 'Checking model…' : `${detectError ? 'Could not check this model. ' : ''}Default: ${(detectedCtx ?? OLLAMA_PREFERRED_CTX).toLocaleString()}. Lower it if you run out of memory; higher values split chapters less.`}
                {settings.ollamaContextLength && detectedCtx && settings.ollamaContextLength !== detectedCtx && (
                  <span className="ml-1 text-rust/70">(overridden)</span>
                )}
              </p>
            </div>

            {/* Ollama Setup Guide */}
            <div className="rounded-lg border border-border overflow-hidden">
              <button
                type="button"
                onClick={() => setGuideOpen(!guideOpen)}
                className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium text-ink-soft hover:text-ink transition-colors"
              >
                <span>Ollama Setup Guide</span>
                <span className="text-[11px]">{guideOpen ? '▲' : '▼'}</span>
              </button>
              {guideOpen && (
                <div className="px-3 pb-3 space-y-2 text-xs text-ink-soft">
                  <p>Ollama must allow cross-origin requests by setting <code className="text-ink-soft">OLLAMA_ORIGINS=*</code>. Since Ollama typically runs as a background service, set this as a persistent environment variable:</p>

                  <div className="space-y-1.5">
                    <p className="font-medium text-ink">Windows:</p>
                    <p>Set via Settings &gt; System &gt; Environment Variables, or run:</p>
                    <pre className="bg-paper rounded px-2 py-1.5 font-mono text-[11px] overflow-x-auto">setx OLLAMA_ORIGINS &quot;*&quot;</pre>
                    <p>Then quit Ollama from the system tray and reopen it.</p>

                    <p className="font-medium text-ink">macOS:</p>
                    <pre className="bg-paper rounded px-2 py-1.5 font-mono text-[11px] overflow-x-auto">launchctl setenv OLLAMA_ORIGINS &quot;*&quot;</pre>
                    <p>Then quit and reopen Ollama from the menu bar.</p>

                    <p className="font-medium text-ink">Linux (systemd):</p>
                    <pre className="bg-paper rounded px-2 py-1.5 font-mono text-[11px] overflow-x-auto whitespace-pre-wrap">{`sudo systemctl edit ollama\n# Add under [Service]:\n# Environment="OLLAMA_ORIGINS=*"\nsudo systemctl restart ollama`}</pre>

                    <p className="font-medium text-ink">Docker:</p>
                    <pre className="bg-paper rounded px-2 py-1.5 font-mono text-[11px] overflow-x-auto">docker run -e OLLAMA_ORIGINS=* -p 11434:11434 ollama/ollama</pre>
                  </div>

                  <details className="mt-1">
                    <summary className="cursor-pointer text-ink-dim hover:text-ink transition-colors">Manual terminal option</summary>
                    <div className="mt-1.5 space-y-1.5 pl-2 border-l-2 border-border">
                      <p>If you prefer to run Ollama manually, stop the background service first, then:</p>
                      <p className="font-medium text-ink">macOS / Linux:</p>
                      <pre className="bg-paper rounded px-2 py-1.5 font-mono text-[11px] overflow-x-auto">OLLAMA_ORIGINS=* ollama serve</pre>
                      <p className="font-medium text-ink">Windows (PowerShell):</p>
                      <pre className="bg-paper rounded px-2 py-1.5 font-mono text-[11px] overflow-x-auto">$env:OLLAMA_ORIGINS=&quot;*&quot;; ollama serve</pre>
                    </div>
                  </details>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Anthropic config */}
        {settings.provider === 'anthropic' && (
          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-medium text-ink-dim">Anthropic API Key</label>
                <a
                  href="https://console.anthropic.com/settings/keys"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[11px] text-rust hover:text-rust transition-colors"
                >
                  Get a key →
                </a>
              </div>
              <input
                type="password"
                value={settings.anthropicKey}
                onChange={(e) => set('anthropicKey', e.target.value)}
                placeholder="sk-ant-…"
                className="w-full bg-paper border border-border rounded-lg px-3 py-2 text-sm text-ink focus:outline-none focus:border-rust"
              />
              <p className="mt-1 text-xs text-ink-dim">Stored on this device only — never sent to our servers.</p>
            </div>

            <div>
              <label className="block text-xs font-medium text-ink-dim mb-1.5">Model</label>
              <div className="space-y-1.5">
                {ANTHROPIC_MODELS.map((m) => (
                  <button
                    key={m.id}
                    onClick={() => set('model', m.id)}
                    className={`w-full text-left px-3 py-2 rounded-lg border text-sm transition-colors ${settings.model === m.id ? 'border-rust/50 bg-rust/10 text-rust' : 'border-border text-ink-soft hover:border-ink-soft'}`}
                  >
                    <span className="font-mono text-xs">{m.id.split('-').slice(0, 3).join('-')}</span>
                    <span className="ml-2 text-xs text-ink-dim">{m.label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Gemini config */}
        {settings.provider === 'gemini' && (
          <div className="space-y-3">
            <div>
              <p className="text-xs font-medium text-ink-dim mb-1.5">
                {settings.geminiKey ? 'API key: saved. Follow the steps again to replace it.' : 'API key'}
              </p>
              <GeminiKeySetup onKey={(key) => { forgetLimits(); set('geminiKey', key); saveAiSettings({ ...settings, geminiKey: key }); }} />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-dim mb-1.5">Model</label>
              <select
                value={settings.model}
                onChange={(e) => set('model', e.target.value)}
                className="w-full bg-paper border border-border rounded-lg px-3 py-2 text-sm text-ink focus:outline-none focus:border-rust"
              >
                {GEMINI_MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            </div>
            <p className="text-[11px] text-ink-dim">
              Free tier — no credit card required. Google may use free-tier content to improve its products. Your key is stored on this device only.
            </p>
            {settings.geminiKey && <button onClick={() => setShowMore(true)} className="min-h-11 w-full rounded-lg border border-border text-sm text-ink">Read more in a day</button>}
            {showMore && <ReadMoreSheet onClose={() => setShowMore(false)} onReady={() => setShowMore(false)} />}
          </div>
        )}

        {/* OpenAI-compatible config */}
        {settings.provider === 'openai-compatible' && (
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-ink-dim mb-1.5">Provider Name</label>
              <input
                type="text"
                value={settings.openaiCompatibleName}
                onChange={(e) => set('openaiCompatibleName', e.target.value)}
                placeholder="e.g. Groq, OpenRouter"
                className="w-full bg-paper border border-border rounded-lg px-3 py-2 text-sm text-ink focus:outline-none focus:border-rust"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              <span className="text-[11px] text-ink-dim self-center">Quick setup:</span>
              {[
                { name: 'Groq', url: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile' },
                { name: 'OpenRouter', url: 'https://openrouter.ai/api/v1', model: 'meta-llama/llama-3.3-70b-instruct:free' },
                { name: 'Cerebras', url: 'https://api.cerebras.ai/v1', model: 'llama-3.3-70b' },
              ].map((preset) => (
                <button
                  key={preset.name}
                  onClick={() => {
                    set('openaiCompatibleName', preset.name);
                    set('openaiCompatibleUrl', preset.url);
                    set('model', preset.model);
                  }}
                  className="px-2 py-0.5 text-[11px] rounded-full border border-border text-ink-soft hover:bg-paper transition-colors"
                >
                  {preset.name}
                </button>
              ))}
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-dim mb-1.5">Base URL</label>
              <input
                type="url"
                value={settings.openaiCompatibleUrl}
                onChange={(e) => set('openaiCompatibleUrl', e.target.value)}
                placeholder="https://api.groq.com/openai/v1"
                className="w-full bg-paper border border-border rounded-lg px-3 py-2 text-sm text-ink focus:outline-none focus:border-rust"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-dim mb-1.5">API Key</label>
              <input
                type="password"
                value={settings.openaiCompatibleKey}
                onChange={(e) => set('openaiCompatibleKey', e.target.value)}
                placeholder="sk-... or gsk-..."
                className="w-full bg-paper border border-border rounded-lg px-3 py-2 text-sm text-ink focus:outline-none focus:border-rust"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-dim mb-1.5">Model</label>
              <input
                type="text"
                value={settings.model}
                onChange={(e) => set('model', e.target.value)}
                placeholder="llama-3.3-70b-versatile"
                className="w-full bg-paper border border-border rounded-lg px-3 py-2 text-sm text-ink focus:outline-none focus:border-rust"
              />
            </div>
          </div>
        )}

        {/* Local (on-device) config */}
        {settings.provider === 'local' && (
          <div className="space-y-3">
            {freeSpace !== null && (
              <p className="text-[11px] text-ink-dim">
                Free space: {freeSpace > 1024 * 1024 * 1024
                  ? `${(freeSpace / (1024 * 1024 * 1024)).toFixed(1)} GB`
                  : `${(freeSpace / (1024 * 1024)).toFixed(0)} MB`}
              </p>
            )}

            <div className="space-y-2">
              {availableModels.map((entry) => {
                const installed = localModels.find((m) => m.fileName === entry.fileName);
                const isDownloading = downloading === entry.fileName;
                const isSelected = settings.localModel === entry.fileName;

                return (
                  <div
                    key={entry.id}
                    className={`rounded-lg border p-3 transition-colors ${
                      isSelected
                        ? 'border-rust/50 bg-rust/10'
                        : 'border-border'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-ink">{entry.name}</p>
                        <p className="text-[11px] text-ink-dim">
                          {entry.sizeLabel} · {entry.description}
                        </p>
                      </div>
                      <div className="flex gap-1.5 flex-shrink-0">
                        {installed ? (
                          <>
                            {!isSelected && (
                              <button
                                onClick={() => set('localModel', entry.fileName)}
                                className="px-2 py-1 text-[11px] rounded border border-border text-ink-soft hover:border-rust/50 hover:text-rust transition-colors"
                              >
                                Select
                              </button>
                            )}
                            {isSelected && (
                              <span className="px-2 py-1 text-[11px] text-rust">Active</span>
                            )}
                            <button
                              onClick={async () => {
                                setLocalError(null);
                                try {
                                  const { deleteModel } = await import('@/lib/local-llm');
                                  await deleteModel(entry.fileName);
                                  setLocalModels((m) => m.filter((x) => x.fileName !== entry.fileName));
                                  if (settings.localModel === entry.fileName) set('localModel', undefined as unknown as string);
                                } catch (e) {
                                  setLocalError(e instanceof Error ? e.message : 'Delete failed');
                                }
                              }}
                              className="px-2 py-1 text-[11px] rounded border border-danger/40 text-danger hover:bg-danger/10 transition-colors"
                            >
                              Delete
                            </button>
                          </>
                        ) : isDownloading ? (
                          <button
                            onClick={async () => {
                              const { cancelDownload } = await import('@/lib/local-llm');
                              await cancelDownload();
                              setDownloading(null);
                              setDownloadProgress(null);
                            }}
                            className="px-2 py-1 text-[11px] rounded border border-danger/40 text-danger hover:bg-danger/10 transition-colors"
                          >
                            Cancel
                          </button>
                        ) : (
                          <button
                            onClick={async () => {
                              setLocalError(null);
                              if (freeSpace !== null && freeSpace < entry.sizeBytes * 1.1) {
                                setLocalError(`Not enough space. Need ${entry.sizeLabel}, have ${(freeSpace / (1024 * 1024 * 1024)).toFixed(1)} GB free.`);
                                return;
                              }
                              setDownloading(entry.fileName);
                              setDownloadProgress({ bytesDownloaded: 0, totalBytes: entry.sizeBytes });
                              try {
                                const { downloadModel } = await import('@/lib/local-llm');
                                await downloadModel(entry, (p) => setDownloadProgress(p));
                                const { listModels, getFreeDiskSpace } = await import('@/lib/local-llm');
                                setLocalModels(await listModels());
                                setFreeSpace(await getFreeDiskSpace());
                                // Auto-select if first model
                                if (!settings.localModel) set('localModel', entry.fileName);
                              } catch (e) {
                                setLocalError(e instanceof Error ? e.message : 'Download failed');
                              } finally {
                                setDownloading(null);
                                setDownloadProgress(null);
                              }
                            }}
                            className="px-2 py-1 text-[11px] rounded border border-border text-ink-soft hover:border-rust/50 hover:text-rust transition-colors"
                          >
                            Download
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Download progress bar */}
                    {isDownloading && downloadProgress && (
                      <div className="mt-2">
                        <div className="h-1.5 rounded-full bg-paper-dark overflow-hidden">
                          <div
                            className="h-full rounded-full bg-rust transition-all duration-300"
                            style={{ width: `${Math.round((downloadProgress.bytesDownloaded / downloadProgress.totalBytes) * 100)}%` }}
                          />
                        </div>
                        <p className="text-[11px] text-ink-dim mt-1">
                          {(downloadProgress.bytesDownloaded / (1024 * 1024)).toFixed(0)} / {(downloadProgress.totalBytes / (1024 * 1024)).toFixed(0)} MB
                          ({Math.round((downloadProgress.bytesDownloaded / downloadProgress.totalBytes) * 100)}%)
                        </p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {localError && (
              <p className="text-xs text-danger text-center">{localError}</p>
            )}

            <p className="text-[11px] text-ink-dim text-center">
              Chat only — book analysis requires a cloud provider.
              <br />Models run entirely on your device. No data is sent anywhere.
            </p>
          </div>
        )}

        {/* Test connection */}
        {settings.provider !== 'local' && (
        <div>
          <button
            onClick={handleTest}
            disabled={testState === 'testing'}
            className="w-full py-2 rounded-lg text-sm font-medium border border-border text-ink-soft hover:border-ink-soft hover:text-ink transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {testState === 'testing' ? 'Testing…' : 'Test connection'}
          </button>
          {testState === 'ok' && (
            <p className="mt-1.5 text-xs text-ok text-center">✓ Connected — model replied: &ldquo;{testMsg}&rdquo;</p>
          )}
          {testState === 'cors-error' && (
            <div className="mt-1.5 text-center space-y-1">
              <p className="text-xs text-danger">✗ {testMsg}</p>
              {!guideOpen && (
                <button
                  onClick={() => setGuideOpen(true)}
                  className="text-[11px] text-rust hover:text-rust transition-colors"
                >
                  Show setup guide ↑
                </button>
              )}
            </div>
          )}
          {testState === 'unreachable' && (
            <p className="mt-1.5 text-xs text-danger text-center">✗ {testMsg}</p>
          )}
          {testState === 'error' && (
            <p className="mt-1.5 text-xs text-danger text-center">✗ {testMsg}</p>
          )}
        </div>
        )}

        {settings.provider !== 'local' && (
          <label className="flex items-start gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.verifyFacts ?? false}
              onChange={(e) => set('verifyFacts', e.target.checked)}
              className="mt-0.5 accent-rust"
            />
            <span className="text-xs text-ink-soft">
              Check facts against the text (experimental)
              <span className="block text-[11px] text-ink-dim">Looks for a quote behind each location, death and nickname. Slower, uses more of a free quota, and may not improve results yet.</span>
            </span>
          </label>
        )}

        <button
          onClick={handleSave}
          className="w-full py-2.5 rounded-lg text-sm font-semibold bg-rust text-white hover:bg-rust/90 transition-colors"
        >
          {saved ? 'Saved ✓' : 'Save Settings'}
        </button>
        <VersionLine native={canUpdate()} />
      </div>
    </div>
  );
}
