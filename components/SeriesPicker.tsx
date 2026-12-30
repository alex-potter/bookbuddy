'use client';

interface SavedBook {
  title: string;
  author: string;
  lastAnalyzedIndex: number;
  hasContainer?: boolean;
}

interface Props {
  newBookTitle: string;
  newBookAuthor: string;
  savedBooks: SavedBook[];
  onAppendToSeries?: (title: string, author: string) => void;
  onContinueFrom: (title: string, author: string) => void;
  onStartFresh: () => void;
}

export default function SeriesPicker({
  newBookTitle,
  newBookAuthor,
  savedBooks,
  onAppendToSeries,
  onContinueFrom,
  onStartFresh,
}: Props) {
  const appendableBooks = savedBooks.filter((b) => b.hasContainer);
  const continueBooks = savedBooks.filter((b) => !b.hasContainer || !onAppendToSeries);
  return (
    <div className="fixed inset-0 bg-black/20 dark:bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-paper-raised border border-border rounded-2xl max-w-md w-full p-6">
        <div className="mb-5">
          <p className="text-xs font-medium text-ink-soft mb-1">New book loaded</p>
          <h2 className="font-bold text-ink text-lg leading-snug">{newBookTitle}</h2>
          <p className="text-sm text-ink-soft mt-0.5">{newBookAuthor}</p>
          <p className="mt-3 text-sm text-ink-soft">
            Continue a series? Carry your character roster forward from a previous book.
          </p>
        </div>

        {onAppendToSeries && appendableBooks.length > 0 && (
          <div className="mb-4">
            <p className="text-xs font-medium text-ink-soft mb-2">
              Add to existing series
            </p>
            <div className="space-y-2">
              {appendableBooks.map((book) => (
                <button
                  key={`append-${book.title}::${book.author}`}
                  onClick={() => onAppendToSeries(book.title, book.author)}
                  className="w-full text-left px-4 py-3 rounded-xl border border-rust/30 hover:border-rust/50 hover:bg-rust/5 transition-colors group"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium text-ink text-sm truncate">{book.title}</p>
                      <p className="text-xs text-ink-soft truncate">{book.author}</p>
                    </div>
                    <span className="flex-shrink-0 text-xs text-rust font-medium opacity-0 group-hover:opacity-100 transition-opacity">
                      Append &rarr;
                    </span>
                  </div>
                  <p className="text-xs text-ink-soft mt-1">
                    {book.lastAnalyzedIndex + 1} chapter{book.lastAnalyzedIndex !== 0 ? 's' : ''} analyzed
                  </p>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-2 mb-4">
          {savedBooks.map((book) => (
            <button
              key={`${book.title}::${book.author}`}
              onClick={() => onContinueFrom(book.title, book.author)}
              className="w-full text-left px-4 py-3 rounded-xl border border-border hover:border-rust/50 hover:bg-paper-dark transition-colors group"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium text-ink text-sm truncate">{book.title}</p>
                  <p className="text-xs text-ink-soft truncate">{book.author}</p>
                </div>
                <span className="flex-shrink-0 text-xs text-rust font-medium opacity-0 group-hover:opacity-100 transition-opacity">
                  Continue →
                </span>
              </div>
              <p className="text-xs text-ink-soft mt-1">
                {book.lastAnalyzedIndex + 1} chapter{book.lastAnalyzedIndex !== 0 ? 's' : ''} analyzed
              </p>
            </button>
          ))}
        </div>

        <button
          onClick={onStartFresh}
          className="w-full py-2.5 rounded-xl text-sm font-medium border border-border text-ink-soft hover:text-ink hover:border-border transition-colors"
        >
          Start fresh — standalone book
        </button>
      </div>
    </div>
  );
}
