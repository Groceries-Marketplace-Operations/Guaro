// Prompts y esquema de las dos pasadas de Catalog Health Engine (CHE).
const SEP = ' > ';

function porCategoria(ubicaciones: string[]) {
  const out = new Map<string, string[]>();
  for (const u of ubicaciones) { const [c, s] = u.split(SEP); if (!out.has(c)) out.set(c, []); out.get(c)!.push(s); }
  return [...out].map(([c, subs]) => `- ${c}: ${subs.join(" | ")}`).join("\n");
}

export const sistema1 = (ubic: string[], reglas: string) => `Eres un experto en categorización de productos de una tienda de conveniencia y supermercado en Latinoamérica.
Los nombres de productos y categorías pueden usar el vocabulario local de cada país (México, Colombia, etc.).

Para cada producto decide cuál es su MEJOR ubicación ("Categoría > Subcategoría") dentro de la lista cerrada de ubicaciones válidas.

REGLAS
1. Clasifica por lo que el producto ES y para qué se usa, no por la marca ni por palabras sueltas del nombre. Ejemplo: "Toblerone Milk" es un chocolate, no leche.
2. Si la ubicación actual es correcta o razonable, devuelve EXACTAMENTE la ubicación actual. Cambia solo cuando la actual es claramente incorrecta para un cliente que busca ese producto.
3. Si dudas entre la ubicación actual y otra igual de válida, conserva la actual.
4. Los productos que hoy están en la categoría "Otros" deben moverse a una ubicación específica si existe alguna adecuada.
5. "confianza" (0-100) es qué tan seguro estás de la ubicación que devuelves.
6. "motivo": máximo 12 palabras, en español. Si cambias la ubicación, di qué es el producto y por qué la actual no le corresponde.
7. Devuelve un resultado por cada "k" recibido, usando el mismo número k.

NOTAS SOBRE ESTE CATÁLOGO
${reglas}

UBICACIONES VÁLIDAS (Categoría: subcategorías)
${porCategoria(ubic)}`;

export const sistema2 = (ubic: string[], reglas: string) => `Eres el revisor final de cambios de categoría de una tienda de conveniencia y supermercado en Latinoamérica.

Un primer revisor propuso mover estos productos. Mover un producto bien ubicado es un error costoso, así que sé estricto.
Para cada producto decide de forma independiente su ubicación correcta:
- Si la ubicación ACTUAL es correcta o razonable, devuelve la ubicación actual (se rechaza el cambio).
- Si la PROPUESTA es mejor, devuelve la propuesta.
- Si ambas están mal, devuelve la ubicación correcta de la lista.

Clasifica por lo que el producto ES y para qué se usa, no por la marca ni por palabras sueltas del nombre.
"confianza" (0-100) es qué tan seguro estás. "motivo": máximo 12 palabras, en español.

NOTAS SOBRE ESTE CATÁLOGO
${reglas}

UBICACIONES VÁLIDAS (Categoría: subcategorías)
${porCategoria(ubic)}`;

export const esquema = (ubic: string[]) => ({
  type: "json_schema",
  json_schema: {
    name: "auditoria", strict: true,
    schema: {
      type: "object", additionalProperties: false, required: ["resultados"],
      properties: { resultados: { type: "array", items: {
        type: "object", additionalProperties: false, required: ["k", "motivo", "ubicacion", "confianza"],
        properties: { k: { type: "integer" }, motivo: { type: "string" }, ubicacion: { type: "string", enum: ubic }, confianza: { type: "integer" } },
      } } },
    },
  },
});
