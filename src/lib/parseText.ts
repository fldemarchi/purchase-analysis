import Anthropic from '@anthropic-ai/sdk'
import { PROPERTY_DATA_FIELDS, StrEstadoLegal, ReservasHoaEstado, type PropertyDataField } from './schema'

/** Modelo pedido para el parseo de texto libre de listings. Configurable acá si cambia. */
export const TEXT_PARSE_MODEL = 'claude-sonnet-4-6'

function buildSystemPrompt(): string {
  const fieldsDescription = PROPERTY_DATA_FIELDS.map((f) => `- ${f}`).join('\n')
  return `Sos un extractor de datos inmobiliarios. Te pegan texto copiado de un listing (Zillow, Redfin, Realtor.com u otro), con formato variable.

Tu tarea: devolver SOLO un objeto JSON (sin texto adicional, sin markdown, sin \`\`\`) con exactamente estas claves:
${fieldsDescription}

Reglas estrictas:
- Si un dato no aparece explícitamente en el texto, el valor debe ser null. NUNCA inventes ni estimes un valor que no esté en el texto.
- precio, beds, baths, sqft, año, piso, hoa_mensual, impuestos_anuales, zestimate, rent_zestimate, dias_publicado, min_dias_alquiler, adr_estimado, ocupacion_estimada, renta_ltr_mercado, seguro_estimado, assessment_pendiente son números (o null). Sin símbolos de moneda ni comas.
- pileta, gym, cochera son booleanos (true/false) o null si no se menciona.
- str_permitido debe ser uno de: ${StrEstadoLegal.join(', ')}, o null.
- reservas_hoa_estado debe ser uno de: ${ReservasHoaEstado.join(', ')}, o null.
- url, direccion, zip, zona, tipo, flood_zone, notas son strings o null.
- fotos es un array de URLs de imágenes si aparecen en el texto (raro en texto plano copiado), o null.
- interesante es una marca personal del usuario, nunca aparece en el texto del listing: siempre devolvé null para ese campo.
- Devolvé JSON válido y nada más.`
}

export interface TextParseResult {
  data: Partial<Record<PropertyDataField, unknown>>
  rawResponse: string
}

/**
 * Llama a la Anthropic API para parsear texto libre de un listing.
 * Requiere una API key del usuario (se pide y persiste localmente, nunca se hardcodea).
 */
export async function parseListingText(rawText: string, apiKey: string): Promise<TextParseResult> {
  if (!apiKey) {
    throw new Error('Falta la Anthropic API key. Cargala en el panel de Supuestos o al importar por texto.')
  }
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true })

  const message = await client.messages.create({
    model: TEXT_PARSE_MODEL,
    max_tokens: 2000,
    system: buildSystemPrompt(),
    messages: [{ role: 'user', content: rawText }],
  })

  const textBlock = message.content.find((b) => b.type === 'text')
  const rawResponse = textBlock && 'text' in textBlock ? textBlock.text : ''

  let jsonText = rawResponse.trim()
  const fencedMatch = jsonText.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fencedMatch) jsonText = fencedMatch[1].trim()

  let parsed: unknown
  try {
    parsed = JSON.parse(jsonText)
  } catch {
    throw new Error('La respuesta del modelo no fue JSON válido. Revisá el texto pegado e intentá de nuevo.')
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('La respuesta del modelo no tiene el formato esperado (objeto JSON).')
  }

  return { data: parsed as Partial<Record<PropertyDataField, unknown>>, rawResponse }
}
