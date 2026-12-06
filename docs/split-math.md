# Split math

The promise is that what everyone owes adds up to the bill. Not to within a cent. Exactly.

The code is [`public/split.js`](../public/split.js), with currency details in
[`currency.js`](../public/currency.js). Neither touches the network, storage or the page.

## Why not just divide?

$10.00 between three people is $3.333…. Round it and you collect $9.99. Somebody always
notices the missing cent, usually the person who paid.

Floating point adds its own trouble: in JavaScript, `0.1 + 0.2` is `0.30000000000000004`.

So amounts become integers in the currency's smallest unit (cents, whole yen, thousandths
of a dinar) and are divided by the **largest remainder** method:

1. Give everyone their exact share, rounded down.
2. Count the units left over.
3. Hand them out one at a time, to whoever lost most in the rounding.

```js
allocate(1000, [1, 1, 1])      // → [334, 333, 333]
allocate(1000, [50, 30, 20])   // → [500, 300, 200]
```

The second argument is the weights. Equal weights divide evenly. Use what each person
ordered as weights, and tax and tip follow consumption.

## A real bill

This is the one in the screenshots. Three people, 10 % tip, no tax.

| Item | Price | Who |
|---|---:|---|
| Pupusas revueltas | 6.75 | Ana |
| Tacos de pescado | 9.50 | Beto |
| Yuca frita | 5.25 | Ana, Beto, Caro |
| Ensalada fresca | 6.00 | Caro |
| Horchata | 2.50 | Ana |
| Café de olla | 2.25 | *nobody yet* |
| Cerveza | 3.50 | Beto |
| Flan de coco | 4.25 | *nobody yet* |
| **Items** | **40.00** | |
| **With 10 % tip** | **44.00** | |

| | Items | Exact share of 44.00 | Owes |
|---|---:|---:|---:|
| Beto | 14.75 | 16.225 | **16.23** |
| Ana | 11.00 | 12.100 | **12.10** |
| Caro | 7.75 | 8.525 | **8.52** |
| Nobody yet | 6.50 | 7.150 | **7.15** |
| | 40.00 | 44.000 | **44.00** ✓ |

Rounding down leaves one cent over. Beto and Caro lost the same half cent, so the first in
line takes it.

**"Nobody yet" is treated as a person.** Unclaimed items carry their own share of tax and
tip. Without that, the three of them would silently pay the tip on a dessert no one has
admitted to, and the bill would look settled when it isn't.

## Tax and tip

- Tip is a percentage of the items, before tax.
- Tax is the amount on the receipt.
- Both are divided by the value of what you ordered. If you had a coffee, you don't pay
  for the steak's tax.

## Trips

`tripSummary(trip)` does four things.

**1. Split each receipt** in its own currency, as above.

**2. Convert.** The receipt *total* is converted and rounded once, then divided again using
the local shares as weights. Converting each share separately would round several times
and drift from the total.

**3. Net each person.**

```
net = paid − owed + payments made − payments received
```

Positive means the group owes you. A recorded payment changes who is square. It doesn't
change what the trip cost.

**4. Settle.** `settleUp()` has the person who owes most pay the person owed most, then
repeats. From the trip in the screenshots:

| | Share | Paid | Net |
|---|---:|---:|---:|
| Sofi | 79.27 | 219.90 | +140.63 |
| Ana | 12.88 | 0.00 | −12.88 |
| Beto | 79.28 | 26.14 | −53.14 |
| Lupe | 74.61 | 0.00 | −74.61 |

becomes: Lupe pays Sofi 74.61, Beto pays Sofi 53.14, Ana pays Sofi 12.88.

It never takes more than one payment fewer than there are people. It isn't always the
fewest possible, because finding that is a much harder problem (it's NP-hard) and the
difference at a table of eight isn't worth it.

If some items are unclaimed, or nobody is marked as having paid a receipt, the nets don't
sum to zero. The app shows those amounts rather than hiding them.

## What the tests hold it to

- Parts sum to the total for many random totals and weights.
- Randomly generated trips in mixed currencies always balance.
- A bill with only tax on it is reported as unassigned, not lost.
- An even split names the odd cents: $10.00 by three shows $3.33 each *and* that one
  person puts in $3.34.

## Using it elsewhere

Copy `public/split.js` and `public/currency.js` into your project. They are plain ES
modules with no dependencies, under the MIT licence.

```js
import { receiptShares, tripSummary } from "./split.js";

const bill = receiptShares({
  currency: "USD",
  tax: 1.3,
  tipPercent: 10,
  items: [
    { name: "Soup", price: 6.5, claimedBy: ["Ana"] },
    { name: "Nachos", price: 10, claimedBy: ["Ana", "Beto"] },
  ],
});

bill.total;       // 1945, in cents
bill.shares;      // [{ name: "Ana", units: 1356 }, { name: "Beto", units: 589 }]
bill.unassigned;  // 0
```

The single-bill screen does this slightly differently: `computeTotals` in
[`tab.js`](../public/tab.js) divides items, tax and tip one by one, so it can show each
person the three parts. It uses the same `allocate()` and also always adds up. A share can
differ by a cent from `receiptShares`.
