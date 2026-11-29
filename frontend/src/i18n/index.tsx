import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

import { storage } from "@/src/utils/storage";

import as from "./locales/as.json";
import bn from "./locales/bn.json";
import brx from "./locales/brx.json";
import doi from "./locales/doi.json";
import en from "./locales/en.json";
import gu from "./locales/gu.json";
import hi from "./locales/hi.json";
import kn from "./locales/kn.json";
import kok from "./locales/kok.json";
import ks from "./locales/ks.json";
import mai from "./locales/mai.json";
import ml from "./locales/ml.json";
import mni from "./locales/mni.json";
import mr from "./locales/mr.json";
import ne from "./locales/ne.json";
import or from "./locales/or.json";
import pa from "./locales/pa.json";
import sa from "./locales/sa.json";
import sat from "./locales/sat.json";
import sd from "./locales/sd.json";
import ta from "./locales/ta.json";
import te from "./locales/te.json";
import ur from "./locales/ur.json";

type Dict = Record<string, string>;
const DICTS: Record<string, Dict> = { en, hi, bn, te, mr, ta, ur, gu, kn, or, ml, pa, as, mai, sa, ks, kok, ne, sd, mni, brx, doi, sat };

export type Language = {
  code: string;
  native: string;
  english: string;
  rtl?: boolean;
  status: "reviewed" | "ai" | "planned";
};

// 22 Eighth-Schedule languages + English. "planned" = architecture ready, no translations yet.
export const LANGUAGES: Language[] = [
  { code: "en", native: "English", english: "English", status: "reviewed" },
  { code: "hi", native: "हिन्दी", english: "Hindi", status: "reviewed" },
  { code: "bn", native: "বাংলা", english: "Bengali", status: "reviewed" },
  { code: "te", native: "తెలుగు", english: "Telugu", status: "reviewed" },
  { code: "mr", native: "मराठी", english: "Marathi", status: "reviewed" },
  { code: "ta", native: "தமிழ்", english: "Tamil", status: "reviewed" },
  { code: "ur", native: "اردو", english: "Urdu", rtl: true, status: "reviewed" },
  { code: "gu", native: "ગુજરાતી", english: "Gujarati", status: "reviewed" },
  { code: "kn", native: "ಕನ್ನಡ", english: "Kannada", status: "reviewed" },
  { code: "or", native: "ଓଡ଼ିଆ", english: "Odia", status: "reviewed" },
  { code: "ml", native: "മലയാളം", english: "Malayalam", status: "reviewed" },
  { code: "pa", native: "ਪੰਜਾਬੀ", english: "Punjabi", status: "reviewed" },
  { code: "as", native: "অসমীয়া", english: "Assamese", status: "reviewed" },
  { code: "mai", native: "मैथिली", english: "Maithili", status: "reviewed" },
  { code: "sa", native: "संस्कृतम्", english: "Sanskrit", status: "reviewed" },
  { code: "ks", native: "کٲشُر", english: "Kashmiri", rtl: true, status: "reviewed" },
  { code: "kok", native: "कोंकणी", english: "Konkani", status: "reviewed" },
  { code: "ne", native: "नेपाली", english: "Nepali", status: "reviewed" },
  { code: "sd", native: "سنڌي", english: "Sindhi", rtl: true, status: "reviewed" },
  { code: "mni", native: "ꯃꯤꯇꯩꯂꯣꯟ", english: "Manipuri (Meitei)", status: "reviewed" },
  { code: "brx", native: "बड़ो", english: "Bodo", status: "reviewed" },
  { code: "doi", native: "डोगरी", english: "Dogri", status: "reviewed" },
  { code: "sat", native: "ᱥᱟᱱᱛᱟᱲᱤ", english: "Santali", status: "reviewed" },
  { code: "bho", native: "भोजपुरी", english: "Bhojpuri", status: "planned" },
  { code: "tcy", native: "ತುಳು", english: "Tulu", status: "planned" },
  { code: "raj", native: "राजस्थानी", english: "Rajasthani", status: "planned" },
  { code: "hne", native: "छत्तीसगढ़ी", english: "Chhattisgarhi", status: "planned" },
  { code: "bgc", native: "हरियाणवी", english: "Haryanvi", status: "planned" },
  { code: "kha", native: "Khasi", english: "Khasi", status: "planned" },
  { code: "grt", native: "Garo", english: "Garo", status: "planned" },
  { code: "lus", native: "Mizo ṭawng", english: "Mizo", status: "planned" },
  { code: "trp", native: "Kokborok", english: "Kokborok", status: "planned" },
  { code: "bhb", native: "भीली", english: "Bhili", status: "planned" },
];

