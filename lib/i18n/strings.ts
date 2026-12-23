import type { ErrorCode } from "@/lib/errors";
import type { SheetWords } from "@/lib/pdf/sheet";
import type { LanguageCode } from "./languages";

const en = {
  disclaimer: "This is not legal, medical, or immigration advice. Confirm with the issuing office before submitting.",
  tagline: "Paper forms, in your language.",
  intro:
    "Take a photo of a form. FormBridge explains each question, asks for your answers in your language, and gives you a filled form to print.",
  chooseLanguage: "Choose your language",
  whiteTitle: "The form",
  whiteText: "Two AI readers check every question against your paper. Where they disagree, you decide.",
  canaryTitle: "Your words",
  canaryText: "Nothing goes on the form unless you said it. Each answer shows the words it came from.",
  pinkTitle: "Only you",
  pinkText: "Signatures, promises and permissions stay empty. You get a list of them to read first.",
  changeLanguage: "Change language",
  startOver: "Start over",
  startOverConfirm: "Delete this form and your answers from this device?",
  goBack: "Go back",
  tryAgain: "Try again",
  page: "Page",

  addTitle: "Add your form",
  addHelp: "Up to 3 pages. Lay the paper flat, in good light, with all four corners in the picture.",
  takePhoto: "Take a photo",
  chooseFile: "Choose a photo or PDF",
  addAnother: "Add another page",
  opening: "Opening the file…",
  turn: "Turn",
  remove: "Remove",
  uprightQuestion: "Are the words the right way up?",
  readMyForm: "Read my form",
  whatIsSent:
    "To read your form, FormBridge sends pictures of its pages and your answers to Gemini, an AI made by Google. FormBridge keeps no copy. Your finished form is made on this device.",
  freeNotice:
    "This free demo is not private. Google may use what you send to improve its products, and people may read it.",
  freePromise: "This form shows no real personal details, and I will use made-up answers.",
  freeAnswers: "This free demo is not private. Use made-up answers.",
  orSample: "No form at hand? Try one of ours.",
  sampleNote: "Some are real US government forms. The others are made up for testing.",

  readingTitle: "Reading your form",
  readingHelp:
    "Two readers work on each page. The second one reads it again, without seeing the first one's answers. A full page can take a minute or two.",
  firstReader: "First reader",
  secondReader: "Second reader",
  finding: "Finding the questions",
  foundCount: "{n} questions found",
  turning: "Turning the page the right way up",
  checking: "Checking every question against the paper",
  checkedAll: "Every question checked",
  checkFailed: "Could not check this page",
  waiting: "Waiting",
  busyNow: "The AI service is busy. This takes a little longer.",
  removePage: "Remove this page and go on",

  reviewTitle: "Check what we read",
  reviewDecide: "The two readers did not agree everywhere. Look at your paper and decide.",
  reviewAllGood: "Both readers agree on every question.",
  lookAtThese: "Look at these",
  readersAgree: "Both readers agree",
  readersDisagree: "The readers disagree",
  cannotRead: "Hard to read",
  notChecked: "Not checked",
  onlySecond: "Only the second reader saw this",
  firstReading: "First reading",
  secondReading: "Second reading",
  differsValue: "They read the writing here in two ways.",
  differsOptions: "They see different choices here.",
  differsFiller: "They see it differently who fills this in.",
  differsRequired: "They see it differently whether this has to be filled in.",
  oneForAll: "Your choice counts for all {n} questions in this part.",
  nothingWritten: "Nothing written",
  fillerYou: "You",
  fillerOther: "Someone else",
  notRequired: "Not required",
  useThis: "Use this",
  keepIt: "Keep it",
  removeIt: "Remove it",
  addIt: "Add it",
  leaveItOut: "Leave it out",
  askMe: "Ask me about it",
  decided: "You decided",
  alreadyWritten: "Already written on the paper",
  sure: "Clear",
  someDoubt: "Some doubt",
  unsure: "Unsure",
  required: "Required",
  noPlace: "We could not find where this goes on the page",
  decoyWarning:
    "The second reader was careless on this form. It approved a question that is not there. Compare everything with your paper.",
  aiTextFound: "This form has text written to give orders to AI tools. We ignored it. Ask the office why it is there.",
  startQuestions: "Start the questions",

  onlyYou: "Only you can do these",
  onlyYouIntro:
    "FormBridge does not sign or agree to anything for you. Read each one first. You can ask the office to explain it before you sign.",
  signHere: "Sign by hand",
  agreeHere: "Read it, then decide",
  secretHere: "Do not share this with anyone",
  someoneElse: "For someone else to fill in",
  someoneElseIntro: "The form gives these parts to another person or office. Leave them empty and take the form to them.",

  answeredCount: "{done} of {total} answered",
  onYourForm: "On your form",
  yourAnswer: "Your answer",
  send: "Send",
  dontKnow: "I don't know",
  skipThis: "Skip this question",
  whatDoesItMean: "What does this mean?",
  noExplanation: "The explanation is not ready yet.",
  nextQuestion: "Writing the next question…",
  youSaid: "You said",
  allAsked: "That was the last question.",
  checkMyAnswers: "Check my answers",
  stopHere: "Stop here and see my form",

  yourAnswers: "Your answers",
  change: "Change",
  save: "Save",
  cancel: "Cancel",
  leaveBlank: "Leave blank",
  show: "Show",
  hide: "Hide",
  yes: "Yes",
  no: "No",
  stillBlank: "Still blank",
  doesNotApply: "Does not apply to you",
  checkSpelling: "Compare the spelling with your ID",
  alreadyOnForm: "Already on the form",
  writeByHand: "Write this in by hand. It did not fit, or we could not find its place.",
  badValue: "That does not fit this question. Check it and try again.",

  finishTitle: "Your form is ready to print",
  finishTitleOpen: "Your form so far",
  finishHelp: "Check each answer. Then download the form, print it, and sign it by hand.",
  download: "Download the form",
  makingPdf: "Making your PDF…",
  notSent: "Nothing was sent to the office. You hand in the form yourself.",
  backToQuestions: "Back to the questions",
  timeAndCost: "Time and cost of this form",
  callsMade: "AI calls",
  timeWorking: "Time waiting for the AI",
  costTotal: "Cost",
  costFree: "Free. On the paid plan it would be about {price}.",
  costUnknown: "Unknown",
  fromCache: "stored answers",

  sheetTitle: "Your answer sheet",
  sheetForYou: "This page is for you. Do not hand it in.",
} as const;

