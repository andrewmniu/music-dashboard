import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";

const pages = [
  { path: "/artists", label: "Artists" },
  { path: "/albums", label: "Albums" },
  { path: "/favorites", label: "Favorites" },
  { path: "/history", label: "History" },
];

function activeSection(pathname: string): string {
  if (pathname === "/" || pathname.startsWith("/artist/")) return "/artists";
  if (pathname.startsWith("/album/")) return "/albums";
  if (pathname.startsWith("/track/")) return "/history";
  return "/" + pathname.split("/")[1];
}

function NavigationLinks({ section, onNavigate }: { section: string; onNavigate?: () => void }) {
  return pages.map(({ path, label }) => (
    <NavLink
      key={path}
      to={path}
      end
      onClick={onNavigate}
      className="shell-nav-link"
      data-section={section === path || undefined}
    >
      {label}
    </NavLink>
  ));
}

export function Shell({ children }: { children: ReactNode }) {
  const { pathname, key } = useLocation();
  const section = activeSection(pathname);
  const detailName = pathname.match(/^\/(artist|album|track)\//)?.[1];
  const sectionName = detailName ?? pages.find((page) => page.path === section)?.label;
  const panel = useRef<HTMLDialogElement>(null);
  const content = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    // History navigation and redirects can change the location while the drawer is open.
    panel.current?.close();
  }, [key]);

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 768px)");
    function closeOnDesktop(event: MediaQueryListEvent) {
      if (event.matches) panel.current?.close();
    }
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  function openMenu() {
    const dialog = panel.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    setMenuOpen(true);
    closeButton.current?.focus();
  }

  return (
    <>
      <a
        href="#main-content"
        className="skip-link"
        onClick={(event) => {
          if (!content.current) return;
          event.preventDefault();
          content.current.focus({ preventScroll: true });
          content.current.scrollIntoView({ block: "start" });
        }}
      >
        Skip to content
      </a>
      <header className="shell-header">
        <div className="shell-inner">
          <Link to="/artists" className="shell-brand">
            <span className="record-mark" aria-hidden="true" />
            <span>Listening room</span>
          </Link>
          <nav aria-label="Main navigation" className="shell-desktop-nav">
            <NavigationLinks section={section} />
          </nav>
          <div className="shell-mobile-controls">
            {sectionName && <span className="shell-current">{sectionName}</span>}
            <button
              ref={trigger}
              type="button"
              className="control shell-menu-trigger"
              aria-label="Open navigation"
              aria-haspopup="dialog"
              aria-expanded={menuOpen}
              aria-controls="mobile-navigation"
              onClick={openMenu}
            >
              <span className="menu-glyph" aria-hidden="true"><i /><i /><i /></span>
            </button>
          </div>
        </div>
      </header>
      <dialog
        ref={panel}
        id="mobile-navigation"
        className="shell-drawer"
        aria-labelledby="navigation-heading"
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            const box = event.currentTarget.getBoundingClientRect();
            const outside = event.clientX < box.left || event.clientX > box.right
              || event.clientY < box.top || event.clientY > box.bottom;
            if (outside) event.currentTarget.close();
          }
        }}
        onClose={() => {
          setMenuOpen(false);
          trigger.current?.focus();
        }}
      >
        <div className="shell-drawer-header">
          <h2 id="navigation-heading">Navigation</h2>
          <button
            ref={closeButton}
            type="button"
            className="control shell-menu-trigger"
            aria-label="Close navigation"
            onClick={() => panel.current?.close()}
          >
            <span aria-hidden="true" className="text-xl leading-none">×</span>
          </button>
        </div>
        <nav aria-label="Main navigation" className="shell-drawer-nav">
          <NavigationLinks section={section} onNavigate={() => panel.current?.close()} />
        </nav>
      </dialog>
      <main ref={content} id="main-content" tabIndex={-1} className="app-content">
        {children}
      </main>
    </>
  );
}