const LATIN = new Set(["en", "kha", "grt", "lus", "trp"]);
const LANG_KEY = "travoo_lang";

type Ctx = {
  lang: string;
  ready: boolean;
  chosen: boolean;
  rtl: boolean;
  latin: boolean;
  setLang: (code: string) => Promise<void>;
  t: (key: string, params?: Record<string, string | number>) => string;
  fmtDate: (iso: string, opts?: Intl.DateTimeFormatOptions) => string;
  fmtTime: (hhmm: string) => string;
};

const I18nContext = createContext<Ctx | null>(null);

export const inr = (n: number) => `₹${Math.round(n || 0).toLocaleString("en-IN")}`;

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState("en");
  const [chosen, setChosen] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    storage.getItem(LANG_KEY, "").then((v) => {
      if (v && DICTS[v as string]) {
        setLangState(v as string);
        setChosen(true);
      }
      setReady(true);
    });
  }, []);

  const setLang = useCallback(async (code: string) => {
    if (!DICTS[code]) return;
    setLangState(code);
    setChosen(true);
    await storage.setItem(LANG_KEY, code);
  }, []);

  const t = useCallback(
    (key: string, params?: Record<string, string | number>) => {
      let s = DICTS[lang]?.[key] ?? (en as Dict)[key] ?? key;
      if (params) for (const [k, v] of Object.entries(params)) s = s.replace(`{${k}}`, String(v));
      return s;
    },
    [lang],
  );

  const fmtDate = useCallback(
    (iso: string, opts?: Intl.DateTimeFormatOptions) => {
      if (!iso) return "";
      const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
      if (Number.isNaN(d.getTime())) return iso;
      if (!opts) {
        const dd = String(d.getDate()).padStart(2, "0");
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        const yyyy = d.getFullYear();
        return `${dd}/${mm}/${yyyy}`;
      }
      if (opts.hour) {
        const dd = String(d.getDate()).padStart(2, "0");
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        const yyyy = d.getFullYear();
        const h24 = d.getHours();
        const h12 = h24 % 12 || 12;
        const min = String(d.getMinutes()).padStart(2, "0");
        const ap = h24 >= 12 ? "PM" : "AM";
        return `${dd}/${mm}/${yyyy}, ${String(h12).padStart(2, "0")}:${min} ${ap}`;
      }
      try {
        return new Intl.DateTimeFormat(`${lang}-IN`, opts).format(d);
      } catch {
        return new Intl.DateTimeFormat("en-IN", opts).format(d);
      }
    },
    [lang],
  );

  const fmtTime = useCallback(
    (hhmm: string) => {
      if (!hhmm) return "";
      const s = hhmm.trim();
      if (/\b(AM|PM)\b/i.test(s)) return s.toUpperCase();
      const parts = s.split(":");
      if (parts.length < 2) return hhmm;
      const h = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10);
      if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
      const period = h >= 12 ? "PM" : "AM";
      const hour = h % 12 || 12;
      return `${String(hour).padStart(2, "0")}:${String(m).padStart(2, "0")} ${period}`;
    },
    [],
  );

  const value = useMemo(
    () => ({
      lang,
      ready,
      chosen,
      rtl: !!LANGUAGES.find((l) => l.code === lang)?.rtl,
      latin: LATIN.has(lang),
      setLang,
      t,
      fmtDate,
      fmtTime,
    }),
    [lang, ready, chosen, setLang, t, fmtDate, fmtTime],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const c = useContext(I18nContext);
  if (!c) throw new Error("useI18n outside provider");
  return c;
}
