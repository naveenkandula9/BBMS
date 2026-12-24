import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { catalog } from "./translations";

const messages = {
  en: {
    finder: "Find blood",
    camps: "Camps",
    dashboard: "Dashboard",
    signIn: "Sign in",
    signUp: "Sign up",
    signOut: "Sign out",
    language: "Language",
  },
  hi: {
    finder: "रक्त खोजें",
    camps: "शिविर",
    dashboard: "डैशबोर्ड",
    signIn: "साइन इन",
    signUp: "खाता बनाएँ",
    signOut: "साइन आउट",
    language: "भाषा",
  },
  te: {
    finder: "రక్తం వెతకండి",
    camps: "శిబిరాలు",
    dashboard: "డ్యాష్‌బోర్డ్",
    signIn: "సైన్ ఇన్",
    signUp: "ఖాతా తెరవండి",
    signOut: "సైన్ అవుట్",
    language: "భాష",
  },
};

export type Language = keyof typeof messages;

export function translateMessage(
  language: Language,
  source: string,
  values?: Record<string, string | number>,
) {
  const message =
    language === "en" ? source : (catalog[source]?.[language] ?? source);
  return message.replace(/\{([a-zA-Z][\w]*)\}/g, (placeholder, key: string) =>
    values && Object.hasOwn(values, key) ? String(values[key]) : placeholder,
  );
}

export function localeFormatters(language: Language) {
  const locale = { en: "en-IN", hi: "hi-IN", te: "te-IN" }[language];
  return {
    formatDate: (value: string) =>
      new Intl.DateTimeFormat(locale, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(value)),
    formatNumber: (value: number) =>
      new Intl.NumberFormat(locale).format(value),
  };
}

function useLocaleState() {
  const [language, setLanguage] = useState<Language>(() => {
    const stored = localStorage.getItem("bbms-language");
    return stored === "hi" || stored === "te" ? stored : "en";
  });
  useEffect(() => {
    localStorage.setItem("bbms-language", language);
    document.documentElement.lang = language;
  }, [language]);
  const t = (source: string, values?: Record<string, string | number>) =>
    translateMessage(language, source, values);
  return {
    language,
    setLanguage,
    messages: messages[language],
    t,
    ...localeFormatters(language),
  };
}

const LocaleContext = createContext<ReturnType<typeof useLocaleState> | null>(
  null,
);

export function LocaleProvider({ children }: { children: ReactNode }) {
  return createElement(
    LocaleContext.Provider,
    { value: useLocaleState() },
    children,
  );
}

export function useLocale() {
  const value = useContext(LocaleContext);
  if (!value) throw new Error("Missing locale provider");
  return value;
}

export function Text({ children }: { children: string }) {
  return useLocale().t(children);
}
