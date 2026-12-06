<div align="center">

# Cuentas Cabales

**Toma la foto. Cada quien marca lo que pidió. Sale cabal, al centavo.**

Sin cuentas. Sin descargas. Solo un código de cuatro letras.

[English](README.md)

<a href="https://totomakes.github.io/Cuentas-cabales-Billsplitter/docs/tutorial/?lang=es"><img src="docs/tutorial/tutorial-es.webp" alt="Animación: se fotografía una cuenta, tres amigos entran con un código y marcan lo que pidieron, aparece el dueño del flan y todo sale cabal. Después se salda un viaje." width="100%"></a>

**[▶ Verla en grande](https://totomakes.github.io/Cuentas-cabales-Billsplitter/docs/tutorial/?lang=es)** · 49 segundos, sin sonido · [MP4](docs/tutorial/tutorial-es.mp4)

</div>

Una app web pequeña para dividir la cuenta entre amigos, con versión para iPhone y iPad
hecha con el mismo código. El código es abierto: puedes leerlo, cambiarlo y montar la tuya.

## Pruébala

Montas tu propia copia, con tu propia clave. Toma unos dos minutos y necesitas
[Node 22 o más nuevo](https://nodejs.org).

**1. Arráncala.** Esta parte funciona sin clave.

```bash
git clone https://github.com/totomakes/Cuentas-cabales-Billsplitter.git
```

```bash
cd Cuentas-cabales-Billsplitter && npm install && npm start
```

Abre <http://localhost:4177> y toca **Ver una cuenta de ejemplo**.

**2. Pon tu clave para escanear cuentas de verdad.** Saca una
[clave gratis de Gemini](https://aistudio.google.com/apikey) y crea tu archivo de ajustes:

```bash
cp .env.example .env
```

Pega la clave después de `GEMINI_API_KEY=` en `.env` y reinicia. La clave se queda en tu
servidor: nunca llega al navegador y git ignora `.env`.

**3. Úsala con amigos.** Los teléfonos necesitan una dirección a la que puedan entrar:
[cómo publicarla](docs/self-hosting.md) (en inglés), por ejemplo en Vercel.

## Qué hace

- **Una cuenta, un código.** La escaneas o la anotas a mano, compartes el enlace y cada
  quien marca lo suyo. Lo compartido se divide entre quienes lo marcaron.
- **O una persona asigna por todos**, para los amigos que no van a abrir el enlace.
- **Viajes.** Juntas cuentas de varios días y monedas, anotas quién puso cada una y saldan
  una sola vez al final.
- **El impuesto y la propina van según lo que pediste**, no por cabeza.
- **Lo que nadie marcó se ve siempre**, para que el postre olvidado no le caiga a nadie.

## ¿Web o app de iPhone?

Son lo mismo: las mismas pantallas, los mismos números y el mismo servidor. Un código creado en
una abre en la otra, y nadie en la mesa necesita la app para entrar.

| | Web | App de iPhone y iPad |
|---|---|---|
| Para usarla | Abres un enlace en cualquier teléfono o computadora | La instalas |
| Escanear, marcar, dividir, viajes | Sí | Sí |
| Enlaces compartidos | Abren en el navegador | Abren en la app |
| Navegación | Una página, a la que entras con un código | Pestañas: Inicio, Viajes y Tú |
| Actividad reciente de tus viajes | No | Sí |
| Notificaciones | No | Cuando alguien te paga o cierra un viaje |
| Funciona sin internet | No | No |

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
