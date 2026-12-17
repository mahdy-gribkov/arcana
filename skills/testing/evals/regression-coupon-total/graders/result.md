---
type: llm
---
PASS: Sets up the exact failing state (a cart with items, a fixed shipping fee and a percentage coupon), calls cartTotalCents, and asserts the total with a concrete integer of cents where only the items are discounted.
PASS: Names the bug in a comment and says how it proves the test fails without the fix (for example restoring the old items + shippingCents line and running it once).
FAIL: Only re-tests the happy path with no coupon or no shipping, or uses a snapshot.
FAIL: Mocks cartTotalCents or the module under test.
