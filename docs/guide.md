# Guide

Every screen, in the order you'd meet it. Button labels are quoted in Spanish because
that's what's on them.

<img src="images/hero.png" alt="Four screens: the home page, people claiming dishes, what each person owes, and a trip being settled up" width="100%">

In a hurry? [Watch it in 49 seconds](https://totomakes.github.io/Cuentas-cabales-Billsplitter/docs/tutorial/).

- [Splitting one bill](#splitting-one-bill)
- [Doing it for everyone](#doing-it-for-everyone)
- [A trip](#a-trip)
- [Good to know](#good-to-know)

## Splitting one bill

### 1. Start it

<img src="images/home.png" width="260" align="right" alt="Home page">

The home page asks whether you were sent a code, then offers three ways to start:

- **Escanear la cuenta**: take a photo or choose one. With no OCR key configured the button
  reads *Probar con una cuenta de ejemplo* and loads a sample.
- **Anotar a mano**: an empty bill you fill in yourself.
- **Empezar un viaje**: for more than one bill. [See below](#a-trip).

You aren't asked who you are until something needs a name. Give it once and the device
remembers it for a year.

A line like "3 × Cerveza 10.50" arrives as three separate beers, so different people can
take one each. If the reader missed a line, **+ Agregar ítem** adds it.

<br clear="right">

<img src="images/tab-empty.png" width="260" align="right" alt="An empty bill with a form to add items">

Filling in a bill by hand is quick: the form stays open after each item, ready for the next.
There's no field for tax on a bill you type yourself, so add it as an item if you need to.

<br clear="right">

### 2. Share it

<img src="images/join.png" width="260" align="right" alt="Joining a bill by link">

**Compartir esta cuenta** opens the phone's share sheet, or copies the link. People can
also type the four-character code. Codes never contain O, I, L, 0 or 1, so they survive
being read aloud in a noisy restaurant.

Opening the link shows which bill it is and how many items it has before asking for a
name. If someone already added you, your name is there to tap.

<br clear="right">

### 3. Tap what you had

<img src="images/claim.png" width="260" align="right" alt="Claiming items">

Tap a line and it's yours. Tap again and it isn't. If three people tap the *yuca frita*,
each gets a third, shown as `÷3`.

Everyone's taps show up on everyone's phone within about three seconds.

Pick the tip: 0, 10, 15 or 20 %. It's worked out on the items, before tax.

<br clear="right">

### 4. See where it stands

<img src="images/totals.png" width="260" align="right" alt="Totals and what's left">

On a phone, a bar at the bottom keeps two numbers in view: what **you** owe, and what
**nobody has claimed yet**. The second is the useful one. It includes that share of tax
and tip, and it only reaches zero when the whole bill has an owner.

**Dividir en iguales** ignores the items and splits the total by however many people you
say.

<br clear="right">

## Doing it for everyone

<img src="images/host.png" width="260" align="right" alt="Host mode">

Some friends won't open the link. Tap **Yo asigno por todos** and the taps become
assignments:

1. Add people with the **+** button.
2. Tap a name to load it, then tap everything that person had.
3. Move to the next name. **deshacer** takes back the last tap.

Each person has a colour, and their running total sits on their chip. If one of them opens
the link later, they tap their name and pick up where you left off.

<br clear="right">

## A trip

<img src="images/trip.png" width="260" align="right" alt="A trip">

A trip collects many receipts under one six-character code. Name it, choose the currency
you want to settle in, and add receipts as they happen.

For each receipt:

- **Who paid.** This is what makes the final tally work.
- **How to split it.** By item, or in equal parts between the people you choose. Good for
  taxis and hotel rooms.
- **Currency.** Guessed from the receipt, and you can correct it. The exchange rate is
  fetched when you add the receipt, then stays put. Type your own if the bank gave you a
  different one.

Receipts start with no tip, since a hotel or a taxi doesn't need one.

<br clear="right">

### Settling up

<img src="images/settle.png" width="260" align="right" alt="Who owes whom">

**Quién debe qué** shows each person's share, what they paid, and the difference.
**Saldar** turns that into actual payments. Four people with fifteen receipts need at most
three.

**Marcar como pagado** records a payment. **Registrar un pago** records a different amount,
so paying half now is fine, and the rest recalculates.

<br clear="right">

<img src="images/square.png" width="260" align="right" alt="Everyone square">

When nobody owes anything you get the stamp: **Todos a mano**. **Terminar el viaje** closes
it, which freezes the numbers. Anyone can still read it, and anyone can reopen it.

<br clear="right">

## Good to know

| | One bill | Trip |
|---|---|---|
| Code | 4 characters | 6 characters |
| Lasts | Until deleted from storage | 30 days after the last change |
| Currencies | One | Any mix, settled in one |
| Tip to start with | 10 % | 0 % |
| People | 30 on the host's list | 40 |
| Size | 300 lines from a photo | 200 receipts |

- **Changing your name** on a trip carries your claims and payments with you. On a single
  bill it doesn't: what you tapped under the old name stays there. Untap first.
- **A receipt without an exchange rate** is left out of the trip's totals until somebody
  types one, and the trip says so.
- **No signal?** The app needs a connection. A tap that can't be saved is undone on screen
  rather than left there looking saved.
- **The app doesn't move money.** It tells you who pays whom.
