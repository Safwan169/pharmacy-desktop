export function Topbar() {
  return (
    <header className="topbar">
      <div className="topbar-meta">
        <div className="language-switch" aria-label="Language">
          <button
            type="button"
            className="selected"
            aria-pressed="true"
            disabled
            title="English"
          >
            EN
          </button>
          <button
            type="button"
            disabled
            title="Bengali UI is not available yet"
          >
            বাংলা
          </button>
        </div>
      </div>
    </header>
  );
}
