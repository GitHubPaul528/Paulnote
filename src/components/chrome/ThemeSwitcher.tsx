import { useEffect, useRef, useState } from 'react';
import { Moon, Sun, Sunset } from 'lucide-react';
import { applyTheme, loadSavedTheme, saveTheme, type ThemeMode } from '../../lib/theme';

const themes = [
  { mode: 'light', label: '浅色', Icon: Sun },
  { mode: 'warm', label: '暖纸', Icon: Sunset },
  { mode: 'dark', label: '暗色', Icon: Moon },
] as const;

export function ThemeSwitcher() {
  const [theme, setTheme] = useState<ThemeMode>('light');
  const revision = useRef(0);

  function display(mode: ThemeMode) {
    applyTheme(mode);
    setTheme(mode);
  }

  useEffect(() => {
    const initial = revision.current;
    void loadSavedTheme().then(mode => {
      if (revision.current === initial) display(mode);
    });
    return () => { revision.current++; };
  }, []);

  function select(mode: ThemeMode) {
    const current = ++revision.current;
    display(mode);
    void saveTheme(mode).then(saved => {
      if (current === revision.current && saved !== mode) display(saved);
    });
  }

  return <div role="group" aria-label="主题" className="flex shrink-0 items-center rounded-(--radius-control) border border-(--border-chrome) p-0.5">
    {themes.map(({ mode, label, Icon }) => (
      <button key={mode} type="button" title={label} aria-label={label} aria-pressed={theme === mode}
        className="grid size-7 place-items-center rounded-sm text-(--text-secondary) hover:bg-(--bg-hover) focus-visible:outline-(--accent-primary) aria-pressed:bg-(--accent-primary-soft) aria-pressed:text-(--accent-primary)"
        onClick={() => select(mode)}><Icon size={15} aria-hidden="true" /></button>
    ))}
  </div>;
}
