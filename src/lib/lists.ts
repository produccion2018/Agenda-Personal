/**
 * Listas y checklist: categorías, plantillas y cálculos compartidos entre servidor y pantalla.
 * Las plantillas solo sugieren elementos: el usuario puede editarlos, borrarlos o agregar más.
 */

export const LIST_CATEGORIES = {
  general: { label: "General", icon: "📝" },
  viaje: { label: "Viaje", icon: "🧳" },
  compras: { label: "Compras", icon: "🛒" },
  hogar: { label: "Hogar", icon: "🏠" },
  trabajo: { label: "Trabajo", icon: "💼" },
  salud: { label: "Salud", icon: "💊" },
  eventos: { label: "Eventos", icon: "🎉" },
  otros: { label: "Otros", icon: "📌" },
} as const;
export type ListCategory = keyof typeof LIST_CATEGORIES;

export type TripOptions = {
  destination?: string;
  days?: number;
  bags?: number;
  bagType?: "valija_grande" | "valija_mediana" | "valija_chica" | "mochila" | "bolso";
  carryOn?: boolean;
  clothes?: number;
  shoes?: number;
  special?: string[];
  climate?: "calido" | "frio" | "templado" | "variable";
};

export const BAG_TYPES: Record<NonNullable<TripOptions["bagType"]>, string> = {
  valija_grande: "Valija grande",
  valija_mediana: "Valija mediana",
  valija_chica: "Valija chica / carry-on",
  mochila: "Mochila",
  bolso: "Bolso",
};

export const TRIP_SECTIONS = [
  "Maletas y equipaje",
  "Ropa",
  "Zapatos",
  "Higiene personal",
  "Documentación",
  "Salud y medicamentos",
  "Tecnología y cargadores",
  "Dinero y tarjetas",
  "Pasajes y reservas",
  "Preparativos del hogar",
  "Pendientes antes de salir",
  "Otros",
] as const;

export type TemplateItem = { section: string; title: string };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Genera los elementos sugeridos de un viaje a partir de los datos que cargó el usuario. */
export function tripItems(o: TripOptions): TemplateItem[] {
  const days = Math.max(1, Math.min(60, o.days ?? 5));
  const clothes = Math.max(1, Math.min(60, o.clothes ?? days));
  const shoes = Math.max(1, Math.min(10, o.shoes ?? 2));
  const bags = Math.max(0, Math.min(10, o.bags ?? 1));
  const bagLabel = o.bagType ? BAG_TYPES[o.bagType] : "Valija";
  const cold = o.climate === "frio" || o.climate === "variable";
  const warm = o.climate === "calido" || o.climate === "variable";
  const items: TemplateItem[] = [];
  const add = (
    section: (typeof TRIP_SECTIONS)[number],
    ...titles: (string | false | null | undefined)[]
  ) => {
    for (const t of titles) if (t) items.push({ section, title: t });
  };

  add(
    "Maletas y equipaje",
    bags > 0 && `${bagLabel}${bags > 1 ? ` x${bags}` : ""} (revisar ruedas y cierres)`,
    o.carryOn && "Equipaje de mano",
    "Candado o precinto para el equipaje",
    "Etiquetas con nombre y teléfono",
    "Bolsa para ropa sucia",
    o.carryOn && "Revisar medidas y peso permitidos por la aerolínea",
  );
  add(
    "Ropa",
    `Remeras / camisas x${clothes}`,
    `Ropa interior x${clothes}`,
    `Medias x${clothes}`,
    `Pantalones x${Math.max(1, Math.ceil(clothes / 2))}`,
    "Pijama",
    cold && "Abrigo / campera",
    cold && "Buzo o sweater",
    cold && "Gorro, bufanda y guantes",
    warm && "Malla / traje de baño",
    warm && "Shorts o bermudas",
    warm && "Gorra o sombrero",
    "Ropa para una salida",
  );
  add(
    "Zapatos",
    `${plural(shoes, "par", "pares")} de zapatos en total`,
    "Zapatillas cómodas para caminar",
    warm && "Ojotas / sandalias",
    shoes > 2 && "Zapatos de vestir",
  );
  add(
    "Higiene personal",
    "Cepillo y pasta de dientes",
    "Desodorante",
    "Shampoo y acondicionador",
    "Jabón o gel de ducha",
    "Peine o cepillo",
    "Afeitadora / depiladora",
    warm && "Protector solar",
    "Repelente de insectos",
    "Pañuelos descartables",
  );
  add(
    "Documentación",
    "DNI",
    "Pasaporte (verificar vencimiento)",
    "Licencia de conducir",
    "Credencial de la obra social / prepaga",
    "Copias digitales de los documentos",
  );
  add(
    "Salud y medicamentos",
    "Medicamentos habituales (llevar para todos los días + extra)",
    "Recetas médicas",
    "Botiquín: analgésicos, curitas, antiácido",
    "Anteojos / lentes de contacto",
  );
  add(
    "Tecnología y cargadores",
    "Celular y cargador",
    "Batería externa",
    "Auriculares",
    "Adaptador de enchufe",
    "Descargar mapas y documentos sin conexión",
  );
  add(
    "Dinero y tarjetas",
    "Tarjetas de débito y crédito",
    "Efectivo",
    "Avisar al banco del viaje (si sale del país)",
  );
  add(
    "Pasajes y reservas",
    "Pasajes (ida y vuelta)",
    "Reserva de alojamiento",
    "Check-in online",
    "Seguro de viaje",
    "Traslados (al aeropuerto / terminal y en destino)",
  );
  add(
    "Preparativos del hogar",
    "Cortar el gas / llaves de paso",
    "Desenchufar electrodomésticos",
    "Vaciar la heladera de perecederos",
    "Regar plantas / dejar a alguien a cargo",
    "Cuidado de mascotas",
    "Cerrar ventanas y puertas",
  );
  add(
    "Pendientes antes de salir",
    "Pagar cuentas que venzan durante el viaje",
    "Sacar la basura",
    "Confirmar horarios de salida",
  );
  for (const s of o.special ?? []) {
    const t = s.trim();
    if (t) add("Otros", t.slice(0, 200));
  }
  return items;
}

