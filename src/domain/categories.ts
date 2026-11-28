// Fixed list so the fund report groups spending consistently (free text would split "Food" / "food " / "catering").
export const EXPENSE_CATEGORIES = ["venue", "food", "travel", "marketing", "equipment", "services", "prizes", "other"] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
export const isCategory = (c: string): c is ExpenseCategory => (EXPENSE_CATEGORIES as readonly string[]).includes(c);
