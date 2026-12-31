import { describe, expect, it } from "@jest/globals";
import { LocalPathClassement } from "@/generated/prisma/browser";
import { validateLocalPathInput } from "./validation";

const input = (fields: Record<string, unknown>) =>
  validateLocalPathInput({ dateDAffectation: "2026-12-31", ...fields });

describe("validateLocalPathInput", () => {
  it("accepte une voie sans classement ni numéro, sans les confondre avec 0", () => {
    expect(input({})).toMatchObject({
      ok: true,
      data: { classement: null, numero: null },
    });
    expect(
      input({ classement: LocalPathClassement.CHEMIN_RURAL, numero: 0 }),
    ).toMatchObject({
      ok: true,
      data: { classement: LocalPathClassement.CHEMIN_RURAL, numero: 0 },
    });
  });

  it.each([{ classement: "PRIVE" }, { numero: 1.5 }, { numero: "12" }])(
    "refuse %j",
    (fields) => {
      expect(input(fields).ok).toBe(false);
    },
  );
});
