<div align="center">

# Cuentas Cabales

**Toma la foto. Cada quien marca lo que pidió. Sale cabal, al centavo.**

Sin cuentas. Sin descargas. Solo un código de cuatro letras.

[English](README.md)

<img src="docs/images/hero.png" alt="Cuatro pantallas: inicio, gente marcando platos, lo que debe cada quien y un viaje por saldar" width="100%">

</div>

Una app web pequeña para dividir la cuenta entre amigos, con versión para iPhone y iPad
hecha con el mismo código. El código es abierto: puedes leerlo, cambiarlo y montar la tuya.

## Pruébala

Necesitas [Node 22 o más nuevo](https://nodejs.org). No hace falta ninguna clave.

```bash
git clone https://github.com/totomakes/cuentas-cabales-open.git
```

```bash
cd cuentas-cabales-open && npm install && npm start
```

Abre <http://localhost:4177> y toca **Probar con una cuenta de ejemplo**. Para leer cuentas
de verdad, copia `.env.example` a `.env` y pon una
[clave gratis de Gemini](https://aistudio.google.com/apikey).

## Qué hace

- **Una cuenta, un código.** La escaneas o la anotas a mano, compartes el enlace y cada
  quien marca lo suyo. Lo compartido se divide entre quienes lo marcaron.
- **O una persona asigna por todos**, para los amigos que no van a abrir el enlace.
- **Viajes.** Juntas cuentas de varios días y monedas, anotas quién puso cada una y saldan
  una sola vez al final.
- **El impuesto y la propina van según lo que pediste**, no por cabeza.
- **Lo que nadie marcó se ve siempre**, para que el postre olvidado no le caiga a nadie.

## Antes de publicarla

Cualquiera que tenga el código de una cuenta puede verla y cambiarla, y este código no
limita los intentos. Entre amigos está bien. Si la vas a abrir al público, lee primero
[SECURITY.md](SECURITY.md).

La app nunca mueve dinero: saca los números y ustedes se pagan como siempre.

## Más

La documentación completa está en inglés: [guía](docs/guide.md),
[arquitectura](docs/architecture.md), [diseño](docs/design.md), [API](docs/api.md),
[montar la tuya](docs/self-hosting.md) y [iOS](docs/ios.md).

El código es [MIT](LICENSE). El nombre, el logotipo y el ícono son
[de BuruLabs](TRADEMARKS.md).
