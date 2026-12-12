import React, { createContext, useContext, useEffect, useState } from 'react';

type Theme = 'light' | 'dark';
export type UiDensity = 'compact' | 'comfortable' | 'spacious';

export const UI_DENSITY_STORAGE_KEY = 'dialpulse_ui_density';

function readInitialDensity(): UiDensity {
  try {
    const saved = localStorage.getItem(UI_DENSITY_STORAGE_KEY);
    if (saved === 'compact' || saved === 'comfortable' || saved === 'spacious') {
      return saved;
    }
  } catch {
    // Ignore storage access errors in restricted contexts
  }
  return 'compact';
}

interface ThemeContextType {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;
  density: UiDensity;
  setDensity: (density: UiDensity) => void;
}

export const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<Theme>(() => {
    try {
      const saved = localStorage.getItem('telecrm_theme');
      if (saved === 'dark' || saved === 'light') return saved;
    } catch {
      // Ignore storage access errors
    }
    return 'light';
  });

  const [density, setDensityState] = useState<UiDensity>(readInitialDensity);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
      root.style.colorScheme = 'dark';
    } else {
      root.classList.remove('dark');
      root.style.colorScheme = 'light';
    }
    try {
      localStorage.setItem('telecrm_theme', theme);
    } catch {
      // Ignore storage write errors
    }
  }, [theme]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.density = density;
    try {
      localStorage.setItem(UI_DENSITY_STORAGE_KEY, density);
    } catch {
      // Ignore storage write errors
    }
  }, [density]);

  const toggleTheme = () => {
    setThemeState((prev) => (prev === 'light' ? 'dark' : 'light'));
  };

  const setTheme = (newTheme: Theme) => {
    setThemeState(newTheme);
  };

  const setDensity = (newDensity: UiDensity) => {
    setDensityState(newDensity);
  };

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, setTheme, density, setDensity }}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};