export const SHOPPING_ITEMS: TemplateItem[] = [
  ...["Frutas", "Verduras"].map((t) => ({ section: "Verdulería", title: t })),
  ...["Leche", "Yogur", "Queso", "Manteca", "Huevos"].map((t) => ({
    section: "Lácteos y huevos",
    title: t,
  })),
  ...["Pan", "Fideos", "Arroz", "Harina", "Aceite", "Azúcar", "Yerba / café"].map((t) => ({
    section: "Almacén",
    title: t,
  })),
  ...["Carne", "Pollo"].map((t) => ({ section: "Carnicería", title: t })),
  ...["Detergente", "Lavandina", "Papel higiénico", "Jabón"].map((t) => ({
    section: "Limpieza",
    title: t,
  })),
];

export const MOVING_ITEMS: TemplateItem[] = [
  ...["Cajas", "Cinta de embalar", "Fibrón para rotular", "Papel / film para envolver"].map(
    (t) => ({
      section: "Materiales",
      title: t,
    }),
  ),
  ...["Contratar flete", "Avisar cambio de domicilio", "Dar de baja / trasladar servicios"].map(
    (t) => ({
      section: "Trámites",
      title: t,
    }),
  ),
  ...["Embalar cocina", "Embalar ropa", "Embalar libros y papeles", "Desarmar muebles"].map(
    (t) => ({
      section: "Embalaje",
      title: t,
    }),
  ),
];

export const TEMPLATES = {
  viaje: {
    title: "Preparar viaje",
    category: "viaje" as ListCategory,
    description:
      "Checklist completo para no olvidarte nada: equipaje, documentos, salud, hogar y más.",
  },
  compras: {
    title: "Compras del supermercado",
    category: "compras" as ListCategory,
    description: "Lista base por sector del súper para completar o borrar lo que no necesites.",
  },
  mudanza: {
    title: "Mudanza",
    category: "hogar" as ListCategory,
    description: "Materiales, trámites y embalaje.",
  },
} as const;
export type TemplateKey = keyof typeof TEMPLATES;

export function templateItems(key: TemplateKey, trip?: TripOptions): TemplateItem[] {
  if (key === "viaje") return tripItems(trip ?? {});
  if (key === "compras") return SHOPPING_ITEMS;
  return MOVING_ITEMS;
}

export function progress(total: number, done: number) {
  return total ? Math.round((done / total) * 100) : 0;
}

/**
 * Separa un dictado en varios elementos cuando la persona dice "coma", "y además", etc.
 * "pasta de dientes, cargador y protector solar" → 3 elementos.
 */
export function splitDictation(text: string): string[] {
  return text
    .replace(/\s+(coma|punto y coma|siguiente)\s+/gi, ",")
    .split(/[,;\n]+|\s+y\s+también\s+|\s+y\s+además\s+/i)
    .map((s) => s.trim().replace(/[.]+$/, ""))
    .filter((s) => s.length > 0)
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1));
}
