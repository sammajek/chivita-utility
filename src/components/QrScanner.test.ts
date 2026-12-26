import { describe, expect, it } from "vitest";
import { scanPath } from "./QrScanner";

describe("check-in label reader", () => {
  const id = "3f2b6c1e-8a4d-4f1b-9c2e-1a2b3c4d5e6f";
  it("follows this app's check-in links, even when printed with another host name", () => {
    expect(scanPath(`https://chi-utility.vercel.app/duty/scan/${id}?k=abc123`, "https://ops.example.com")).toBe(`/duty/scan/${id}?k=abc123`);
  });
  it("ignores anything else", () => {
    expect(scanPath("https://evil.example.com/login", "https://ops.example.com")).toBeNull();
    expect(scanPath(`https://x.y/duty/scan/${id}`, "https://ops.example.com")).toBeNull();
    expect(scanPath("javascript:alert(1)", "https://ops.example.com")).toBeNull();
    expect(scanPath("CMP-14", "https://ops.example.com")).toBeNull();
  });
});
