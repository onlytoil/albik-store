import { describe, it, expect } from "vitest";
import { isTestUserAllowed } from "./access.service";

describe("Test store access", () => {
    it("allows the configured user", () => {
        expect(
            isTestUserAllowed(123456789, "123456789")
        ).toBe(true);
    });

    it("rejects another user", () => {
        expect(
            isTestUserAllowed(987654321, "123456789")
        ).toBe(false);
    });

    it("rejects missing configuration", () => {
        expect(
            isTestUserAllowed(123456789, undefined)
        ).toBe(false);
    });

    it("rejects missing user ID", () => {
        expect(
            isTestUserAllowed(undefined, "123456789")
        ).toBe(false);
    });

    it("rejects an empty allowed user ID", () => {
        expect(
            isTestUserAllowed(123456789, "")
        ).toBe(false);
    });
});