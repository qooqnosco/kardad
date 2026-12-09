import { describe, expect, it } from "vitest";
import { createQuestionSchema, respondQuestionSchema } from "../src/index";

describe("expert question validation", () => {
  it("trims valid question text", () => {
    const result = createQuestionSchema.safeParse({ questionText: "  شرح پرسش کارشناسی  " });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.questionText).toBe("شرح پرسش کارشناسی");
  });

  it("rejects questions shorter than five characters", () => {
    expect(createQuestionSchema.safeParse({ questionText: "سوال" }).success).toBe(false);
  });

  it("rejects unexpected properties in question creation", () => {
    expect(createQuestionSchema.safeParse({
      questionText: "شرح کافی برای پرسش کارشناسی",
      status: "ANSWERED",
    }).success).toBe(false);
  });

  it("requires a non-empty response", () => {
    expect(respondQuestionSchema.safeParse({ responseText: "   " }).success).toBe(false);
  });

  it("accepts and trims a documented response", () => {
    const result = respondQuestionSchema.safeParse({ responseText: "  پاسخ مستند کارشناسی  " });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.responseText).toBe("پاسخ مستند کارشناسی");
  });
});
