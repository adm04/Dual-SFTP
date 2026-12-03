import fs from 'node:fs';
import path from 'node:path';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ThemeProvider } from '@/contexts/ThemeContext';

describe('theme', () => {
  it('starts dark and toggles to light without touching browser storage', () => {
    localStorage.clear();
    sessionStorage.clear();
    render(
      <ThemeProvider>
        <TooltipProvider>
          <ThemeToggle />
        </TooltipProvider>
      </ThemeProvider>,
    );
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Switch to light theme' }));
    });
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(screen.getByRole('button', { name: 'Switch to dark theme' })).toBeTruthy();

    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(document.cookie).toBe('');
  });
});

describe('zero browser storage (static scan)', () => {
  const root = path.resolve(__dirname);
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) files.push(full);
    }
  };
  walk(root);

  const forbidden = [
    // API access (a property read or call), not the words in UI copy that explains the policy.
    /\blocalStorage\s*[.[]/,
    /\bsessionStorage\s*[.[]/,
    /\bindexedDB\s*[.[]/,
    /document\.cookie/,
    /\bcaches\.open\b/,
    /serviceWorker\.register/,
  ];

  it('finds source files to scan', () => {
    expect(files.length).toBeGreaterThan(20);
  });

  it('never uses localStorage, sessionStorage, IndexedDB, cookies or Cache Storage', () => {
    const hits: string[] = [];
    for (const file of files) {
      const lines = fs.readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, i) => {
        const code = line.replace(/\/\/.*$/, '');
        if (/^\s*(\*|\/\*)/.test(line)) return; // comments that explain the policy
        if (forbidden.some((re) => re.test(code))) hits.push(`${path.relative(root, file)}:${i + 1}`);
      });
    }
    expect(hits).toEqual([]);
  });
});