export type StringKey = keyof typeof en;
export type Strings = Record<StringKey, string>;

const es: Strings = {
  disclaimer:
    "Esto no es asesoría legal, médica ni de inmigración. Confirme con la oficina que emitió el formulario antes de entregarlo.",
  tagline: "Formularios en papel, en su idioma.",
  intro:
    "Tome una foto de un formulario. FormBridge le explica cada pregunta, le pide las respuestas en su idioma y le da el formulario lleno para imprimir.",
  chooseLanguage: "Elija su idioma",
  whiteTitle: "El formulario",
  whiteText: "Dos lectores de IA comparan cada pregunta con su papel. Donde no coinciden, usted decide.",
  canaryTitle: "Sus palabras",
  canaryText: "Nada va al formulario si usted no lo dijo. Cada respuesta muestra las palabras de donde salió.",
  pinkTitle: "Solo usted",
  pinkText: "Las firmas, promesas y permisos quedan vacíos. Usted recibe una lista para leerlos primero.",
  changeLanguage: "Cambiar idioma",
  startOver: "Empezar de nuevo",
  startOverConfirm: "¿Borrar este formulario y sus respuestas de este dispositivo?",
  goBack: "Volver",
  tryAgain: "Intentar de nuevo",
  page: "Página",

  addTitle: "Agregue su formulario",
  addHelp: "Hasta 3 páginas. Ponga el papel plano, con buena luz y con las cuatro esquinas en la foto.",
  takePhoto: "Tomar una foto",
  chooseFile: "Elegir una foto o un PDF",
  addAnother: "Agregar otra página",
  opening: "Abriendo el archivo…",
  turn: "Girar",
  remove: "Quitar",
  uprightQuestion: "¿Las palabras están al derecho?",
  readMyForm: "Leer mi formulario",
  whatIsSent:
    "Para leer su formulario, FormBridge envía fotos de las páginas y sus respuestas a Gemini, una IA de Google. FormBridge no guarda ninguna copia. Su formulario terminado se crea en este dispositivo.",
  freeNotice:
    "Esta demostración gratuita no es privada. Google puede usar lo que usted envíe para mejorar sus productos, y puede haber personas que lo lean.",
  freePromise: "Este formulario no muestra datos personales reales, y voy a usar respuestas inventadas.",
  freeAnswers: "Esta demostración gratuita no es privada. Use respuestas inventadas.",
  orSample: "¿No tiene un formulario a mano? Pruebe uno de los nuestros.",
  sampleNote: "Algunos son formularios reales del gobierno de EE. UU. Los demás son inventados para hacer pruebas.",

  readingTitle: "Leyendo su formulario",
  readingHelp:
    "Dos lectores trabajan en cada página. El segundo la lee de nuevo, sin ver las respuestas del primero. Una página llena puede tardar uno o dos minutos.",
  firstReader: "Primer lector",
  secondReader: "Segundo lector",
  finding: "Buscando las preguntas",
  foundCount: "{n} preguntas encontradas",
  turning: "Poniendo la página al derecho",
  checking: "Comparando cada pregunta con el papel",
  checkedAll: "Todas las preguntas revisadas",
  checkFailed: "No se pudo revisar esta página",
  waiting: "Esperando",
  busyNow: "El servicio de IA está ocupado. Esto tarda un poco más.",
  removePage: "Quitar esta página y seguir",

  reviewTitle: "Revise lo que leímos",
  reviewDecide: "Los dos lectores no coincidieron en todo. Mire su papel y decida.",
  reviewAllGood: "Los dos lectores coinciden en todas las preguntas.",
  lookAtThese: "Mire estas",
  readersAgree: "Los dos lectores coinciden",
  readersDisagree: "Los lectores no coinciden",
  cannotRead: "Difícil de leer",
  notChecked: "Sin revisar",
  onlySecond: "Solo el segundo lector vio esto",
  firstReading: "Primera lectura",
  secondReading: "Segunda lectura",
  differsValue: "Leyeron de dos maneras lo que está escrito aquí.",
  differsOptions: "Ven opciones diferentes aquí.",
  differsFiller: "No coinciden en quién llena esto.",
  differsRequired: "No coinciden en si esto es obligatorio.",
  oneForAll: "Su elección vale para las {n} preguntas de esta parte.",
  nothingWritten: "Nada escrito",
  fillerYou: "Usted",
  fillerOther: "Otra persona",
  notRequired: "No es obligatorio",
  useThis: "Usar esta",
  keepIt: "Dejarla",
  removeIt: "Quitarla",
  addIt: "Agregarla",
  leaveItOut: "No agregarla",
  askMe: "Pregúnteme",
  decided: "Usted decidió",
  alreadyWritten: "Ya está escrito en el papel",
  sure: "Claro",
  someDoubt: "Con alguna duda",
  unsure: "Poco seguro",
  required: "Obligatorio",
  noPlace: "No encontramos dónde va esto en la página",
  decoyWarning:
    "El segundo lector no tuvo cuidado con este formulario. Aprobó una pregunta que no existe. Compare todo con su papel.",
  aiTextFound:
    "Este formulario tiene un texto escrito para dar órdenes a programas de IA. No le hicimos caso. Pregunte en la oficina por qué está ahí.",
  startQuestions: "Empezar las preguntas",

  onlyYou: "Esto solo lo puede hacer usted",
  onlyYouIntro:
    "FormBridge no firma ni acepta nada por usted. Lea cada punto primero. Puede pedir en la oficina que se lo expliquen antes de firmar.",
  signHere: "Firme a mano",
  agreeHere: "Léalo y después decida",
  secretHere: "No comparta esto con nadie",
  someoneElse: "Para que lo llene otra persona",
  someoneElseIntro:
    "El formulario deja estas partes a otra persona u oficina. Déjelas en blanco y lléveles el formulario.",

  answeredCount: "{done} de {total} respondidas",
  onYourForm: "En su formulario",
  yourAnswer: "Su respuesta",
  send: "Enviar",
  dontKnow: "No lo sé",
  skipThis: "Saltar esta pregunta",
  whatDoesItMean: "¿Qué significa esto?",
  noExplanation: "La explicación todavía no está lista.",
  nextQuestion: "Escribiendo la siguiente pregunta…",
  youSaid: "Usted dijo",
  allAsked: "Esa fue la última pregunta.",
  checkMyAnswers: "Revisar mis respuestas",
  stopHere: "Parar aquí y ver mi formulario",

  yourAnswers: "Sus respuestas",
  change: "Cambiar",
  save: "Guardar",
  cancel: "Cancelar",
  leaveBlank: "Dejar en blanco",
  show: "Mostrar",
  hide: "Ocultar",
  yes: "Sí",
  no: "No",
  stillBlank: "Todavía en blanco",
  doesNotApply: "No se aplica a usted",
  checkSpelling: "Compare la escritura con su identificación",
  alreadyOnForm: "Ya está en el formulario",
  writeByHand: "Escriba esto a mano. No cabía, o no encontramos su lugar.",
  badValue: "Eso no corresponde a esta pregunta. Revíselo e intente de nuevo.",

  finishTitle: "Su formulario está listo para imprimir",
  finishTitleOpen: "Su formulario hasta ahora",
  finishHelp: "Revise cada respuesta. Después descargue el formulario, imprímalo y fírmelo a mano.",
  download: "Descargar el formulario",
  makingPdf: "Creando su PDF…",
  notSent: "No se envió nada a la oficina. Usted entrega el formulario.",
  backToQuestions: "Volver a las preguntas",
  timeAndCost: "Tiempo y costo de este formulario",
  callsMade: "Llamadas a la IA",
  timeWorking: "Tiempo de espera por la IA",
  costTotal: "Costo",
  costFree: "Gratis. En el plan de pago sería alrededor de {price}.",
  costUnknown: "Desconocido",
  fromCache: "respuestas guardadas",

  sheetTitle: "Su hoja de respuestas",
  sheetForYou: "Esta hoja es para usted. No la entregue.",
};

