'use client';

import { shortTitle } from '@/lib/normalize-title';
import { useBackToClose } from '@/lib/use-back-to-close';
import { useEffect, useRef, useState } from 'react';
import type { AnalysisResult, Snapshot } from '@/types';
import { buildChatSystemPrompt, buildCompactChatSystemPrompt } from '@/lib/chat-context';

const IS_MOBILE = process.env.NEXT_PUBLIC_MOBILE === 'true';

interface Props {
  bookTitle: string;
  bookAuthor: string;
  lastAnalyzedIndex: number;
  currentChapterTitle: string;
  totalChapters: number;
  result: AnalysisResult;
  snapshots: Snapshot[];
  chapterTitles: string[];
  onClose: () => void;
}

interface Message {
  role: 'user' | 'assistant';
  content: string;
}

async function sendChat(
  systemPrompt: string,
  messages: Message[],
): Promise<string> {
  const { loadAiSettings, chatWithBook } = await import('@/lib/ai-client');
  return chatWithBook(systemPrompt, messages, loadAiSettings());
}

const SUGGESTIONS = [
  'I dozed off. What happened in the last chapter?',
  'Remind me of the whole story so far',
  'Who is everyone, and how do they know each other?',
  'What is still unresolved?',
];

export default function ChatPanel({
  bookTitle, bookAuthor, lastAnalyzedIndex, currentChapterTitle,
  totalChapters, result, snapshots, chapterTitles, onClose,
}: Props) {
  useBackToClose(onClose);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isLocalProvider, setIsLocalProvider] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (IS_MOBILE) {
      import('@/lib/ai-client').then(({ loadAiSettings }) => {
        setIsLocalProvider(loadAiSettings().provider === 'local');
      });
    }
  }, []);

  const systemPrompt = (isLocalProvider ? buildCompactChatSystemPrompt : buildChatSystemPrompt)(
    bookTitle, bookAuthor, lastAnalyzedIndex, currentChapterTitle,
    totalChapters, result, snapshots, chapterTitles,
  );

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  useEffect(() => {
    return () => {
      if (isLocalProvider) {
        import('@/lib/local-llm').then(({ unloadModel }) => {
          unloadModel().catch(() => {});
        });
      }
    };
  }, [isLocalProvider]);

  async function handleSend(text?: string) {
    const content = (text ?? input).trim();
    if (!content || loading) return;
    setInput('');
    setError(null);
    const next: Message[] = [...messages, { role: 'user', content }];
    setMessages(next);
    setLoading(true);
    try {
      const reply = await sendChat(systemPrompt, next);
      setMessages((m) => [...m, { role: 'assistant', content: reply }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/60 sm:flex-row sm:items-stretch" onClick={onClose}>
      {/* Backdrop */}
      <div className="hidden sm:block flex-1" />

      {/* Panel */}
      <div
        className="flex flex-col bg-paper-raised border-t sm:border-t-0 sm:border-l border-border h-[85dvh] pb-[env(safe-area-inset-bottom)] w-full rounded-t-2xl shadow-2xl sm:h-full sm:w-96 sm:rounded-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border flex-shrink-0">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-ink truncate">Ask about your book</p>
            <p className="text-xs text-ink-dim truncate">
              {isLocalProvider ? 'On-device AI · ' : 'Spoiler-free · '}knows the story up to “{shortTitle(currentChapterTitle)}”
            </p>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            {messages.length > 0 && (
              <button
                onClick={() => setMessages([])}
                className="min-h-11 px-2 text-xs text-ink-soft"
              >
                Clear
              </button>
            )}
            <button
              onClick={onClose}
              className="flex h-11 w-11 items-center justify-center text-ink-dim hover:text-ink transition-colors text-lg "
            >
              ✕
            </button>
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
          {messages.length === 0 && (
            <div className="space-y-4">
              <p className="text-xs text-ink-dim text-center">
                Ask anything about what you&apos;ve read — no spoilers.
              </p>
              <div className="space-y-2">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    onClick={() => handleSend(s)}
                    className="w-full text-left min-h-11 px-3 py-2 text-sm text-ink-soft bg-paper hover:bg-paper-dark border border-border rounded-lg transition-colors"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg, i) => (
            <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm leading-relaxed whitespace-pre-wrap ${
                  msg.role === 'user'
                    ? 'bg-rust text-white rounded-br-sm'
                    : 'bg-paper text-ink rounded-bl-sm'
                }`}
              >
                {msg.content}
              </div>
            </div>
          ))}

          {loading && (
            <div className="flex justify-start">
              <div className="bg-paper rounded-2xl rounded-bl-sm px-4 py-3">
                {isLocalProvider && messages.length <= 1 && (
                  <p className="text-[11px] text-ink-dim mb-1">Loading AI model...</p>
                )}
                <div className="flex gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-ink-dim animate-bounce [animation-delay:0ms]" />
                  <span className="w-1.5 h-1.5 rounded-full bg-ink-dim animate-bounce [animation-delay:150ms]" />
                  <span className="w-1.5 h-1.5 rounded-full bg-ink-dim animate-bounce [animation-delay:300ms]" />
                </div>
              </div>
            </div>
          )}

          {error && (
            <p className="text-xs text-danger text-center px-2">{error}</p>
          )}

          <div ref={bottomRef} />
        </div>

        {/* Input */}
        <div className="flex-shrink-0 border-t border-border px-3 py-3">
          <div className="flex items-end gap-2">
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ask about characters, plot, locations…"
              rows={1}
              className="flex-1 resize-none bg-paper border border-border rounded-xl px-3 py-2.5 text-base text-ink placeholder-ink-dim focus:outline-none focus:border-rust max-h-32 overflow-y-auto"
              style={{ fieldSizing: 'content' } as React.CSSProperties}
            />
            <button
              onClick={() => handleSend()}
              aria-label="Send"
              disabled={!input.trim() || loading}
              className="flex-shrink-0 h-11 w-11 rounded-xl bg-rust hover:bg-rust/90 disabled:opacity-40 disabled:cursor-not-allowed text-white flex items-center justify-center transition-colors"
            >
              <span aria-hidden>↑</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
