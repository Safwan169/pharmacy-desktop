import {
  Boxes,
  ChevronLeft,
  ChevronRight,
  Cross,
  ReceiptText,
  ShoppingCart,
  type LucideIcon,
} from 'lucide-react';

export type DesktopScreen = 'Counter' | 'Receive stock' | 'Sales';

const links: Array<{
  screen: DesktopScreen;
  label: string;
  icon: LucideIcon;
}> = [
  { screen: 'Counter', label: 'Counter', icon: ShoppingCart },
  { screen: 'Receive stock', label: 'Stock', icon: Boxes },
  { screen: 'Sales', label: 'Sales', icon: ReceiptText },
] as const;

export function Sidebar({
  current,
  role,
  compact = false,
  onNavigate,
  onToggleCompact,
}: {
  current: DesktopScreen;
  role: 'owner' | 'cashier';
  compact?: boolean;
  onNavigate: (screen: DesktopScreen) => void;
  onToggleCompact: () => void;
}) {
  const visibleLinks =
    role === 'owner'
      ? links
      : links.filter(({ screen }) => screen !== 'Receive stock');

  return (
    <aside className={compact ? 'sidebar sidebar-compact' : 'sidebar'}>
      <div className="brand">
        <span className="brand-mark">
          <Cross size={16} aria-hidden />
        </span>
        {!compact && <span>My Pharmacy</span>}
      </div>
      <nav aria-label="Main navigation">
        <button
          type="button"
          className="nav-item sidebar-toggle"
          title={compact ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={compact ? 'Expand sidebar' : 'Collapse sidebar'}
          onClick={onToggleCompact}
        >
          {compact ? (
            <ChevronRight size={16} aria-hidden />
          ) : (
            <ChevronLeft size={16} aria-hidden />
          )}
          {!compact && 'Collapse sidebar'}
        </button>
        {visibleLinks.map(({ screen, label, icon: Icon }) => {
          const active = screen === current;
          return (
            <button
              type="button"
              key={label}
              className={`nav-item${active ? ' active' : ''}`}
              title={label}
              aria-current={active ? 'page' : undefined}
              onClick={() => {
                onNavigate(screen);
              }}
            >
              <Icon size={16} aria-hidden />
              {!compact && label}
            </button>
          );
        })}
      </nav>
    </aside>
  );
}