type ErrorText = { title: string; help: string };

const errorsEn: Record<ErrorCode, ErrorText> = {
  unsupported_file: {
    title: "We can't open this kind of file",
    help: "Use a photo (JPEG, PNG, GIF or WebP) or a PDF.",
  },
  heic_photo: {
    title: "This photo is in Apple's HEIC format",
    help: "Open FormBridge on your iPhone and pick the photo there, or save the photo as JPEG first.",
  },
  file_too_big: { title: "This file is too big", help: "Take a new photo, or choose a smaller file." },
  too_many_pages: {
    title: "FormBridge reads up to 3 pages at a time",
    help: "Choose only the pages you have to fill in, and try again.",
  },
  locked_pdf: {
    title: "This PDF is locked with a password",
    help: "Open it with the password, save a copy without one, and use the copy. A photo of the paper works too.",
  },
  broken_file: { title: "This file is damaged", help: "Download it again, or take a photo of the paper." },
  not_a_form: {
    title: "This doesn't look like a form",
    help: "We need a page with places to write, tick or sign.",
  },
  unreadable: {
    title: "We can't read this page",
    help: "Take the photo again in better light, without shadows or glare, and hold the phone still.",
  },
  sideways: {
    title: "We couldn't turn this page the right way up",
    help: "Go back and use the Turn button until the words are upright.",
  },
  model_timeout: { title: "This took too long", help: "Your form is still here. Try again." },
  malformed_output: {
    title: "The AI gave an answer we couldn't use, twice",
    help: "We threw it away instead of guessing. Your form is still here. Try again.",
  },
  declined: {
    title: "The AI would not work on this page",
    help: "This can happen by mistake. Try again, or ask someone you trust to help you with this form.",
  },
  busy: { title: "The AI service is busy", help: "Wait a minute, then try again. Your form is still here." },
  no_api_key: {
    title: "The AI is not connected",
    help: "Whoever runs this site needs to add a working Gemini API key.",
  },
  region: {
    title: "This demo can't run in your country",
    help: "It uses a free AI service, and the rules of that service do not allow it there.",
  },
  daily_limit: {
    title: "This site has reached its limit for today",
    help: "It uses an AI service with a daily limit. Try again tomorrow.",
  },
  session_expired: {
    title: "This conversation can't be continued",
    help: "Your answers are still here. Start the questions again to go on from where you were.",
  },
  bad_request: { title: "We couldn't use that", help: "Go back one step and try again." },
  offline: { title: "We lost the connection", help: "Check your internet, then try again. Your answers are still here." },
  unexpected: { title: "Something went wrong on our side", help: "Your form is still here. Try again." },
};

