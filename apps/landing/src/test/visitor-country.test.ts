import { afterEach, describe, expect, it, vi } from "vitest";
import { countryFromTimeZone } from "@/hooks/use-visitor-country";

const withTimeZone = (timeZone: string) =>
  vi.spyOn(Intl, "DateTimeFormat").mockImplementation(
    () => ({ resolvedOptions: () => ({ timeZone }) }) as unknown as Intl.DateTimeFormat
  );

describe("countryFromTimeZone", () => {
  afterEach(() => vi.restoreAllMocks());

  it("reconoce Venezuela por su zona horaria", () => {
    withTimeZone("America/Caracas");
    expect(countryFromTimeZone()).toBe("VE");
  });

  it("no asume Venezuela en otros países", () => {
    withTimeZone("America/Bogota");
    expect(countryFromTimeZone()).toBeNull();
  });
});
