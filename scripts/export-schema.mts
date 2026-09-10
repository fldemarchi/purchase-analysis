// Regenera /schema/property.json a partir de la fuente de verdad en src/lib/schema.ts.
// Uso: npm run schema:export
import { writeFileSync } from 'node:fs'
import { z } from 'zod'
import { PropertySchema, SCHEMA_VERSION } from '../src/lib/schema.ts'

const jsonSchema = z.toJSONSchema(PropertySchema, { target: 'draft-7' }) as Record<string, unknown>

const output = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  $id: `https://purchase-analysis.local/schema/property.json`,
  title: 'Property',
  version: SCHEMA_VERSION,
  description:
    'Esquema de una propiedad para el analizador de compra en Miami. Generado desde src/lib/schema.ts — no editar a mano.',
  ...jsonSchema,
}

writeFileSync(
  new URL('../schema/property.json', import.meta.url),
  JSON.stringify(output, null, 2) + '\n',
)

console.log(`schema/property.json actualizado (versión ${SCHEMA_VERSION})`)
