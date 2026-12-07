/**
 * Every user-facing string in one place.
 *
 * The product ships in Spanish. Copy lives here rather than inline so that adding a second
 * locale later is a matter of writing a sibling object and choosing between
 * them, not sweeping eight files again.
 *
 * Voice: terse, lowercase-friendly, receipt-like. No exclamation marks, no
 * "¡Genial!". The paper is doing the talking.
 */
const ES = {
  // --- identity ---
  tagline: "** cada quien lo suyo **",

  // --- the name gate ---
  gateAsk: "HOLA, ME LLAMO",
  gateWhy: "Te recordamos en este dispositivo.",
  gateNamePlaceholder: "tu nombre",
  gateNameLabel: "Tu nombre",
  gateSubmit: "Soy yo →",
  gateFootnote: "tu nombre es como tus amigos ven quién pidió qué",
  gateNotListed: "¿No estás en la lista?",

  // --- dead links ---
  notFoundTitle: "Aquí no hay nada",
  notFoundBody: (what, code) => `No encontramos ${what} <b>${code}</b>.`,
  notFoundTab: "la cuenta",
  notFoundTrip: "el viaje",
  notFoundHint:
    "Quizá expiró, o el código tiene una letra distinta.<br />" +
    "Los códigos nunca llevan las letras O, I ni L, ni los dígitos 0 y 1.",
  retry: "Reintentar",
  startSomethingNew: "Empezar algo nuevo",

  // --- joining ---
  sharedACode: "¿Te compartieron un código?",
  codePlaceholder: "CÓDIGO",
  codeLabel: "Código de cuenta o viaje",
  join: "Entrar",
  joinHint:
    "Pega el enlace o escribe el código — 4 letras para una cuenta, 6 para un viaje.",

  // --- the three doors ---
  scan: "📸 Escanear la cuenta",
  scanSample: "📸 Probar con una cuenta de ejemplo",
  manual: "✍️ Anotar a mano",
  startTrip: "🧳 Empezar un viaje",
  orStartOne:
    "O empieza una: toma la foto,<br/>cada quien marca lo que pidió.",

  // --- trips ---
  tripNameLabel: "Nombre del viaje",
  tripTotalIn: "Totalizar todo en",
  tripSubmit: "Empezar el viaje →",
  cancel: "cancelar",
  yourTrips: "Tus viajes",
  tripFallbackName: "Viaje",

  // --- who paid whom ---
  // English got away with one verb slot for every direction. Spanish does not:
  // the person changes the conjugation, so each direction is written out.
  pay: {
    pays: {
      fromMe: (to) => `Le pagas a <b>${to}</b>`,
      toMe: (from) => `<b>${from}</b> te paga`,
      other: (f, t) => `<b>${f}</b> le paga a <b>${t}</b>`,
    },
    paid: {
      fromMe: (to) => `Le pagaste a <b>${to}</b>`,
      toMe: (from) => `<b>${from}</b> te pagó`,
      other: (f, t) => `<b>${f}</b> le pagó a <b>${t}</b>`,
    },
  },

  // --- the app's own screens ---
  sections: "Secciones",
  accountLabel: "Tu cuenta",
  nothingAssigned: "Todavía no tienes nada asignado",
  square: "Estás a mano ✓",
  youAreOwed: (amt) => `Te deben ${amt}`,
  youOwe: (amt) => `Debes ${amt}`,
  noTripsYet: "Todavía no hay viajes.",
  tripsBlurb:
    "Un viaje junta todas las cuentas de varios días — en cualquier moneda — " +
    "y se salda una sola vez al final.",
  setPayer: "Asignar quién pagó",
  claim: "Marcar",
  aReceipt: "Una cuenta",
  hasNoPayer: "no tiene quién la pagó",
  stillUnclaimed: (amt, trip) => `Quedan <b>${amt}</b> sin marcar en ${trip}`,
  theTrip: "El viaje",
  wasClosed: (name, by) => (by ? `<b>${by}</b> cerró <b>${name}</b>` : `Se cerró <b>${name}</b>`),
  nothingToReport: "Nada que reportar.",
  activityBlurb:
    "Los pagos, las cuentas sin pagador y lo que quede sin marcar aparecen " +
    "aquí cuando hay un viaje abierto.",

  // --- you & your account ---
  optionalAlways: "Opcional — siempre",
  deviceOnlyNote:
    "Aquí ves lo que ha pasado en este dispositivo: tus viajes abiertos y los " +
    "pagos entre quienes los comparten. No hace falta cuenta para nada de eso.",
  noAccountToJoin: "Sin cuenta para entrar",
  noAccountToSplit: "Sin cuenta para dividir",
  signIn: "Iniciar sesión",
  signInIsNative:
    "El inicio de sesión ocurre en la app de iOS — la hoja de Apple es código " +
    "nativo y no la vamos a imitar aquí.",
  backToStart: "Volver al inicio",
  lookingUpTrips: "Buscando tus viajes…",
  noHistoryYet:
    "Todavía nada. Los viajes que abras con la sesión iniciada aparecen aquí, " +
    "en el dispositivo que agarres.",
  signOut: "Cerrar sesión",
  deleteAccount: "Borrar tu cuenta",

  // --- bank details ---
  gettingPaidBack: "Para que te paguen",
  bank: "Banco",
  accountHolder: "Titular",
  accountNumber: "Número de cuenta",
  hide: "Ocultar",
  show: "Ver",
  bankNumberNote: "Se guarda en tu cuenta y solo lo ves tú hasta que lo mandes.",
  accountType: "Tipo de cuenta",
  checking: "Monetaria",
  savings: "Ahorro",
  saveBank: "Guardar estos datos",
  updateBank: "Actualizar estos datos",
  removeBank: "Quitar estos datos",
  bankIncomplete:
    "Banco, número de cuenta y titular: los tres. Un amigo no puede pagar a " +
    "media cuenta.",
  bankSaved: "Guardado. Mándaselos a quien te deba con el botón de abajo.",
  whereToSendIt: "A dónde mandarlo",
  copied: "Copiado ✓",

  // --- confirmations ---
  confirmRemoveBank: {
    title: "¿Quitar tus datos bancarios?",
    body: "La app olvida tu número de cuenta. Nada más de tu cuenta cambia.",
    confirm: "Quitarlos",
    cancel: "Dejarlos",
  },
  confirmDeleteAccount: {
    title: "¿Borrar tu cuenta?",
    body:
      "Tu nombre, tu historial y tu inicio de sesión se borran para siempre. " +
      "Las cuentas y viajes que compartiste se quedan donde están — otras " +
      "personas siguen saldando con ellos.",
    confirm: "Borrarla",
    cancel: "Conservar mi cuenta",
  },
  confirmSignOut: {
    title: "¿Cerrar sesión?",
    body:
      "Tus cuentas y viajes abiertos se quedan igual — los códigos siguen " +
      "funcionando, y todo lo demás también. Solo dejas de sincronizarlos aquí.",
    confirm: "Cerrar sesión",
    cancel: "Seguir con la sesión",
  },

  // --- joining context ---
  itemCount: (n) => `${n} ${n === 1 ? "ítem" : "ítems"}`,
  receiptCount: (n) => `${n} ${n === 1 ? "cuenta" : "cuentas"}`,
  aTab: "Una cuenta",
  aTrip: "un viaje",
  codeIs: (c) => `código ${c}`,
  nobodyPays: "Nadie paga por esta app — solo saca las cuentas.",
  beforeWeStart: "Antes de empezar",
  welcome: "Bienvenido",

  accountTagline: "** su cuenta, si la quiere **",
  accountPitch:
    "Una cuenta guarda tus viajes en todos los dispositivos que uses, y deja " +
    "que la app le recuerde a quien todavía te debe.",
  accountNeverRequired:
    "Entrar a una cuenta compartida nunca la necesita, y nunca la va a " +
    "necesitar. Un código, tu nombre, marcas lo que pediste — esa es la app " +
    "entera, sin sesión.",
  continueWithApple: "Continuar con Apple",

  // --- splitting a check ---
  readingReceipt: "Leyendo la cuenta…",
  starting: "Empezando…",
  adding: "Agregando…",
  joining: "Entrando…",
  announceClaim: (name, mine, amt) =>
    `${name} ${mine ? "liberado" : "marcado"}. Debes ${amt}.`,
  removeItem: "Quitar ítem",
  removeNamed: (n) => `Quitar ${n}`,
  nothingClaimedYet: "Nadie ha marcado nada — toca los ítems de arriba.",
  tipPercentLabel: (p) => `Propina ${p} por ciento`,
  sampleTab:
    "Cuenta de ejemplo — números de muestra. Empieza una real con 📸 Escanear " +
    "o ✍️ a mano.",
  demoParse:
    "Lectura de demo — agrega una llave de Gemini o Anthropic para escanear " +
    "cuentas reales",
  orJoinWithCode: (code) => `o entran con el código <b>${code}</b> en`,
  copyLink: "Copiar enlace",
  youAre: "Eres",
  addEachItem: "Agrega cada ítem y su precio ↓",
  tapItemsTo: (who) => `Toca ítems → <b>${who}</b>`,
  pickANameFirst: "Elige un nombre abajo y toca sus ítems ↓",
  tapWhatYouOrdered: "Toca todo lo que pediste ↓",
  itemNamePlaceholder: "nombre del ítem",
  itemPriceLabel: "precio del ítem",
  add: "Agregar",
  subtotal: "Subtotal",
  linesMismatch: (printed, lines) =>
    `La cuenta dice ${printed} — estas líneas suman ${lines}. Puede faltar una.`,
  tax: "Impuesto",
  tipWith: (p) => `Propina (${p}%)`,
  onPreTaxSubtotal: "sobre el subtotal sin impuesto",
  billTotal: "Total de la cuenta",
  remainingBalance: "Falta por marcar",
  percentClaimed: (p) => `${p}% de la cuenta marcada`,
  whoOwesWhat: "Quién debe qué",
  youOweLabel: (name) => `${name} — debes`,
  breakdown: (items, tax, tip) =>
    `${items} en ítems + ${tax} de impuesto + ${tip} de propina`,
  startANewTab: "Empezar otra cuenta",

  // --- the roster ("pass the pen") ---
  assignToFriends: "Asignar ítems a amigos",
  friendsName: "nombre del amigo",
  addFriend: "Agregar",
  doneAdding: "Listo",
  addFriendLabel: "Agregar amigo",
  doneAddingLabel: "Terminar de agregar",
  recent: "Recientes",
  addAFriend: "Agregar a alguien…",
  whosAtTheTable: "¿Quién está en la mesa?",
  doneStartAssigning: "Listo · empezar a asignar →",
  addEveryone:
    "Agrega a todos los de la mesa — incluso a los que no van a abrir la app.",
  loaded: "cargado",
  tapANameToLoad: "Toca un nombre para cargar el lápiz",
  openAddFriend: "Agregar a alguien",
  nothingClaimedShort: "Nada marcado",
  remaining: "Falta",
  settledShort: "Saldado",
  youOweShort: "Debes",

  // --- trips ---
  buildingSampleTrip: "Armando un viaje de ejemplo…",
  startingTheTrip: "Empezando el viaje…",
  findingTheTrip: "Buscando el viaje…",
  enterHowMuch: "Escribe cuánto se pagó.",
  pickTwoPeople: "Elige dos personas distintas.",
  overpayTitle: (over, from) => `Eso es ${over} más de lo que debe ${from}`,
  owesNothingTitle: (from) => `${from} no debe nada ahorita`,
  overpayBody: (from, owes, rec, over) =>
    `${from} debe ${owes}. Registrar ${rec} lo deja con ${over} a favor.`,
  owesNothingBody: (from, over) => `Registrar esto deja a ${from} con ${over} a favor.`,
  recordAnyway: "Registrarlo de todos modos",
  goBack: "Regresar",
  untitledReceipt: "Cuenta sin título",
  receiptWord: "Cuenta",
  splitNWays: (n) => `Dividida entre ${n}`,
  linesOnThisReceipt: "Líneas de esta cuenta",
  linesReference: "(referencia)",
  items: "Ítems",
  total: "Total",
  yourShare: "Lo tuyo",
  frontedBy: (who) => `La puso ${who}`,
  noPayerRecorded: "Sin pagador registrado",
  nobodyOnTripYet: "Todavía no hay nadie en el viaje — agrega gente en los ajustes.",
  noRateYet: "sin tipo de cambio",
  set: "Fijar",
  addRate: "Poner tipo de cambio",
  edit: "Editar",
  whereWasThis: "¿dónde fue esto?",
  merchantName: "nombre del lugar",
  receiptCurrency: "moneda de la cuenta",
  needsRateBanner: (cur) =>
    `Esta cuenta está en ${cur} y todavía no tiene tipo de cambio, así que ` +
    `queda fuera de los totales del viaje.`,
  splitThisOneBetween: "Dividir esta entre",
  nobodySelected: "Nadie seleccionado — esta cuenta no le cuenta a nadie.",
  tapWhatYouHad: "Toca lo que consumiste ↓",
  addEachLine: "Agrega cada línea y su precio ↓",
  lineItem: "línea",
  lineItemName: "nombre de la línea",
  lineItemPrice: "precio de la línea",
  taxOnThisReceipt: (cur) => `Impuesto de esta cuenta, en ${cur}`,
  linesMismatchTrip: (printed, lines) =>
    `La cuenta dice ${printed} antes de propina — estas líneas suman ${lines}. ` +
    `Puede faltar una.`,
  inBase: (base) => `en ${base}`,
  whoFrontedThis: "¿Quién puso esta?",
  nobodyLower: "nadie",
  removeThisReceipt: "Quitar esta cuenta",
  noReceiptsYet:
    "Todavía no hay cuentas. Escanea la primera abajo — puedes seguir " +
    "agregándolas todo el viaje.",
  theirShare: "lo suyo",
  yourShareShort: "lo tuyo",
  fronted: "la puso",
  paidBack: "devolvió",
  gotBack: "le devolvieron",
  nobodyClaimedAnything: "Nadie ha marcado nada todavía.",
  nothingToSettle: "Nada que saldar todavía.",
  person: "persona",
  people: "personas",
  undoThisPayment: "Deshacer este pago",
  tripClosedBanner:
    "✓ Este viaje está cerrado — todo lo de abajo es solo lectura. " +
    "Reábrelo abajo para hacer cambios.",
  sampleTrip:
    "Viaje de ejemplo — cuentas de muestra en dos monedas. Empieza uno real " +
    "cuando quieras.",
  tripTotal: "Total del viaje",
  receiptWordPlural: (n) => (n === 1 ? "cuenta" : "cuentas"),
  percentAssigned: (p) => `${p}% del viaje asignado`,
  everyLineSpokenFor: "✓ todo está asignado",
  nothingOnTripYet: "todavía no hay nada en el viaje",
  stillUnassigned: (amt) => `faltan ${amt} por asignar`,
  unassignedWarn: (amt) =>
    `Faltan ${amt} por asignar — quien lo pagó sigue de su bolsa hasta que ` +
    `alguien lo marque.`,
  ratesNeeded: (n) =>
    `${n} ${n === 1 ? "cuenta necesita" : "cuentas necesitan"} tipo de cambio — ` +
    `${n === 1 ? "ábrela" : "ábrelas"} abajo para ponerlo.`,
  receiptsOnThisTrip: "Cuentas de este viaje",
  addByHand: "✍️ Agregar a mano",
  settleUp: "Saldar",
  whoPaid: "Quién pagó",
  whoWasPaid: "A quién le pagaron",
  amountIn: (base) => `Monto en ${base}`,
  record: "Registrar",
  paymentsRecorded: "Pagos registrados",
  youreOwedLower: "te deben",
  youOweLower: "debes",
  totalWord: "total",
  finishTrip: "✓ Terminar el viaje",
  finishAnyway: "Terminar el viaje de todos modos",
  everyoneSquare: "Todos están a mano — ciérralo.",
  tripNameSetting: "Nombre del viaje",
  everythingTotalsIn: "Todo se totaliza en",
  changingRePrices: "Cambiar esto re-calcula cada cuenta al tipo de cambio de hoy.",
  onThisTrip: "En este viaje",
  nobodyPeriod: "Nadie.",
  justYouSoFar: "Solo tú por ahora.",
  addSomeone: "agregar a alguien",
  addSomeoneToTrip: "agregar a alguien a este viaje",
  addPeopleWhoHaventOpened:
    "Agrega a quienes todavía no han abierto el enlace para poder dividir " +
    "cuentas con ellos.",
  tripClosedReopen: "Este viaje está cerrado — reábrelo para hacer cambios.",
  nothingAssignedToYou: "No tienes nada asignado",
  youreSquareShort: "Estás a mano",
  youreOwedShort: "Te deben",
  removeLineTitle: (n) => (n ? `¿Quitar ${n}?` : "¿Quitar esta línea?"),
  removeLineBody: "Se le quita de esta cuenta a todos los del viaje.",
  removeIt: "Quitarla",
  keepIt: "Dejarla",

  // --- shared chrome ---
  yes: "Sí",
  cancelWord: "Cancelar",
  couldntReadImage: "No se pudo leer esa imagen.",
  linkCopied: "Enlace copiado ✓",

  // --- meta ---
  metaTitle: "Cuentas Cabales — escanea la cuenta, divide el total",
  metaDescription:
    "Toma una foto de la cuenta, cada quien marca lo que pidió y la app saca " +
    "los números — ítems, impuesto, propina y lo que falta. Empieza un viaje " +
    "para juntar cuentas de varios días y monedas, y salda una sola vez.",
  metaDescriptionShort:
    "Toma una foto de la cuenta, cada quien marca lo que pidió y la app saca " +
    "los números. Sin cuentas, solo un código.",

  shareThisTrip: "↗ Compartir este viaje",
  rejoinWithCode: (code) => `los demás entran cuando quieran con el código <b>${code}</b>`,
  staysOpen30Days: "queda abierto 30 días después del último cambio",
  shareTripText: (code) =>
    `Únete a nuestro viaje (${code}) — marca lo que consumiste en cada cuenta:`,
  shareTabText: (code) => `Únete a nuestra cuenta (${code}) y marca lo que pediste:`,

  needAName: "Necesitamos cómo llamarte — con el nombre basta.",
  whichOneAreYou: "¿Cuál eres tú?",
  onATrip: "¿Andas de viaje?",
  tripPitch:
    "Junta todas las cuentas de varios días, agrégalas sobre la marcha,<br/>" +
    "y salda una sola vez al final.",
  autoConverts: "Las cuentas en otras monedas se convierten solas.",
  seeSampleTab: "Ver una cuenta de ejemplo",
  seeSampleTrip: "Ver un viaje de ejemplo",
  codeLooksWrong:
    "Ese código no se ve bien — 4 letras para una cuenta, 6 para un viaje.",
  enterTheCode: "Escribe el código que te compartieron.",

  envBadgeTitle: "Entorno de pruebas — los datos aquí están separados de la app en vivo.",
  readingPhoto: "Leyendo la foto…",
  googleNotReady: "El inicio con Google todavía no está conectado. Apple ya funciona.",
  signInFailed: "Ese inicio de sesión no funcionó. Inténtalo otra vez.",
  removeItemTitle: (n) => (n ? `¿Quitar ${n}?` : "¿Quitar este ítem?"),
  removeItemBody: "Se le quita de la cuenta a todos los de la mesa.",
  giveItemName: "Ponle nombre al ítem.",
  itemNeedsPrice: "El ítem necesita un precio mayor que cero.",
  undoPaymentTitle: "¿Deshacer este pago?",
  undoPaymentBody: "La deuda vuelve a la cuenta como si nunca se hubiera pagado.",
  finishAnywayTitle: "¿Terminar de todos modos?",
  finishTripTitle: "¿Terminar este viaje?",
  everyoneSquareBody: "Todos están a mano. El viaje queda de solo lectura hasta que lo reabras.",
  finishAnywayConfirm: "Terminar de todos modos",
  finishTripConfirm: "Terminar el viaje",
  taxNeedsNumber: "El impuesto tiene que ser un número, como 12.50.",
  rateHelp: "Escribe cuántas unidades locales compra una unidad de la moneda del viaje.",
  giveLineName: "Ponle nombre a la línea.",
  lineNeedsPrice: "La línea necesita un precio mayor que cero.",
  removeReceiptTitle: (n) => (n ? `¿Quitar ${n}?` : "¿Quitar esta cuenta?"),
  removeReceiptBody: "Todas sus líneas, y lo que marcó cada quien, salen del viaje.",
  rePricedBody: "Cada cuenta se vuelve a calcular al tipo de cambio de hoy.",
  typeANameToAdd: "Escribe un nombre para agregar a alguien.",
  removeMemberBody: "Lo que haya marcado vuelve a quedar sin asignar, y su parte del saldo desaparece.",
  removeThem: "Quitarlo",
  keepThem: "Dejarlo",
  assignForEveryone: "🖊 Yo asigno por todos",
  assigningDone: "✓ Asignando por la mesa — listo",
  paidByShort: (who) => ` · pagó ${who}`,
  noPayerShort: "sin pagador",
  receiveOnly: "solo para recibir",
  referenceOnly: "solo de referencia — se divide en partes iguales",
  reopenTrip: "reabrir el viaje",
  typedIn: "a mano",
  shareThisTab: "↗ Compartir esta cuenta",
  addItemToggle: "+ agregar ítem",

  // --- dates and counts ---
  locale: "es",
  justNow: "ahorita",
  ago: (n, unit) => `hace ${n} ${unit}`,

  // --- status lines on a tab ---
  byItem: "Por artículo",
  evenly: "Dividir en iguales",
  inEqualParts: "En partes iguales",
  fewerPeople: "menos personas",
  morePeople: "más personas",
  each: "cada uno",
  evenExtra: (n, amount) => (n === 1 ? `1 persona pone ${amount}` : `${n} personas ponen ${amount}`),
  tapIfYours: "toca si es tuyo",
  claimedByLabel: (names) => (names.length ? `, marcado por ${names.join(", ")}` : ", sin marcar"),
  fullyClaimed: "✓ Todo marcado — no queda nada suelto en esta cuenta",
  claimedOf: (done, total, n) => `${done} de ${total} · ${n === 1 ? "falta 1 ítem" : `faltan ${n} ítems`}`,
  itemsLeft: (n) => (n === 1 ? "falta 1" : `faltan ${n}`),
  allAssigned: "✓ todo asignado",
  undo: "↶ deshacer",
  alreadyAtTable: (name) => `${name} ya está en la mesa`,
  removeItemConfirm: "Quitarlo",
  keepItem: "Dejarlo",
  tabFooter: (code) => `cuenta ${code} · se actualiza sola`,

  // --- status lines on a trip ---
  youWord: "Tú",
  splitWaysShort: (n) => `entre ${n}`,
  percentClaimedShort: (p) => `${p}% marcado`,
  marketRate: (date) => `tipo de cambio del mercado${date ? `, fijado el ${date}` : ""}`,
  addLineToggle: "+ agregar línea",
  addReceipt: "📸 Agregar una cuenta",
  unpaidWarn: (amt) => `${amt} en cuentas no tienen quién las pagó, así que el saldo de abajo está incompleto.`,
  ledgerKey: "+ le deben &nbsp;·&nbsp; − debe",
  markPaid: "✓ Marcar como pagado",
  paidStamp: "PAGADO ✓",
  recordAPayment: "registrar un pago",
  paidArrow: "le pagó a",
  consumedPaid: (owed, paid) => `consumiste ${owed} · pusiste ${paid}`,
  everyoneSquareMark: "✓ TODOS A MANO",
  tripClosedMark: "✓ VIAJE CERRADO",
  closedByShort: (who) => ` · lo cerró ${who}`,
  paymentsOutstanding: (n) => (n === 1 ? "falta 1 pago" : `faltan ${n} pagos`),
  unclaimedStays: (amt) => `${amt} sin marcar se quedan con quien los pagó`,
  finishLooseBody: (loose) => {
    const text = loose.join(", y ");
    return `${text[0].toUpperCase()}${text.slice(1)}.\nEl viaje queda de solo lectura hasta que lo reabras.`;
  },
  notYet: "Todavía no",
  undoPaymentConfirm: "Deshacerlo",
  leaveIt: "Dejarlo",
  tripSettings: "Ajustes y personas",
  tripFooter: (code, closed) => `viaje ${code} · ${closed ? "cerrado" : "se actualiza solo"}`,
  rereadTitle: (cur) => `¿Leer esta cuenta en ${cur}?`,
  rereadBody: (cur) =>
    `Los precios no cambian: 45.00 sigue siendo 45.00. Se leen como ${cur}, ` +
    `no se convierten, así que el total del viaje sí cambia.`,
  rereadConfirm: (cur) => `Sí, está en ${cur}`,
  keepCurrency: (cur) => `Dejar ${cur}`,
  rebaseTitle: (cur) => `¿Totalizar todo en ${cur}?`,
  rebaseTyped: (n) =>
    n === 1
      ? "Una cuenta tiene un tipo de cambio escrito a mano. Se reemplaza por el del mercado de hoy."
      : `${n} cuentas tienen un tipo de cambio escrito a mano. Se reemplazan por el del mercado de hoy.`,
  useCurrency: (cur) => `Usar ${cur}`,
  removeMemberTitle: (name) => `¿Quitar a ${name} de este viaje?`,

  // --- account, when it is switched on ---
  bankBlurb:
    "Un número de cuenta <b>solo para recibir</b>: la app nunca mueve dinero. " +
    "Guárdalo para mandárselo a un amigo en un toque.",
  whichBank: "qué banco",
  nameOnAccount: "el nombre en la cuenta",
  sendBank: "↗ Mandar mis datos de pago",
  signedInWith: (provider) => `sesión iniciada con ${provider}`,
  signedIn: "sesión iniciada",
  accountFooter: "la cuenta es opcional · el código no",

  // --- the website's pitch (not shown in the app) ---
  navHome: "Inicio",
  navTrips: "Viajes",
  navYou: "Tú",
  newTrip: "+ NUEVO VIAJE",
  activity: "Actividad",
  footer: "cuentas cabales · cada quien lo suyo",
  accountTagline: "** su cuenta **",
  tripNamePlaceholder: "Guatemala 2026",
  promiseNoAccounts: "Sin cuentas",
  promiseNoDownload: "Sin descargas",
  promiseJustACode: "Solo un código",
  // --- errors ---
  noConnection: "No hay conexión. Revisa tu internet e inténtalo de nuevo.",
  somethingFailed: "Algo falló. Inténtalo de nuevo.",
  // What the server says, and what we show. `{}` stands for a name or a number.
  serverErrors: {
    "A name is required.": "Escribe un nombre.",
    "Set your name first.": "Primero escribe tu nombre.",
    "Give the person a name.": "Escribe el nombre de la persona.",
    "Give the trip a name.": "Ponle nombre al viaje.",
    "No tab with that code.": "No hay ninguna cuenta con ese código.",
    "No trip with that code — it may have expired.": "No hay ningún viaje con ese código. Puede que haya vencido.",
    "Too many people are editing this tab at once. Try that again.": "Hay mucha gente editando la cuenta a la vez. Inténtalo de nuevo.",
    "Too many people are editing this trip at once. Try that again.": "Hay mucha gente editando el viaje a la vez. Inténtalo de nuevo.",
    "Item not found.": "Ese ítem ya no está.",
    "Item needs a name and a sensible price.": "El ítem necesita un nombre y un precio válido.",
    "Pick who to assign to.": "Elige a quién asignárselo.",
    "That's a lot of friends — the roster is full.": "Ya no caben más personas en la mesa.",
    "The roster is full.": "Ya no caben más personas en la mesa.",
    "This trip is closed. Reopen it to make changes.": "Este viaje está cerrado. Reábrelo para hacer cambios.",
    "We don't have exchange rates for that currency.": "No tenemos tipo de cambio para esa moneda.",
    "That exchange rate doesn't look right.": "Ese tipo de cambio no parece correcto.",
    "This receipt is already in {} — it needs no exchange rate.": "Esta cuenta ya está en {}. No necesita tipo de cambio.",
    "A trip tops out at {} people.": "Un viaje admite hasta {} personas.",
    "A trip tops out at {} receipts.": "Un viaje admite hasta {} cuentas.",
    "A receipt tops out at {} lines.": "Una cuenta admite hasta {} líneas.",
    "Someone on this trip is already called {}.": "Ya hay alguien en este viaje que se llama {}.",
    "That person isn't on this trip.": "Esa persona no está en este viaje.",
    "That person is on a receipt already — unclaim their items first.": "Esa persona ya está en una cuenta. Primero desmarca lo suyo.",
    "That receipt is no longer on this trip.": "Esa cuenta ya no está en este viaje.",
    "Both people need to be on this trip.": "Las dos personas tienen que estar en el viaje.",
    "That's the same person.": "Es la misma persona.",
    "Enter how much was paid.": "Escribe cuánto se pagó.",
    "That payment is already gone.": "Ese pago ya no está.",
    "No line items found on that photo. Try a straighter, closer shot of the receipt.": "No encontramos ítems en la foto. Tómala más recta y más de cerca.",
    "Couldn't read that receipt just now. Give it a moment and try again.": "No pudimos leer la cuenta. Espera un momento e inténtalo de nuevo.",
    "The reader couldn't make out any text. Try a straighter, closer photo.": "No se distingue el texto. Toma la foto más recta y más de cerca.",
    "The receipt reader is busy right now — your photo is fine. Give it a moment and tap again.": "El lector está ocupado; tu foto está bien. Espera un momento y vuelve a tocar.",
    "We've hit the reading limit for now. Wait a minute and try again.": "Llegamos al límite de lecturas por ahora. Espera un minuto e inténtalo de nuevo.",
    "That's a lot of photos from one connection. Type the bill in by hand, or scan again in an hour.": "Son muchas fotos desde la misma conexión. Anota la cuenta a mano o escanea otra vez en una hora.",
    "That's a lot of photos from one connection. Type the bill in by hand, or scan again tomorrow.": "Son muchas fotos desde la misma conexión. Anota la cuenta a mano o escanea otra vez mañana.",
    "The reader declined this image. Try a clearer photo of just the receipt.": "El lector no aceptó la imagen. Toma una foto clara solo de la cuenta.",
    "No transcription came back. Try again with a clearer photo.": "No salió nada de la foto. Inténtalo con una más clara.",
    "Expected a base64 data URL image (jpeg/png/webp/gif).": "Ese archivo no es una foto que podamos leer.",
    "That image didn't decode. Try taking the photo again.": "No pudimos abrir la imagen. Vuelve a tomar la foto.",
    "That doesn't look like a {} photo. Try taking it again.": "No pudimos abrir la imagen. Vuelve a tomar la foto.",
    "Something went wrong on the server.": "Algo falló de nuestro lado. Inténtalo de nuevo.",
    "That sign-in didn't check out — try again.": "No pudimos confirmar tu sesión. Inténtalo de nuevo.",
    "Sign in to see your history.": "Inicia sesión para ver tu historial.",
    "Sign in first to save where you get paid back.": "Inicia sesión para guardar dónde te pagan.",
    "Bank, account number and the account holder's name are all needed.": "Faltan datos: banco, número de cuenta y titular.",
    "You're not signed in.": "No has iniciado sesión.",
  },
};

export const S = ES;
