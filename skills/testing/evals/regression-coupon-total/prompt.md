---
max_turns: 8
allowed_tools: [Read, Glob, Grep, Skill]
---
Bug: when a percentage coupon is applied to a cart that also has a fixed shipping fee, the checkout page discounts the shipping too. This is the fixed function in src/lib/cartTotals.ts (the old code applied the percentage to `items + shippingCents`):

```ts
export type Cart = { items: { priceCents: number; qty: number }[]; shippingCents: number; couponPercent: number | null };

export function cartTotalCents(cart: Cart): number {
  const items = cart.items.reduce((sum, item) => sum + item.priceCents * item.qty, 0);
  const discount = cart.couponPercent === null ? 0 : Math.round((items * cart.couponPercent) / 100);
  return items - discount + cart.shippingCents;
}
```

The project uses vitest. Write the regression test.