const errorsEs: Record<ErrorCode, ErrorText> = {
  unsupported_file: {
    title: "No podemos abrir este tipo de archivo",
    help: "Use una foto (JPEG, PNG, GIF o WebP) o un PDF.",
  },
  heic_photo: {
    title: "Esta foto está en el formato HEIC de Apple",
    help: "Abra FormBridge en su iPhone y elija la foto ahí, o guarde primero la foto como JPEG.",
  },
  file_too_big: { title: "Este archivo es demasiado grande", help: "Tome otra foto o elija un archivo más pequeño." },
  too_many_pages: {
    title: "FormBridge lee hasta 3 páginas a la vez",
    help: "Elija solo las páginas que tiene que llenar e intente de nuevo.",
  },
  locked_pdf: {
    title: "Este PDF está protegido con contraseña",
    help: "Ábralo con la contraseña, guarde una copia sin ella y use la copia. También sirve una foto del papel.",
  },
  broken_file: { title: "Este archivo está dañado", help: "Descárguelo otra vez o tome una foto del papel." },
  not_a_form: {
    title: "Esto no parece un formulario",
    help: "Necesitamos una página con espacios para escribir, marcar o firmar.",
  },
  unreadable: {
    title: "No podemos leer esta página",
    help: "Tome la foto otra vez con mejor luz, sin sombras ni reflejos, y sin mover el teléfono.",
  },
  sideways: {
    title: "No pudimos poner esta página al derecho",
    help: "Vuelva atrás y use el botón Girar hasta que las palabras estén al derecho.",
  },
  model_timeout: { title: "Esto tardó demasiado", help: "Su formulario sigue aquí. Intente de nuevo." },
  malformed_output: {
    title: "La IA dio dos veces una respuesta que no pudimos usar",
    help: "La descartamos en lugar de adivinar. Su formulario sigue aquí. Intente de nuevo.",
  },
  declined: {
    title: "La IA no quiso trabajar con esta página",
    help: "A veces pasa por error. Intente de nuevo o pida ayuda a alguien de confianza.",
  },
  busy: {
    title: "El servicio de IA está ocupado",
    help: "Espere un minuto e intente de nuevo. Su formulario sigue aquí.",
  },
  no_api_key: {
    title: "La IA no está conectada",
    help: "La persona que administra este sitio debe agregar una clave válida de la API de Gemini.",
  },
  region: {
    title: "Esta demostración no puede funcionar en su país",
    help: "Usa un servicio gratuito de IA, y las reglas de ese servicio no lo permiten allí.",
  },
  daily_limit: {
    title: "Este sitio llegó a su límite de hoy",
    help: "Usa un servicio de IA con un límite diario. Intente de nuevo mañana.",
  },
  session_expired: {
    title: "No se puede continuar esta conversación",
    help: "Sus respuestas siguen aquí. Empiece las preguntas otra vez para seguir donde estaba.",
  },
  bad_request: { title: "No pudimos usar eso", help: "Vuelva un paso atrás e intente de nuevo." },
  offline: {
    title: "Se perdió la conexión",
    help: "Revise su internet e intente de nuevo. Sus respuestas siguen aquí.",
  },
  unexpected: { title: "Algo falló de nuestro lado", help: "Su formulario sigue aquí. Intente de nuevo." },
};

