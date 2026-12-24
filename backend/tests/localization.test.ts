import { describe, expect, it } from "vitest";
import { catalog } from "../../frontend/src/lib/translations";
import {
  localeFormatters,
  translateMessage,
} from "../../frontend/src/lib/locale";

describe("translation catalog", () => {
  it("provides nonempty Hindi and Telugu entries for every catalog key", () => {
    expect(Object.keys(catalog).length).toBeGreaterThan(0);
    for (const [source, translations] of Object.entries(catalog)) {
      expect(translations.hi.trim(), `${source}: Hindi`).not.toBe("");
      expect(translations.te.trim(), `${source}: Telugu`).not.toBe("");
    }
  });

  it("preserves named interpolation placeholders in both translations", () => {
    const placeholders = (value: string) =>
      [...value.matchAll(/\{([a-zA-Z][\w]*)\}/g)]
        .map((match) => match[1])
        .sort();
    for (const [source, translations] of Object.entries(catalog)) {
      expect(placeholders(translations.hi), `${source}: Hindi`).toEqual(
        placeholders(source),
      );
      expect(placeholders(translations.te), `${source}: Telugu`).toEqual(
        placeholders(source),
      );
    }
  });

  it("preserves reference identifiers during interpolation", () => {
    const code = "BB-1234567890ABCDEF12345678";
    expect(translateMessage("en", "QR code for {code}", { code })).toBe(
      `QR code for ${code}`,
    );
    expect(translateMessage("hi", "QR code for {code}", { code })).toBe(
      `${code} के लिए क्यूआर कोड`,
    );
    expect(translateMessage("te", "QR code for {code}", { code })).toBe(
      `${code} కోసం క్యూఆర్ కోడ్`,
    );
    expect(translateMessage("hi", "QR code for {code}")).toContain("{code}");
  });

  it("formats dates and numbers for the selected language", () => {
    const date = "2026-01-15T12:00:00.000Z";
    expect(localeFormatters("en").formatDate(date)).toContain("Jan");
    expect(localeFormatters("hi").formatDate(date)).toContain("जन");
    expect(localeFormatters("te").formatDate(date)).toContain("జన");
    expect(localeFormatters("en").formatNumber(1234567)).toBe("12,34,567");
  });
});
