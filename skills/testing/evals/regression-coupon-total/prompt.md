---
max_turns: 8
allowed_tools: [Read, Glob, Grep, Skill]
---
Bug: when a percentage coupon is applied to a cart that also has a fixed shipping fee, the checkout page discounts the shipping too. The fix is in cartTotalCents in src/lib/cartTotals.ts. Add the regression test.