/** Languages without a table yet use English buttons. Questions and explanations are still translated. */
const TABLES: Partial<Record<LanguageCode, { strings: Strings; errors: Record<ErrorCode, ErrorText> }>> = {
  en: { strings: en, errors: errorsEn },
  es: { strings: es, errors: errorsEs },
};

export type Translate = (key: StringKey, values?: Record<string, string | number>) => string;

export function translator(language: LanguageCode): Translate {
  const strings = TABLES[language]?.strings ?? en;
  return (key, values) => strings[key].replace(/\{(\w+)\}/g, (_, name: string) => String(values?.[name] ?? ""));
}

export const errorText = (language: LanguageCode, code: ErrorCode): ErrorText =>
  (TABLES[language]?.errors ?? errorsEn)[code];

/** The language the buttons are in, for screen readers and text direction. */
export const interfaceLanguage = (language: LanguageCode): LanguageCode => (TABLES[language] ? language : "en");

export const ENGLISH_DISCLAIMER = en.disclaimer;

export function sheetWords(language: LanguageCode): SheetWords {
  const t = translator(language);
  return {
    title: t("sheetTitle"),
    forYou: t("sheetForYou"),
    page: t("page"),
    yourAnswers: t("yourAnswers"),
    onlyYou: t("onlyYou"),
    onlyYouIntro: t("onlyYouIntro"),
    signHere: t("signHere"),
    agreeHere: t("agreeHere"),
    secretHere: t("secretHere"),
    someoneElse: t("someoneElse"),
    someoneElseIntro: t("someoneElseIntro"),
    stillBlank: t("stillBlank"),
    checkSpelling: t("checkSpelling"),
    alreadyOnForm: t("alreadyOnForm"),
    writeByHand: t("writeByHand"),
    disclaimer: t("disclaimer"),
  };
}
